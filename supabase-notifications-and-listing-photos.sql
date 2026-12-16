-- ============================================================================
-- Gather: Notifications (real-time) and multi-photo Marketplace listings
-- Run this file once in the Supabase SQL Editor for your project.
-- Requires supabase-friends-marketplace-dating.sql to have been run first.
-- It is safe to run more than once.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Multiple photos per Marketplace listing
-- ----------------------------------------------------------------------------
alter table public.marketplace_listings
  add column if not exists image_urls text[] not null default '{}';

update public.marketplace_listings
  set image_urls = array[image_url]
  where image_url is not null and image_url <> '' and cardinality(image_urls) = 0;

drop function if exists public.create_marketplace_listing(text, text, numeric, text, text, text);

create or replace function public.create_marketplace_listing(
  p_title text,
  p_description text,
  p_price numeric,
  p_category text,
  p_location text,
  p_image_urls text[]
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
  clean_urls text[];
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

  select coalesce(array_agg(url), '{}') into clean_urls
  from (
    select nullif(trim(u), '') as url
    from unnest(coalesce(p_image_urls, '{}')) as u
    limit 8
  ) urls
  where url is not null;

  insert into public.marketplace_listings
    (seller_id, title, description, price, category, location, image_url, image_urls)
  values
    (me, trim(p_title), coalesce(p_description, ''), p_price, clean_category,
     coalesce(p_location, ''), clean_urls[1], clean_urls)
  returning id into new_id;

  return new_id;
end;
$$;

revoke all on function public.create_marketplace_listing(text, text, numeric, text, text, text[]) from public;
grant execute on function public.create_marketplace_listing(text, text, numeric, text, text, text[]) to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Notifications (real-time)
-- ----------------------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  kind text not null check (kind in ('like', 'comment', 'friend_request', 'friend_accept', 'message', 'story')),
  body text not null default '' check (char_length(body) <= 500),
  link_post_id uuid,
  link_user_id uuid,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_created_at_idx
  on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

drop policy if exists "Users can view their own notifications" on public.notifications;
create policy "Users can view their own notifications"
  on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users can mark their notifications read" on public.notifications;
create policy "Users can mark their notifications read"
  on public.notifications for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Trigger helpers run as the table owner so they can write notifications on
-- behalf of other members without granting insert access to clients.
create or replace function public.notify_gather_like()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  post_author uuid;
begin
  select author_id into post_author from public.posts where id = new.post_id;
  if post_author is null or post_author = new.user_id then
    return new;
  end if;
  insert into public.notifications (user_id, actor_id, kind, body, link_post_id)
  values (post_author, new.user_id, 'like', 'liked your post', new.post_id);
  return new;
end;
$$;

drop trigger if exists on_gather_post_like_notify on public.post_likes;
create trigger on_gather_post_like_notify
  after insert on public.post_likes
  for each row execute procedure public.notify_gather_like();

create or replace function public.notify_gather_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  post_author uuid;
begin
  select author_id into post_author from public.posts where id = new.post_id;
  if post_author is null or post_author = new.author_id then
    return new;
  end if;
  insert into public.notifications (user_id, actor_id, kind, body, link_post_id)
  values (post_author, new.author_id, 'comment', left(coalesce(new.content, ''), 120), new.post_id);
  return new;
end;
$$;

drop trigger if exists on_gather_comment_notify on public.comments;
create trigger on_gather_comment_notify
  after insert on public.comments
  for each row execute procedure public.notify_gather_comment();

create or replace function public.notify_gather_friend_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'pending' then
    insert into public.notifications (user_id, actor_id, kind, body, link_user_id)
    values (new.addressee_id, new.requester_id, 'friend_request', 'sent you a friend request', new.requester_id);
  end if;
  return new;
end;
$$;

drop trigger if exists on_gather_friend_request_notify on public.friendships;
create trigger on_gather_friend_request_notify
  after insert on public.friendships
  for each row execute procedure public.notify_gather_friend_request();

create or replace function public.notify_gather_friend_accept()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'accepted' and old.status <> 'accepted' then
    insert into public.notifications (user_id, actor_id, kind, body, link_user_id)
    values (new.requester_id, new.addressee_id, 'friend_accept', 'accepted your friend request', new.addressee_id);
  end if;
  return new;
end;
$$;

drop trigger if exists on_gather_friend_accept_notify on public.friendships;
create trigger on_gather_friend_accept_notify
  after update on public.friendships
  for each row execute procedure public.notify_gather_friend_accept();

create or replace function public.notify_gather_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (user_id, actor_id, kind, body, link_user_id)
  values (new.recipient_id, new.sender_id, 'message', left(coalesce(new.body, ''), 120), new.sender_id);
  return new;
end;
$$;

drop trigger if exists on_gather_message_notify on public.messages;
create trigger on_gather_message_notify
  after insert on public.messages
  for each row execute procedure public.notify_gather_message();

create or replace function public.notify_gather_story()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (user_id, actor_id, kind, body, link_user_id)
  select p.id, new.user_id, 'story', 'shared a new story', new.user_id
  from public.profiles p
  where p.id <> new.user_id;
  return new;
end;
$$;

drop trigger if exists on_gather_story_notify on public.stories;
create trigger on_gather_story_notify
  after insert on public.stories
  for each row execute procedure public.notify_gather_story();

-- Client RPCs ---------------------------------------------------------------

create or replace function public.list_gather_notifications(p_limit integer default 50)
returns table (
  id uuid,
  kind text,
  body text,
  link_post_id uuid,
  link_user_id uuid,
  read_at timestamptz,
  created_at timestamptz,
  actor_id uuid,
  actor_name text,
  actor_avatar_url text
)
language sql
stable
security definer
set search_path = ''
as $$
  select n.id, n.kind, n.body, n.link_post_id, n.link_user_id, n.read_at, n.created_at,
         n.actor_id, p.display_name, p.avatar_url
  from public.notifications n
  left join public.profiles p on p.id = n.actor_id
  where auth.uid() is not null
    and n.user_id = auth.uid()
  order by n.created_at desc
  limit greatest(1, least(coalesce(p_limit, 50), 100));
$$;

revoke all on function public.list_gather_notifications(integer) from public;
grant execute on function public.list_gather_notifications(integer) to authenticated;

create or replace function public.mark_gather_notifications_read(p_ids uuid[] default null)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.notifications
    set read_at = now()
  where user_id = auth.uid()
    and read_at is null
    and (p_ids is null or id = any(p_ids));
$$;

revoke all on function public.mark_gather_notifications_read(uuid[]) from public;
grant execute on function public.mark_gather_notifications_read(uuid[]) to authenticated;

-- Realtime -------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
    ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;

notify pgrst, 'reload schema';
