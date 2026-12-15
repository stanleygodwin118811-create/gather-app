create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  media_path text not null unique,
  media_type text not null check (media_type in ('image', 'video')),
  caption text not null default '' check (char_length(caption) <= 200),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists stories_expires_at_idx on public.stories (expires_at);
create index if not exists stories_user_created_at_idx on public.stories (user_id, created_at);

alter table public.stories enable row level security;
revoke all on public.stories from anon, authenticated;
grant select on public.stories to authenticated;

drop policy if exists "Authenticated users can view active stories" on public.stories;
create policy "Authenticated users can view active stories"
  on public.stories for select to authenticated
  using (expires_at > now() or user_id = (select auth.uid()));

create or replace function public.create_gather_story(
  p_media_path text,
  p_media_type text,
  p_caption text default ''
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  story_id uuid := gen_random_uuid();
begin
  if current_user_id is null then
    raise exception 'Sign in is required to add a story.';
  end if;
  if char_length(coalesce(p_caption, '')) > 200 then
    raise exception 'Story captions must be 200 characters or fewer.';
  end if;
  if p_media_path is null or p_media_type is null or p_media_type not in ('image', 'video') or
     p_media_path !~ ('^' || current_user_id::text || '/[A-Za-z0-9._-]+$') then
    raise exception 'Choose a valid story photo or video.';
  end if;
  if (p_media_type = 'image' and p_media_path !~ '\.jpg$') or
     (p_media_type = 'video' and p_media_path !~ '\.(mp4|webm)$') then
    raise exception 'The story file type does not match its media.';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'gather-stories'
      and o.name = p_media_path
  ) then
    raise exception 'Upload the story media before sharing it.';
  end if;

  insert into public.stories (id, user_id, media_path, media_type, caption, created_at, expires_at)
  values (story_id, current_user_id, p_media_path, p_media_type, trim(coalesce(p_caption, '')),
    now(), now() + interval '24 hours');
  return story_id;
end;
$$;

revoke all on function public.create_gather_story(text, text, text) from public;
grant execute on function public.create_gather_story(text, text, text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gather-stories', 'gather-stories', false, 52428800, array['image/jpeg', 'video/mp4', 'video/webm'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users can upload their own story media" on storage.objects;
create policy "Users can upload their own story media"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'gather-stories'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Members can view active story media" on storage.objects;
create policy "Members can view active story media"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'gather-stories'
    and (
      exists (
        select 1 from public.stories s
        where s.media_path = objects.name
          and s.expires_at > now()
      )
      or (
        (storage.foldername(name))[1] = (select auth.uid())::text
        and not exists (
          select 1 from public.stories s
          where s.media_path = objects.name
        )
      )
    )
  );

drop policy if exists "Users can remove their own story media" on storage.objects;
create policy "Users can remove their own story media"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'gather-stories'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'stories'
  ) then
    alter publication supabase_realtime add table public.stories;
  end if;
end;
$$;

notify pgrst, 'reload schema';
