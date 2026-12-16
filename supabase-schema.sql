create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60),
  avatar_url text,
  cover_url text,
  country text not null default '',
  created_at timestamptz not null default now()
);
alter table public.profiles
  add column if not exists cover_url text;
alter table public.profiles
  add column if not exists country text not null default '';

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

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 2000),
  status text not null default 'accepted' check (status in ('requested', 'accepted', 'rejected')),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (sender_id <> recipient_id)
);
alter table public.messages add column if not exists status text not null default 'accepted' check (status in ('requested', 'accepted', 'rejected'));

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

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id) on delete cascade,
  content text not null default '' check (char_length(content) <= 5000),
  image_url text,
  media_type text not null default 'image' check (media_type in ('image', 'video')),
  repost_of uuid references public.posts (id) on delete set null,
  deleted_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  check (char_length(content) > 0 or image_url is not null)
);
alter table public.posts add column if not exists repost_of uuid references public.posts (id) on delete set null;
alter table public.posts add column if not exists media_type text not null default 'image' check (media_type in ('image', 'video'));
alter table public.posts add column if not exists deleted_at timestamptz;
alter table public.posts add column if not exists archived_at timestamptz;

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  content text not null check (char_length(content) between 1 and 240),
  parent_comment_id uuid,
  created_at timestamptz not null default now(),
  constraint comments_id_post_id_key unique (id, post_id),
  constraint comments_parent_same_post_fkey
    foreign key (parent_comment_id, post_id)
    references public.comments (id, post_id) on delete cascade
);
alter table public.comments add column if not exists parent_comment_id uuid;
create unique index if not exists comments_id_post_id_key on public.comments (id, post_id);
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

create table if not exists public.post_likes (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.post_saves (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create index if not exists posts_created_at_idx on public.posts (created_at desc);
create index if not exists posts_author_deleted_at_idx on public.posts (author_id, deleted_at) where deleted_at is not null;
create index if not exists posts_author_archived_at_idx on public.posts (author_id, archived_at) where archived_at is not null;
create unique index if not exists posts_author_repost_idx on public.posts (author_id, repost_of) where repost_of is not null;
create index if not exists comments_post_created_at_idx on public.comments (post_id, created_at);
create index if not exists comments_parent_comment_id_idx on public.comments (parent_comment_id);
create index if not exists post_likes_post_id_idx on public.post_likes (post_id);
create index if not exists communities_created_at_idx on public.communities (created_at desc);
create index if not exists community_members_user_id_idx on public.community_members (user_id);
create index if not exists messages_sender_created_at_idx on public.messages (sender_id, created_at desc);
create index if not exists messages_recipient_created_at_idx on public.messages (recipient_id, created_at desc);

do $$
declare
  table_name text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    execute 'create publication supabase_realtime';
  end if;

  foreach table_name in array array['profiles', 'posts', 'comments', 'post_likes', 'post_saves', 'communities', 'community_members', 'community_roles', 'messages'] loop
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

grant usage on schema public to authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update on public.private_profiles to authenticated;
grant select, insert on public.communities to authenticated;
grant select, insert, delete on public.community_members to authenticated;
revoke all on public.community_roles from anon, authenticated;
grant select, insert, update, delete on public.posts to authenticated;
grant select, insert, update, delete on public.comments to authenticated;
grant select, insert, delete on public.post_likes to authenticated;
grant select, insert, delete on public.post_saves to authenticated;
revoke all on public.messages from anon, authenticated;
grant select on public.messages to authenticated;
grant update (read_at) on public.messages to authenticated;

create or replace function public.create_gather_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'Gather member'
    )
  );
  return new;
end;
$$;

drop trigger if exists on_gather_user_created on auth.users;
create trigger on_gather_user_created
  after insert on auth.users
  for each row execute procedure public.create_gather_profile();

alter table public.profiles enable row level security;
alter table public.private_profiles enable row level security;
alter table public.communities enable row level security;
alter table public.community_members enable row level security;
alter table public.community_roles enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;
alter table public.post_likes enable row level security;
alter table public.post_saves enable row level security;
alter table public.messages enable row level security;

drop policy if exists "Authenticated users can view profiles" on public.profiles;
create policy "Authenticated users can view profiles"
  on public.profiles for select to authenticated using (true);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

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

drop policy if exists "Authenticated users can view posts" on public.posts;
create policy "Authenticated users can view posts"
  on public.posts for select to authenticated
  using (
    (deleted_at is null and archived_at is null)
    or author_id = (select auth.uid())
  );

drop policy if exists "Users can create their own posts" on public.posts;
create policy "Users can create their own posts"
  on public.posts for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and deleted_at is null
    and archived_at is null
  );

drop policy if exists "Users can edit their own posts" on public.posts;
create policy "Users can edit their own posts"
  on public.posts for update to authenticated
  using (author_id = (select auth.uid()))
  with check (author_id = (select auth.uid()));

drop policy if exists "Users can delete their own posts" on public.posts;
create policy "Users can delete their own posts"
  on public.posts for delete to authenticated
  using (author_id = (select auth.uid()));

drop policy if exists "Authenticated users can view comments" on public.comments;
create policy "Authenticated users can view comments"
  on public.comments for select to authenticated using (true);

