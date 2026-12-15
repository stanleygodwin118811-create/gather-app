create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (sender_id <> recipient_id)
);

create index if not exists messages_sender_created_at_idx
  on public.messages (sender_id, created_at desc);
create index if not exists messages_recipient_created_at_idx
  on public.messages (recipient_id, created_at desc);

alter table public.messages enable row level security;
revoke all on public.messages from anon, authenticated;
grant select on public.messages to authenticated;
grant update (read_at) on public.messages to authenticated;

drop policy if exists "Users can view their own messages" on public.messages;
create policy "Users can view their own messages"
  on public.messages for select to authenticated
  using (sender_id = (select auth.uid()) or recipient_id = (select auth.uid()));

drop policy if exists "Recipients can mark messages as read" on public.messages;
create policy "Recipients can mark messages as read"
  on public.messages for update to authenticated
  using (recipient_id = (select auth.uid()))
  with check (recipient_id = (select auth.uid()));

create or replace function public.send_gather_message(
  p_recipient_id uuid,
  p_body text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in is required to send a message.';
  end if;
  if p_recipient_id is null or p_recipient_id = auth.uid() then
    raise exception 'Choose another Gather member to message.';
  end if;
  if char_length(trim(coalesce(p_body, ''))) not between 1 and 2000 then
    raise exception 'Messages must be between 1 and 2000 characters.';
  end if;
  if not exists (
    select 1 from public.profiles p where p.id = p_recipient_id
  ) then
    raise exception 'That Gather member could not be found.';
  end if;

  insert into public.messages (sender_id, recipient_id, body)
  values (auth.uid(), p_recipient_id, trim(p_body));
end;
$$;

revoke all on function public.send_gather_message(uuid, text) from public;
grant execute on function public.send_gather_message(uuid, text) to authenticated;

create or replace function public.search_gather_members(p_query text)
returns table (id uuid, display_name text, avatar_url text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.display_name, p.avatar_url
  from public.profiles p
  where auth.uid() is not null
    and p.id <> auth.uid()
    and char_length(trim(coalesce(p_query, ''))) >= 2
    and p.display_name ilike '%' || trim(p_query) || '%'
  order by p.display_name
  limit 20;
$$;

revoke all on function public.search_gather_members(text) from public;
grant execute on function public.search_gather_members(text) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'messages'
    ) then
    execute 'alter publication supabase_realtime add table public.messages';
  end if;
end;
$$;

notify pgrst, 'reload schema';
