-- ============================================================================
-- Gather: Friends, Marketplace, and Dating
-- Run this file once in the Supabase SQL Editor for your project.
-- It is safe to run more than once.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. FRIENDS
-- ----------------------------------------------------------------------------
create table if not exists public.friendships (
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  primary key (requester_id, addressee_id),
  check (requester_id <> addressee_id)
);

create index if not exists friendships_addressee_idx on public.friendships (addressee_id);

alter table public.friendships enable row level security;
revoke all on public.friendships from anon, authenticated;
grant select on public.friendships to authenticated;

drop policy if exists "Users can view their friendships" on public.friendships;
create policy "Users can view their friendships"
  on public.friendships for select to authenticated
  using (requester_id = (select auth.uid()) or addressee_id = (select auth.uid()));

create or replace function public.list_friendships()
returns table (
  other_id uuid,
  other_name text,
  avatar_url text,
  status text,
  direction text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    p.display_name,
    p.avatar_url,
    f.status,
    case
      when f.requester_id = auth.uid() then 'outgoing'
      when f.addressee_id = auth.uid() then 'incoming'
      else ''
    end
  from public.friendships f
  join public.profiles p
    on p.id = case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end
  where auth.uid() is not null
    and (f.requester_id = auth.uid() or f.addressee_id = auth.uid())
  order by f.created_at desc;
$$;

revoke all on function public.list_friendships() from public;
grant execute on function public.list_friendships() to authenticated;

create or replace function public.send_friend_request(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  reverse_status text;
begin
  if me is null then
    raise exception 'Sign in is required to add friends.';
  end if;
  if p_user_id is null or p_user_id = me then
    raise exception 'Choose another Gather member.';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_user_id) then
    raise exception 'That Gather member could not be found.';
  end if;

  select status into reverse_status
  from public.friendships
  where requester_id = p_user_id and addressee_id = me;

  if reverse_status is not null then
    -- They already asked us: accept instead of creating a duplicate request.
    update public.friendships
      set status = 'accepted', responded_at = now()
    where requester_id = p_user_id and addressee_id = me;
    return;
  end if;

  if exists (
    select 1 from public.friendships
    where requester_id = me and addressee_id = p_user_id and status = 'accepted'
  ) then
    raise exception 'You are already friends.';
  end if;

  insert into public.friendships (requester_id, addressee_id, status)
  values (me, p_user_id, 'pending')
  on conflict (requester_id, addressee_id) do nothing;
end;
$$;

revoke all on function public.send_friend_request(uuid) from public;
grant execute on function public.send_friend_request(uuid) to authenticated;

create or replace function public.respond_friend_request(p_user_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Sign in is required.';
  end if;
  if p_accept is null then
    raise exception 'Choose whether to accept or decline.';
  end if;
  if p_accept then
    update public.friendships
      set status = 'accepted', responded_at = now()
    where requester_id = p_user_id and addressee_id = me and status = 'pending';
    if not found then
      raise exception 'That friend request is no longer available.';
    end if;
  else
    delete from public.friendships
    where requester_id = p_user_id and addressee_id = me and status = 'pending';
  end if;
end;
$$;

revoke all on function public.respond_friend_request(uuid, boolean) from public;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated;

create or replace function public.remove_friend(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Sign in is required.';
  end if;
  delete from public.friendships
  where (requester_id = me and addressee_id = p_user_id)
     or (requester_id = p_user_id and addressee_id = me);
end;
$$;

revoke all on function public.remove_friend(uuid) from public;
grant execute on function public.remove_friend(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 2. MARKETPLACE
-- ----------------------------------------------------------------------------
create table if not exists public.marketplace_listings (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  price numeric(12, 2) check (price is null or price >= 0),
  category text not null default 'other'
    check (category in ('electronics', 'furniture', 'clothing', 'home', 'books', 'sports', 'services', 'vehicles', 'other')),
  location text not null default '' check (char_length(location) <= 100),
  image_url text,
  status text not null default 'active' check (status in ('active', 'sold', 'removed')),
  created_at timestamptz not null default now()
);

create index if not exists marketplace_listings_created_at_idx
  on public.marketplace_listings (created_at desc);
create index if not exists marketplace_listings_seller_idx
  on public.marketplace_listings (seller_id);

alter table public.marketplace_listings enable row level security;
revoke all on public.marketplace_listings from anon, authenticated;
grant select on public.marketplace_listings to authenticated;

drop policy if exists "Signed-in users can view active listings" on public.marketplace_listings;
create policy "Signed-in users can view active listings"
  on public.marketplace_listings for select to authenticated
  using (status in ('active', 'sold'));

create or replace function public.create_marketplace_listing(
  p_title text,
  p_description text,
  p_price numeric,
  p_category text,
  p_location text,
  p_image_url text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  new_id uuid;
  clean_category text := coalesce(nullif(trim(p_category), ''), 'other');
begin
  if me is null then
    raise exception 'Sign in is required to list an item.';
  end if;
  if char_length(trim(coalesce(p_title, ''))) not between 1 and 120 then
    raise exception 'Title must be between 1 and 120 characters.';
  end if;
  if char_length(coalesce(p_description, '')) > 2000 then
    raise exception 'Description must be 2000 characters or fewer.';
  end if;
  if p_price is not null and p_price < 0 then
    raise exception 'Price cannot be negative.';
  end if;
  if clean_category not in ('electronics', 'furniture', 'clothing', 'home', 'books', 'sports', 'services', 'vehicles', 'other') then
    clean_category := 'other';
  end if;
  if char_length(coalesce(p_location, '')) > 100 then
    raise exception 'Location must be 100 characters or fewer.';
  end if;

  insert into public.marketplace_listings
    (seller_id, title, description, price, category, location, image_url)
  values
    (me, trim(p_title), coalesce(p_description, ''), p_price, clean_category,
     coalesce(p_location, ''), nullif(trim(coalesce(p_image_url, '')), ''))
  returning id into new_id;

  return new_id;
end;
$$;

revoke all on function public.create_marketplace_listing(text, text, numeric, text, text, text) from public;
grant execute on function public.create_marketplace_listing(text, text, numeric, text, text, text) to authenticated;

create or replace function public.update_marketplace_listing_status(p_listing_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Sign in is required.';
  end if;
  if p_status not in ('active', 'sold', 'removed') then
    raise exception 'Unknown listing status.';
  end if;
  update public.marketplace_listings
    set status = p_status
  where id = p_listing_id and seller_id = me;
  if not found then
    raise exception 'Listing not found.';
  end if;
end;
$$;

revoke all on function public.update_marketplace_listing_status(uuid, text) from public;
grant execute on function public.update_marketplace_listing_status(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 3. DATING
-- ----------------------------------------------------------------------------
create table if not exists public.dating_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  is_active boolean not null default true,
  seeking text not null default 'any' check (seeking in ('women', 'men', 'everyone')),
  gender text not null default 'prefer_not_to_say'
    check (gender in ('woman', 'man', 'nonbinary', 'prefer_not_to_say')),
  looking_for text not null default '' check (char_length(looking_for) <= 300),
  age_min integer not null default 18 check (age_min between 18 and 120),
  age_max integer not null default 99 check (age_max between 18 and 120),
  interest_tags text[] not null default '{}',
  updated_at timestamptz not null default now()
);

create index if not exists dating_profiles_active_idx on public.dating_profiles (is_active);

alter table public.dating_profiles enable row level security;
revoke all on public.dating_profiles from anon, authenticated;
grant select on public.dating_profiles to authenticated;

drop policy if exists "Users can view their own dating profile" on public.dating_profiles;
create policy "Users can view their own dating profile"
  on public.dating_profiles for select to authenticated
  using (user_id = (select auth.uid()));

create table if not exists public.dating_likes (
  liker_id uuid not null references public.profiles (id) on delete cascade,
  liked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (liker_id, liked_id),
  check (liker_id <> liked_id)
);

alter table public.dating_likes enable row level security;
revoke all on public.dating_likes from anon, authenticated;
grant select on public.dating_likes to authenticated;

drop policy if exists "Users can view their own dating likes" on public.dating_likes;
create policy "Users can view their own dating likes"
  on public.dating_likes for select to authenticated
  using (liker_id = (select auth.uid()) or liked_id = (select auth.uid()));

create or replace function public.get_my_dating_profile()
returns table (
  is_active boolean,
  seeking text,
  gender text,
  looking_for text,
  age_min integer,
  age_max integer,
  interest_tags text[],
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select d.is_active, d.seeking, d.gender, d.looking_for, d.age_min, d.age_max, d.interest_tags, d.updated_at
  from public.dating_profiles d
  where d.user_id = auth.uid() and auth.uid() is not null;
$$;

revoke all on function public.get_my_dating_profile() from public;
grant execute on function public.get_my_dating_profile() to authenticated;

create or replace function public.save_dating_profile(
  p_is_active boolean,
  p_seeking text,
  p_gender text,
  p_looking_for text,
  p_age_min integer,
  p_age_max integer,
  p_home_location text,
  p_state_location text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  clean_seeking text := coalesce(nullif(trim(p_seeking), ''), 'everyone');
  clean_gender text := coalesce(nullif(trim(p_gender), ''), 'prefer_not_to_say');
begin
  if me is null then
    raise exception 'Sign in is required to join dating.';
  end if;
  if clean_seeking not in ('women', 'men', 'everyone') then
    clean_seeking := 'everyone';
  end if;
  if clean_gender not in ('woman', 'man', 'nonbinary', 'prefer_not_to_say') then
    clean_gender := 'prefer_not_to_say';
  end if;
  if char_length(coalesce(p_looking_for, '')) > 300 then
    raise exception 'Bio must be 300 characters or fewer.';
  end if;
  if coalesce(p_age_min, 18) < 18 or coalesce(p_age_max, 99) > 120 or coalesce(p_age_min, 18) > coalesce(p_age_max, 99) then
    raise exception 'Age range must be between 18 and 120, with minimum not above maximum.';
  end if;
  if char_length(coalesce(p_home_location, '')) > 100 or char_length(coalesce(p_state_location, '')) > 100 then
    raise exception 'Location fields must be 100 characters or fewer.';
  end if;

  insert into public.dating_profiles
    (user_id, is_active, seeking, gender, looking_for, age_min, age_max, interest_tags, updated_at)
  values
    (me, coalesce(p_is_active, true), clean_seeking, clean_gender, coalesce(p_looking_for, ''),
     coalesce(p_age_min, 18), coalesce(p_age_max, 99), '{}', now())
  on conflict (user_id) do update
    set is_active = excluded.is_active,
        seeking = excluded.seeking,
        gender = excluded.gender,
        looking_for = excluded.looking_for,
        age_min = excluded.age_min,
        age_max = excluded.age_max,
        updated_at = now();

  -- Keep the dating location in sync with the member's profile location.
  if p_home_location is not null or p_state_location is not null then
    insert into public.private_profiles (user_id, home_location, state_location, updated_at)
    values (me, coalesce(p_home_location, ''), coalesce(p_state_location, ''), now())
    on conflict (user_id) do update
      set home_location = coalesce(nullif(trim(p_home_location), ''), private_profiles.home_location),
          state_location = coalesce(nullif(trim(p_state_location), ''), private_profiles.state_location),
          updated_at = now();
  end if;
end;
$$;

revoke all on function public.save_dating_profile(boolean, text, text, text, integer, integer, text, text) from public;
grant execute on function public.save_dating_profile(boolean, text, text, text, integer, integer, text, text) to authenticated;

create or replace function public.dating_age_from_birthday(p_dob date)
returns integer
language sql
immutable
as $$
  select case when p_dob is null then null
    else extract(year from age(current_date, p_dob))::integer end;
$$;

create or replace function public.list_dating_candidates(p_region text default null)
returns table (
  id uuid,
  display_name text,
  avatar_url text,
  bio text,
  home_location text,
  state_location text,
  age integer,
  seeking text,
  gender text,
  looking_for text,
  liked_by_me boolean,
  liked_me boolean,
  is_match boolean,
  shared_interests text[]
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select * from public.dating_profiles where user_id = auth.uid()
  )
  select
    p.id,
    p.display_name,
    p.avatar_url,
    case when coalesce(pp.bio_public, true) then pp.bio else null end,
    case when coalesce(pp.home_location_public, true) then pp.home_location else null end,
    case when coalesce(pp.state_location_public, true) then pp.state_location else null end,
    public.dating_age_from_birthday(pp.date_of_birth),
    d.seeking,
    d.gender,
    d.looking_for,
    exists (select 1 from public.dating_likes l where l.liker_id = auth.uid() and l.liked_id = p.id),
    exists (select 1 from public.dating_likes l where l.liker_id = p.id and l.liked_id = auth.uid()),
    exists (select 1 from public.dating_likes l where l.liker_id = auth.uid() and l.liked_id = p.id)
      and exists (select 1 from public.dating_likes l where l.liker_id = p.id and l.liked_id = auth.uid()),
    array(
      select unnest(d.interest_tags)
      intersect
      select unnest(me.interest_tags)
      from me
    )
  from public.dating_profiles d
  join public.profiles p on p.id = d.user_id
  left join public.private_profiles pp on pp.user_id = p.id
  cross join me
  where auth.uid() is not null
    and d.is_active
    and d.user_id <> auth.uid()
    and (
      nullif(trim(coalesce(p_region, '')), '') is null
      or lower(coalesce(pp.state_location, '')) like '%' || lower(trim(p_region)) || '%'
      or lower(coalesce(pp.home_location, '')) like '%' || lower(trim(p_region)) || '%'
    )
    and (
      me.seeking = 'everyone' or me.seeking = d.gender or d.gender = 'prefer_not_to_say'
    )
    and (
      me.age_min is null or public.dating_age_from_birthday(pp.date_of_birth) is null
      or (public.dating_age_from_birthday(pp.date_of_birth) between me.age_min and me.age_max)
    )
  order by is_match desc, shared_interests desc, p.display_name
  limit 60;
$$;

revoke all on function public.list_dating_candidates(text) from public;
grant execute on function public.list_dating_candidates(text) to authenticated;

create or replace function public.like_dating_candidate(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  mutual boolean;
begin
  if me is null then
    raise exception 'Sign in is required to like someone.';
  end if;
  if p_user_id is null or p_user_id = me then
    raise exception 'Choose another Gather member.';
  end if;
  if not exists (select 1 from public.dating_profiles d where d.user_id = me and d.is_active) then
    raise exception 'Join dating to like people near you.';
  end if;
  if not exists (select 1 from public.dating_profiles d where d.user_id = p_user_id and d.is_active) then
    raise exception 'That person is no longer on dating.';
  end if;

  insert into public.dating_likes (liker_id, liked_id)
  values (me, p_user_id)
  on conflict (liker_id, liked_id) do nothing;

  select exists (
    select 1 from public.dating_likes
    where liker_id = p_user_id and liked_id = me
  ) into mutual;

  return mutual;
end;
$$;

revoke all on function public.like_dating_candidate(uuid) from public;
grant execute on function public.like_dating_candidate(uuid) to authenticated;

create or replace function public.unlike_dating_candidate(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.dating_likes
  where liker_id = auth.uid() and liked_id = p_user_id;
$$;

revoke all on function public.unlike_dating_candidate(uuid) from public;
grant execute on function public.unlike_dating_candidate(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- Realtime (optional but handy) + schema reload
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'friendships') then
      alter publication supabase_realtime add table public.friendships;
    end if;
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'marketplace_listings') then
      alter publication supabase_realtime add table public.marketplace_listings;
    end if;
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'dating_likes') then
      alter publication supabase_realtime add table public.dating_likes;
    end if;
  end if;
end;
$$;

notify pgrst, 'reload schema';