drop policy if exists "Users can create their own comments" on public.comments;
create policy "Users can create their own comments"
  on public.comments for insert to authenticated
  with check (author_id = (select auth.uid()));

drop policy if exists "Users can edit their own comments" on public.comments;
create policy "Users can edit their own comments"
  on public.comments for update to authenticated
  using (author_id = (select auth.uid()))
  with check (author_id = (select auth.uid()));

drop policy if exists "Users can delete their own comments" on public.comments;
create policy "Users can delete their own comments"
  on public.comments for delete to authenticated
  using (author_id = (select auth.uid()));

drop policy if exists "Authenticated users can view likes" on public.post_likes;
create policy "Authenticated users can view likes"
  on public.post_likes for select to authenticated using (true);

drop policy if exists "Users can like posts as themselves" on public.post_likes;
create policy "Users can like posts as themselves"
  on public.post_likes for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "Users can remove their own likes" on public.post_likes;
create policy "Users can remove their own likes"
  on public.post_likes for delete to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users can view their own saved posts" on public.post_saves;
create policy "Users can view their own saved posts"
  on public.post_saves for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users can save posts as themselves" on public.post_saves;
create policy "Users can save posts as themselves"
  on public.post_saves for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "Users can remove their own saved posts" on public.post_saves;
create policy "Users can remove their own saved posts"
  on public.post_saves for delete to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users can view their own messages" on public.messages;
create policy "Users can view their own messages"
  on public.messages for select to authenticated
  using (sender_id = (select auth.uid()) or recipient_id = (select auth.uid()));

drop policy if exists "Recipients can mark messages as read" on public.messages;
create policy "Recipients can mark messages as read"
  on public.messages for update to authenticated
  using (recipient_id = (select auth.uid()))
  with check (recipient_id = (select auth.uid()));

drop function if exists public.update_gather_profile(text, text, text, text, text, date);
drop function if exists public.update_gather_profile(text, text, text, text, text, text, date);
drop function if exists public.update_gather_profile(text, text, text, text, text, text, date, boolean, boolean, boolean, boolean);
create or replace function public.update_gather_profile(
  p_display_name text,
  p_bio text,
  p_home_location text,
  p_state_location text,
  p_avatar_url text,
  p_cover_url text,
  p_country text,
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
      cover_url = p_cover_url,
      country = coalesce(p_country, '')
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

revoke all on function public.update_gather_profile(text, text, text, text, text, text, text, date, boolean, boolean, boolean, boolean, boolean) from public;
grant execute on function public.update_gather_profile(text, text, text, text, text, text, text, date, boolean, boolean, boolean, boolean, boolean) to authenticated;

drop function if exists public.get_gather_profile(uuid);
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
  country text,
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
    p.country,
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

create or replace function public.send_gather_message(
  p_recipient_id uuid,
  p_body text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  is_friend boolean := false;
begin
  if me is null then
    raise exception 'Sign in is required to send a message.';
  end if;
  if p_recipient_id is null or p_recipient_id = me then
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

  select exists (
    select 1 from public.friendships f
    where ((f.requester_id = me and f.addressee_id = p_recipient_id)
       or (f.requester_id = p_recipient_id and f.addressee_id = me))
      and f.status = 'accepted'
  ) into is_friend;

  insert into public.messages (sender_id, recipient_id, body, status)
  values (me, p_recipient_id, trim(p_body), case when is_friend then 'accepted' else 'requested' end);
end;
$$;

revoke all on function public.send_gather_message(uuid, text) from public;
grant execute on function public.send_gather_message(uuid, text) to authenticated;

create or replace function public.accept_message_request(p_message_id uuid)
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
  update public.messages
    set status = 'accepted'
  where id = p_message_id
    and recipient_id = me
    and status = 'requested';
  if not found then
    raise exception 'No pending message request found.';
  end if;
end;
$$;

revoke all on function public.accept_message_request(uuid) from public;
grant execute on function public.accept_message_request(uuid) to authenticated;

create or replace function public.reject_message_request(p_message_id uuid)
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
  update public.messages
    set status = 'rejected'
  where id = p_message_id
    and recipient_id = me
    and status = 'requested';
  if not found then
    raise exception 'No pending message request found.';
  end if;
end;
$$;

revoke all on function public.reject_message_request(uuid) from public;
grant execute on function public.reject_message_request(uuid) to authenticated;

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

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-photos', 'post-photos', true, 52428800, array['image/jpeg', 'video/mp4', 'video/webm'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users can upload photos to their own folder" on storage.objects;
create policy "Users can upload photos to their own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'post-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Users can delete photos from their own folder" on storage.objects;
create policy "Users can delete photos from their own folder"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'post-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create extension if not exists pg_cron with schema pg_catalog;

create or replace function public.purge_expired_gather_posts()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  purged_count bigint;
begin
  delete from public.posts
  where deleted_at <= now() - interval '30 days'
     or archived_at <= now() - interval '30 days';
  get diagnostics purged_count = row_count;
  return purged_count;
end;
$$;

revoke all on function public.purge_expired_gather_posts() from public;

select cron.schedule(
  'gather-purge-expired-posts',
  '0 * * * *',
  'select public.purge_expired_gather_posts();'
);

notify pgrst, 'reload schema';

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
