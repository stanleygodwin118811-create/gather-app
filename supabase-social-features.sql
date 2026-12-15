alter table public.profiles
  add column if not exists cover_url text;

alter table public.posts
  add column if not exists repost_of uuid references public.posts (id) on delete set null;

create unique index if not exists posts_author_repost_idx
  on public.posts (author_id, repost_of)
  where repost_of is not null;

alter table public.comments
  add column if not exists parent_comment_id uuid;

create unique index if not exists comments_id_post_id_key
  on public.comments (id, post_id);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'comments_parent_same_post_fkey'
      and conrelid = 'public.comments'::regclass
  ) then
    alter table public.comments
      add constraint comments_parent_same_post_fkey
      foreign key (parent_comment_id, post_id)
      references public.comments (id, post_id) on delete cascade;
  end if;
end;
$$;

create index if not exists comments_parent_comment_id_idx
  on public.comments (parent_comment_id);

drop function if exists public.update_gather_profile(text, text, text, text, text, date);
create or replace function public.update_gather_profile(
  p_display_name text,
  p_bio text,
  p_home_location text,
  p_state_location text,
  p_avatar_url text,
  p_cover_url text,
  p_date_of_birth date
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Sign in is required to update a profile.';
  end if;
  if char_length(trim(coalesce(p_display_name, ''))) not between 1 and 60 then
    raise exception 'Name must be between 1 and 60 characters.';
  end if;
  if char_length(coalesce(p_bio, '')) > 160 then
    raise exception 'Bio must be 160 characters or fewer.';
  end if;
  if char_length(coalesce(p_home_location, '')) > 100 or
     char_length(coalesce(p_state_location, '')) > 100 then
    raise exception 'Location fields must be 100 characters or fewer.';
  end if;
  if p_date_of_birth is not null and p_date_of_birth > current_date then
    raise exception 'Date of birth cannot be in the future.';
  end if;

  update public.profiles
  set display_name = trim(p_display_name),
      bio = coalesce(p_bio, ''),
      home_location = coalesce(p_home_location, ''),
      state_location = coalesce(p_state_location, ''),
      avatar_url = p_avatar_url,
      cover_url = p_cover_url
  where id = current_user_id;

  if not found then
    raise exception 'Profile not found.';
  end if;

  insert into public.private_profiles (user_id, date_of_birth, updated_at)
  values (current_user_id, p_date_of_birth, now())
  on conflict (user_id) do update
  set date_of_birth = excluded.date_of_birth,
      updated_at = excluded.updated_at;
end;
$$;

revoke all on function public.update_gather_profile(text, text, text, text, text, text, date) from public;
grant execute on function public.update_gather_profile(text, text, text, text, text, text, date) to authenticated;

notify pgrst, 'reload schema';
