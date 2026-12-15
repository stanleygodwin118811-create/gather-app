create table if not exists public.communities (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('page', 'group')),
  name text not null check (char_length(trim(name)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 500),
  created_at timestamptz not null default now()
);

create table if not exists public.community_members (
  community_id uuid not null references public.communities (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (community_id, user_id)
);

create table if not exists public.community_roles (
  community_id uuid not null,
  user_id uuid not null,
  role text not null check (role in ('admin', 'moderator')),
  created_at timestamptz not null default now(),
  primary key (community_id, user_id),
  foreign key (community_id, user_id)
    references public.community_members (community_id, user_id) on delete cascade
);

create index if not exists communities_created_at_idx on public.communities (created_at desc);
create index if not exists community_members_user_id_idx on public.community_members (user_id);

grant usage on schema public to authenticated;
grant select, insert on public.communities to authenticated;
grant select, insert, delete on public.community_members to authenticated;
revoke all on public.community_roles from anon, authenticated;

alter table public.communities enable row level security;
alter table public.community_members enable row level security;
alter table public.community_roles enable row level security;

drop policy if exists "Authenticated users can view communities" on public.communities;
create policy "Authenticated users can view communities"
  on public.communities for select to authenticated using (true);

drop policy if exists "Users can create communities as themselves" on public.communities;
create policy "Users can create communities as themselves"
  on public.communities for insert to authenticated
  with check (creator_id = (select auth.uid()));

drop policy if exists "Authenticated users can view community memberships" on public.community_members;
create policy "Authenticated users can view community memberships"
  on public.community_members for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users can join communities as themselves" on public.community_members;
create policy "Users can join communities as themselves"
  on public.community_members for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "Users can leave communities themselves" on public.community_members;
create policy "Users can leave communities themselves"
  on public.community_members for delete to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "No direct community role access" on public.community_roles;
create policy "No direct community role access"
  on public.community_roles for all to authenticated
  using (false) with check (false);

create or replace function public.list_gather_communities()
returns table (
  id uuid,
  kind text,
  name text,
  description text,
  creator_id uuid,
  created_at timestamptz,
  member_count bigint,
  is_member boolean,
  my_role text
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.kind, c.name, c.description, c.creator_id, c.created_at,
         count(m.user_id),
         coalesce(bool_or(m.user_id = auth.uid()), false),
         case when c.creator_id = auth.uid() then 'creator' else max(r.role) end
  from public.communities c
  left join public.community_members m on m.community_id = c.id
  left join public.community_roles r on r.community_id = c.id and r.user_id = auth.uid()
  where auth.uid() is not null
  group by c.id
  order by c.created_at desc;
$$;

revoke all on function public.list_gather_communities() from public;
grant execute on function public.list_gather_communities() to authenticated;

create or replace function public.list_community_role_candidates(p_community_id uuid)
returns table (user_id uuid, display_name text, role text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, p.display_name, r.role
  from public.communities c
  join public.community_members m on m.community_id = c.id
  join public.profiles p on p.id = m.user_id
  left join public.community_roles r
    on r.community_id = m.community_id and r.user_id = m.user_id
  where c.id = p_community_id and c.creator_id = auth.uid()
  order by p.display_name;
$$;

revoke all on function public.list_community_role_candidates(uuid) from public;
grant execute on function public.list_community_role_candidates(uuid) to authenticated;

create or replace function public.set_community_member_role(
  p_community_id uuid,
  p_user_id uuid,
  p_role text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  community_kind text;
  community_creator uuid;
begin
  select c.kind, c.creator_id
  into community_kind, community_creator
  from public.communities c
  where c.id = p_community_id;

  if not found then
    raise exception 'Community not found.';
  end if;
  if auth.uid() is null or community_creator <> auth.uid() then
    raise exception 'Only the community creator can assign roles.';
  end if;
  if p_user_id = community_creator then
    raise exception 'The creator already has full access.';
  end if;
  if p_role is not null and p_role not in ('admin', 'moderator') then
    raise exception 'Choose admin, moderator, or no role.';
  end if;
  if p_role = 'moderator' and community_kind <> 'group' then
    raise exception 'Moderators can only be assigned to Groups.';
  end if;
  if p_role is not null and not exists (
    select 1 from public.community_members m
    where m.community_id = p_community_id and m.user_id = p_user_id
  ) then
    raise exception 'Only Page followers or Group members can receive a role.';
  end if;

  if p_role is null then
    delete from public.community_roles
    where community_id = p_community_id and user_id = p_user_id;
  else
    insert into public.community_roles (community_id, user_id, role)
    values (p_community_id, p_user_id, p_role)
    on conflict (community_id, user_id) do update set role = excluded.role;
  end if;
end;
$$;

revoke all on function public.set_community_member_role(uuid, uuid, text) from public;
grant execute on function public.set_community_member_role(uuid, uuid, text) to authenticated;

create or replace function public.update_gather_community(
  p_community_id uuid,
  p_name text,
  p_description text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  community_creator uuid;
begin
  select c.creator_id into community_creator
  from public.communities c
  where c.id = p_community_id;

  if not found then
    raise exception 'Community not found.';
  end if;
  if auth.uid() is null or (
    community_creator <> auth.uid()
    and not exists (
      select 1 from public.community_roles r
      where r.community_id = p_community_id
        and r.user_id = auth.uid()
        and r.role = 'admin'
    )
  ) then
    raise exception 'Only the creator or an admin can edit community details.';
  end if;
  if char_length(trim(coalesce(p_name, ''))) not between 1 and 80 then
    raise exception 'Name must be between 1 and 80 characters.';
  end if;
  if char_length(coalesce(p_description, '')) > 500 then
    raise exception 'Description must be 500 characters or fewer.';
  end if;

  update public.communities
  set name = trim(p_name),
      description = coalesce(p_description, '')
  where id = p_community_id;
end;
$$;

revoke all on function public.update_gather_community(uuid, text, text) from public;
grant execute on function public.update_gather_community(uuid, text, text) to authenticated;

do $$
declare
  table_name text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    execute 'create publication supabase_realtime';
  end if;

  foreach table_name in array array['communities', 'community_members', 'community_roles'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = table_name
    ) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end;
$$;
