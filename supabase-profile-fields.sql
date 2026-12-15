alter table public.profiles
  add column if not exists home_location text not null default '',
  add column if not exists state_location text not null default '',
  add column if not exists avatar_url text,
  add column if not exists cover_url text;

create table if not exists public.private_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  date_of_birth date,
  updated_at timestamptz not null default now()
);

alter table public.private_profiles enable row level security;
grant usage on schema public to authenticated;
grant select, insert, update on public.private_profiles to authenticated;

drop policy if exists "Users can view their private profile" on public.private_profiles;
create policy "Users can view their private profile"
  on public.private_profiles for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users can create their private profile" on public.private_profiles;
create policy "Users can create their private profile"
  on public.private_profiles for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "Users can update their private profile" on public.private_profiles;
create policy "Users can update their private profile"
  on public.private_profiles for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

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
