-- ============================================================================
-- Gather: Multi-media posts (several photos/videos in one post)
-- Run this file once in the Supabase SQL Editor for your project.
-- It is safe to run more than once.
-- ============================================================================

alter table public.posts
  add column if not exists image_urls text[] not null default '{}';

update public.posts
  set image_urls = array[image_url]
  where image_url is not null and image_url <> '' and cardinality(image_urls) = 0;

create or replace function public.create_gather_post(
  p_content text,
  p_media_urls text[],
  p_media_types text[],
  p_repost_of uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  new_id uuid;
  clean_urls text[];
  clean_types text[];
  item_count integer;
  i integer;
begin
  if me is null then
    raise exception 'Sign in is required to post.';
  end if;
  if char_length(coalesce(p_content, '')) > 5000 then
    raise exception 'Posts must be 5000 characters or fewer.';
  end if;

  select coalesce(array_agg(url order by ord), '{}'),
         coalesce(array_agg(case when media_type = 'video' then 'video' else 'image' end order by ord), '{}')
    into clean_urls, clean_types
  from (
    select nullif(trim(u), '') as url,
           case when lower(coalesce(t, 'image')) = 'video' then 'video' else 'image' end as media_type,
           ord
    from unnest(coalesce(p_media_urls, '{}'), coalesce(p_media_types, '{}')) with ordinality as media(u, t, ord)
    limit 8
  ) media
  where url is not null;

  item_count := coalesce(cardinality(clean_urls), 0);
  if item_count = 0 and char_length(trim(coalesce(p_content, ''))) = 0 then
    raise exception 'Add some text or at least one photo or video.';
  end if;
  if p_repost_of is not null and item_count > 0 then
    raise exception 'Reposts can only carry the original media.';
  end if;

  if p_repost_of is not null then
    if not exists (select 1 from public.posts where id = p_repost_of) then
      raise exception 'The post being reposted could not be found.';
    end if;
    insert into public.posts (author_id, content, image_url, image_urls, media_type, repost_of)
    select me, coalesce(p_content, ''), p.image_url, p.image_urls, p.media_type, p.id
    from public.posts p where p.id = p_repost_of
    returning id into new_id;
  else
    insert into public.posts (author_id, content, image_url, image_urls, media_type)
    values (
      me,
      coalesce(p_content, ''),
      clean_urls[1],
      clean_urls,
      case when item_count > 0 and clean_types[1] = 'video' then 'video' else 'image' end
    )
    returning id into new_id;
  end if;

  return new_id;
end;
$$;

revoke all on function public.create_gather_post(text, text[], text[], uuid) from public;
grant execute on function public.create_gather_post(text, text[], text[], uuid) to authenticated;

notify pgrst, 'reload schema';
