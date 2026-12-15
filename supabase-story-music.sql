-- Gather story music support
-- Run this migration in Supabase SQL Editor after supabase-stories.sql.

alter table public.stories
  add column if not exists music_path text,
  add column if not exists music_track_id text,
  add column if not exists music_title text,
  add column if not exists music_artist text;

-- Keep the story bucket private and allow the WAV master used for licensed sync.
update storage.buckets
set allowed_mime_types = array['image/jpeg', 'video/mp4', 'video/webm', 'audio/wav', 'audio/x-wav', 'audio/wave']
where id = 'gather-stories';

drop policy if exists "Members can view active story media" on storage.objects;
create policy "Members can view active story media"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'gather-stories'
    and (
      exists (
        select 1 from public.stories s
        where (s.media_path = objects.name or s.music_path = objects.name)
          and s.expires_at > now()
      )
      or (
        (storage.foldername(name))[1] = (select auth.uid())::text
        and not exists (
          select 1 from public.stories s
          where s.media_path = objects.name or s.music_path = objects.name
        )
      )
    )
  );

drop function if exists public.create_gather_story(text, text, text);
create function public.create_gather_story(
  p_media_path text,
  p_media_type text,
  p_caption text default '',
  p_music_path text default null,
  p_music_track_id text default null,
  p_music_title text default null,
  p_music_artist text default null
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
  if (p_media_type = 'image' and p_media_path !~ '\\.jpg$') or
     (p_media_type = 'video' and p_media_path !~ '\\.(mp4|webm)$') then
    raise exception 'The story file type does not match its media.';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'gather-stories' and o.name = p_media_path
  ) then
    raise exception 'Upload the story media before sharing it.';
  end if;

  if p_music_path is not null then
    if p_music_path !~ ('^' || current_user_id::text || '/[A-Za-z0-9._-]+\\.wav$') or
       p_music_track_id is null or p_music_title is null or
       not exists (
         select 1 from storage.objects o
         where o.bucket_id = 'gather-stories' and o.name = p_music_path
       ) then
      raise exception 'The selected story music is not ready.';
    end if;
  elsif p_music_track_id is not null or p_music_title is not null or p_music_artist is not null then
    raise exception 'Music details must include an uploaded music file.';
  end if;

  insert into public.stories (
    id, user_id, media_path, media_type, caption,
    music_path, music_track_id, music_title, music_artist,
    created_at, expires_at
  )
  values (
    story_id, current_user_id, p_media_path, p_media_type, trim(coalesce(p_caption, '')),
    p_music_path, p_music_track_id, p_music_title, p_music_artist,
    now(), now() + interval '24 hours'
  );
  return story_id;
end;
$$;

revoke all on function public.create_gather_story(text, text, text, text, text, text, text) from public;
grant execute on function public.create_gather_story(text, text, text, text, text, text, text) to authenticated;

notify pgrst, 'reload schema';
