create table if not exists public.private_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  bio text not null default '',
  bio_public boolean not null default true,
  home_location text not null default '',
  home_location_public boolean not null default true,
  state_location text not null default '',
  state_location_public boolean not null default true,
  date_of_birth date,
  birthday_month_day_public boolean not null default false,
  birthday_year_public boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.private_profiles
  add column if not exists bio text not null default '',
  add column if not exists bio_public boolean not null default true,
  add column if not exists home_location text not null default '',
  add column if not exists home_location_public boolean not null default true,
  add column if not exists state_location text not null default '',
  add column if not exists state_location_public boolean not null default true,
  add column if not exists birthday_month_day_public boolean not null default false,
  add column if not exists birthday_year_public boolean not null default false;
alter table public.private_profiles enable row level security;
grant usage on schema public to authenticated;
grant select, insert, update on public.private_profiles to authenticated;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'private_profiles'
      and column_name = 'date_of_birth_public'
  ) then
    execute 'update public.private_profiles
      set birthday_month_day_public = date_of_birth_public,
          birthday_year_public = date_of_birth_public';
    execute 'alter table public.private_profiles drop column date_of_birth_public';
  end if;
end;
$$;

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

do $$
declare
  has_visibility_flags boolean;
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'bio'
  ) and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'home_location'
  ) and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'state_location'
  ) then
    select count(*) = 3 into has_visibility_flags
    from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles'
      and column_name in ('bio_public', 'home_location_public', 'state_location_public');

    if has_visibility_flags then
      execute $migration$
        insert into public.private_profiles (
          user_id, bio, bio_public, home_location, home_location_public,
          state_location, state_location_public
        )
        select id, coalesce(bio, ''), bio_public,
          coalesce(home_location, ''), home_location_public,
          coalesce(state_location, ''), state_location_public
        from public.profiles
        on conflict (user_id) do update
        set bio = excluded.bio,
            bio_public = excluded.bio_public,
            home_location = excluded.home_location,
            home_location_public = excluded.home_location_public,
            state_location = excluded.state_location,
            state_location_public = excluded.state_location_public
      $migration$;
    else
      execute $migration$
        insert into public.private_profiles (user_id, bio, home_location, state_location)
        select id, coalesce(bio, ''), coalesce(home_location, ''), coalesce(state_location, '')
        from public.profiles
        on conflict (user_id) do update
        set bio = excluded.bio,
            home_location = excluded.home_location,
            state_location = excluded.state_location
      $migration$;
    end if;
  end if;
end;
$$;

drop function if exists public.update_gather_profile(text, text, text, text, text, date);
drop function if exists public.update_gather_profile(text, text, text, text, text, text, date);
drop function if exists public.update_gather_profile(text, text, text, text, text, text, date, boolean, boolean, boolean, boolean);
drop function if exists public.get_gather_profile(uuid);

alter table public.profiles
  drop column if exists bio,
  drop column if exists home_location,
  drop column if exists state_location,
  drop column if exists bio_public,
  drop column if exists home_location_public,
  drop column if exists state_location_public;

create or replace function public.update_gather_profile(
  p_display_name text,
  p_bio text,
  p_home_location text,
  p_state_location text,
  p_avatar_url text,
  p_cover_url text,
  p_date_of_birth date,
  p_bio_public boolean,
  p_home_location_public boolean,
  p_state_location_public boolean,
  p_birthday_month_day_public boolean,
  p_birthday_year_public boolean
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
      avatar_url = p_avatar_url,
      cover_url = p_cover_url
  where id = current_user_id;

  if not found then
    raise exception 'Profile not found.';
  end if;

  insert into public.private_profiles (
    user_id, bio, bio_public, home_location, home_location_public,
    state_location, state_location_public, date_of_birth,
    birthday_month_day_public, birthday_year_public, updated_at
  )
  values (
    current_user_id, coalesce(p_bio, ''), coalesce(p_bio_public, true),
    coalesce(p_home_location, ''), coalesce(p_home_location_public, true),
    coalesce(p_state_location, ''), coalesce(p_state_location_public, true),
    p_date_of_birth, coalesce(p_birthday_month_day_public, false),
    coalesce(p_birthday_year_public, false), now()
  )
  on conflict (user_id) do update
  set bio = excluded.bio,
      bio_public = excluded.bio_public,
      home_location = excluded.home_location,
      home_location_public = excluded.home_location_public,
      state_location = excluded.state_location,
      state_location_public = excluded.state_location_public,
      date_of_birth = excluded.date_of_birth,
      birthday_month_day_public = excluded.birthday_month_day_public,
      birthday_year_public = excluded.birthday_year_public,
      updated_at = excluded.updated_at;
end;
$$;

revoke all on function public.update_gather_profile(text, text, text, text, text, text, date, boolean, boolean, boolean, boolean, boolean) from public;
grant execute on function public.update_gather_profile(text, text, text, text, text, text, date, boolean, boolean, boolean, boolean, boolean) to authenticated;

create or replace function public.get_gather_profile(p_user_id uuid)
returns table (
  id uuid,
  display_name text,
  bio text,
  bio_public boolean,
  home_location text,
  home_location_public boolean,
  state_location text,
  state_location_public boolean,
  avatar_url text,
  cover_url text,
  birth_month integer,
  birth_day integer,
  birth_year integer,
  birthday_month_day_public boolean,
  birthday_year_public boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    p.display_name,
    case when coalesce(pp.bio_public, true) or p.id = auth.uid() then pp.bio else null end,
    coalesce(pp.bio_public, true),
    case when coalesce(pp.home_location_public, true) or p.id = auth.uid() then pp.home_location else null end,
    coalesce(pp.home_location_public, true),
    case when coalesce(pp.state_location_public, true) or p.id = auth.uid() then pp.state_location else null end,
    coalesce(pp.state_location_public, true),
    p.avatar_url,
    p.cover_url,
    case when coalesce(pp.birthday_month_day_public, false) or p.id = auth.uid()
      then extract(month from pp.date_of_birth)::integer else null end,
    case when coalesce(pp.birthday_month_day_public, false) or p.id = auth.uid()
      then extract(day from pp.date_of_birth)::integer else null end,
    case when coalesce(pp.birthday_year_public, false) or p.id = auth.uid()
      then extract(year from pp.date_of_birth)::integer else null end,
    coalesce(pp.birthday_month_day_public, false),
    coalesce(pp.birthday_year_public, false)
  from public.profiles p
  left join public.private_profiles pp on pp.user_id = p.id
  where p.id = p_user_id
    and auth.uid() is not null;
$$;

revoke all on function public.get_gather_profile(uuid) from public;
grant execute on function public.get_gather_profile(uuid) to authenticated;

notify pgrst, 'reload schema';
