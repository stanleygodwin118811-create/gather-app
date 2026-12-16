-- ============================================================================
-- Gather: Marketplace currency picker + emoji reactions on comments
-- Run this file once in the Supabase SQL Editor for your project.
-- Requires supabase-friends-marketplace-dating.sql and
-- supabase-notifications-and-listing-photos.sql to have been run first.
-- It is safe to run more than once.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Marketplace listing currency
-- ----------------------------------------------------------------------------
alter table public.marketplace_listings
  add column if not exists currency text not null default 'USD';

alter table public.marketplace_listings
  drop constraint if exists marketplace_listings_currency_check;
alter table public.marketplace_listings
  add constraint marketplace_listings_currency_check
  check (currency in ('USD', 'EUR', 'GBP', 'NGN', 'GHS', 'KES', 'ZAR', 'CAD', 'AUD', 'INR', 'JPY', 'CNY', 'BRL', 'AED', 'CHF', 'SEK', 'PHP', 'IDR'));

drop function if exists public.create_marketplace_listing(text, text, numeric, text, text, text[]);

create or replace function public.create_marketplace_listing(
  p_title text,
  p_description text,
  p_price numeric,
  p_currency text,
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
  clean_currency text := upper(coalesce(nullif(trim(p_currency), ''), 'USD'));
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
  if clean_currency not in ('USD', 'EUR', 'GBP', 'NGN', 'GHS', 'KES', 'ZAR', 'CAD', 'AUD', 'INR', 'JPY', 'CNY', 'BRL', 'AED', 'CHF', 'SEK', 'PHP', 'IDR') then
    raise exception 'Choose a supported currency.';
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
    (seller_id, title, description, price, currency, category, location, image_url, image_urls)
  values
    (me, trim(p_title), coalesce(p_description, ''), p_price, clean_currency, clean_category,
     coalesce(p_location, ''), clean_urls[1], clean_urls)
  returning id into new_id;

  return new_id;
end;
$$;

revoke all on function public.create_marketplace_listing(text, text, numeric, text, text, text, text[]) from public;
grant execute on function public.create_marketplace_listing(text, text, numeric, text, text, text, text[]) to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Emoji reactions on comments
-- ----------------------------------------------------------------------------
create table if not exists public.comment_reactions (
  comment_id uuid not null references public.comments (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id, emoji)
);

create index if not exists comment_reactions_comment_idx on public.comment_reactions (comment_id);

alter table public.comment_reactions enable row level security;
revoke all on public.comment_reactions from anon, authenticated;
grant select on public.comment_reactions to authenticated;

drop policy if exists "Signed-in users can view comment reactions" on public.comment_reactions;
create policy "Signed-in users can view comment reactions"
  on public.comment_reactions for select to authenticated
  using (true);

create or replace function public.toggle_comment_reaction(p_comment_id uuid, p_emoji text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  clean_emoji text := trim(coalesce(p_emoji, ''));
  removed integer;
begin
  if me is null then
    raise exception 'Sign in is required to react to comments.';
  end if;
  if p_comment_id is null then
    raise exception 'Choose a comment to react to.';
  end if;
  if char_length(clean_emoji) not between 1 and 16 then
    raise exception 'Choose a valid emoji reaction.';
  end if;
  if not exists (select 1 from public.comments c where c.id = p_comment_id) then
    raise exception 'That comment is no longer available.';
  end if;

  delete from public.comment_reactions
  where comment_id = p_comment_id and user_id = me and emoji = clean_emoji;
  get diagnostics removed = row_count;

  if removed > 0 then
    return false;
  end if;

  insert into public.comment_reactions (comment_id, user_id, emoji)
  values (p_comment_id, me, clean_emoji)
  on conflict (comment_id, user_id, emoji) do nothing;
  return true;
end;
$$;

revoke all on function public.toggle_comment_reaction(uuid, text) from public;
grant execute on function public.toggle_comment_reaction(uuid, text) to authenticated;

-- Realtime -------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'comment_reactions'
    ) then
    alter publication supabase_realtime add table public.comment_reactions;
  end if;
end;
$$;

notify pgrst, 'reload schema';
