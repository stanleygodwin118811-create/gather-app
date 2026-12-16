-- ============================================================================
-- Gather: Multiplayer games (invite a member, play against each other)
-- Run this file once in the Supabase SQL Editor for your project.
-- Requires the earlier Gather migrations (profiles, notifications).
-- It is safe to run more than once.
-- ============================================================================

create table if not exists public.game_challenges (
  id uuid primary key default gen_random_uuid(),
  game_id text not null check (game_id in ('chess', 'ttt')),
  challenger_id uuid not null references public.profiles (id) on delete cascade,
  opponent_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'cancelled', 'finished')),
  state jsonb not null default '{}'::jsonb,
  turn text,
  winner_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (challenger_id <> opponent_id)
);

create index if not exists game_challenges_challenger_idx on public.game_challenges (challenger_id, created_at desc);
create index if not exists game_challenges_opponent_idx on public.game_challenges (opponent_id, created_at desc);

alter table public.game_challenges enable row level security;
revoke all on public.game_challenges from anon, authenticated;
grant select on public.game_challenges to authenticated;

drop policy if exists "Players can view their game challenges" on public.game_challenges;
create policy "Players can view their game challenges"
  on public.game_challenges for select to authenticated
  using (challenger_id = (select auth.uid()) or opponent_id = (select auth.uid()));

-- Extend notifications to carry game events.
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('like', 'comment', 'friend_request', 'friend_accept', 'message', 'story', 'game_invite', 'game_result'));

create or replace function public.game_initial_state(p_game_id text)
returns jsonb
language sql
immutable
as $$
  select case p_game_id
    when 'ttt' then '{"board":["","","","","","","","",""],"turn":"X"}'::jsonb
    when 'chess' then '{"fen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1","turn":"w"}'::jsonb
    else '{}'::jsonb
  end;
$$;

create or replace function public.create_game_challenge(p_game_id text, p_opponent_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  new_id uuid;
  first_turn text;
begin
  if me is null then
    raise exception 'Sign in is required to invite someone to a game.';
  end if;
  if p_game_id is null or p_game_id not in ('chess', 'ttt') then
    raise exception 'That game cannot be played online yet.';
  end if;
  if p_opponent_id is null or p_opponent_id = me then
    raise exception 'Choose another Gather member to play against.';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_opponent_id) then
    raise exception 'That Gather member could not be found.';
  end if;

  first_turn := case p_game_id when 'ttt' then 'X' else 'w' end;

  insert into public.game_challenges (game_id, challenger_id, opponent_id, status, state, turn)
  values (p_game_id, me, p_opponent_id, 'pending', public.game_initial_state(p_game_id), first_turn)
  returning id into new_id;

  return new_id;
end;
$$;

revoke all on function public.create_game_challenge(text, uuid) from public;
grant execute on function public.create_game_challenge(text, uuid) to authenticated;

create or replace function public.list_game_challenges()
returns table (
  id uuid,
  game_id text,
  challenger_id uuid,
  opponent_id uuid,
  status text,
  state jsonb,
  turn text,
  winner_id uuid,
  created_at timestamptz,
  updated_at timestamptz,
  challenger_name text,
  challenger_avatar_url text,
  opponent_name text,
  opponent_avatar_url text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    g.id, g.game_id, g.challenger_id, g.opponent_id, g.status, g.state, g.turn, g.winner_id,
    g.created_at, g.updated_at,
    cp.display_name, cp.avatar_url, op.display_name, op.avatar_url
  from public.game_challenges g
  join public.profiles cp on cp.id = g.challenger_id
  join public.profiles op on op.id = g.opponent_id
  where auth.uid() is not null
    and (g.challenger_id = auth.uid() or g.opponent_id = auth.uid())
  order by g.updated_at desc
  limit 40;
$$;

revoke all on function public.list_game_challenges() from public;
grant execute on function public.list_game_challenges() to authenticated;

create or replace function public.respond_game_challenge(p_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  challenge public.game_challenges%rowtype;
begin
  if me is null then
    raise exception 'Sign in is required.';
  end if;
  select * into challenge from public.game_challenges where id = p_id;
  if not found then
    raise exception 'That game invite is no longer available.';
  end if;
  if challenge.opponent_id <> me then
    raise exception 'Only the invited member can respond to this invite.';
  end if;
  if challenge.status <> 'pending' then
    raise exception 'That game invite has already been answered.';
  end if;

  update public.game_challenges
    set status = case when coalesce(p_accept, false) then 'accepted' else 'declined' end,
        state = case when coalesce(p_accept, false) then public.game_initial_state(game_id) else state end,
        turn = case when coalesce(p_accept, false) then case game_id when 'ttt' then 'X' else 'w' end else turn end,
        updated_at = now()
  where id = p_id;
end;
$$;

revoke all on function public.respond_game_challenge(uuid, boolean) from public;
grant execute on function public.respond_game_challenge(uuid, boolean) to authenticated;

create or replace function public.update_game_challenge_state(
  p_id uuid,
  p_state jsonb,
  p_turn text,
  p_winner_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  challenge public.game_challenges%rowtype;
begin
  if me is null then
    raise exception 'Sign in is required.';
  end if;
  select * into challenge from public.game_challenges where id = p_id;
  if not found then
    raise exception 'That game is no longer available.';
  end if;
  if challenge.challenger_id <> me and challenge.opponent_id <> me then
    raise exception 'You are not part of this game.';
  end if;
  if challenge.status <> 'accepted' then
    raise exception 'That game is not in progress.';
  end if;
  if p_winner_id is not null and p_winner_id not in (challenge.challenger_id, challenge.opponent_id) then
    raise exception 'The winner must be one of the players.';
  end if;

  update public.game_challenges
    set state = coalesce(p_state, state),
        turn = coalesce(p_turn, turn),
        winner_id = coalesce(p_winner_id, winner_id),
        status = case when p_winner_id is not null then 'finished' else 'accepted' end,
        updated_at = now()
  where id = p_id;
end;
$$;

revoke all on function public.update_game_challenge_state(uuid, jsonb, text, uuid) from public;
grant execute on function public.update_game_challenge_state(uuid, jsonb, text, uuid) to authenticated;

create or replace function public.cancel_game_challenge(p_id uuid)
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
  update public.game_challenges
    set status = 'cancelled', updated_at = now()
  where id = p_id
    and status in ('pending', 'accepted')
    and (challenger_id = me or opponent_id = me);
end;
$$;

revoke all on function public.cancel_game_challenge(uuid) from public;
grant execute on function public.cancel_game_challenge(uuid) to authenticated;

-- Notifications for game invites and results ---------------------------------
create or replace function public.notify_gather_game_invite()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'pending' then
    insert into public.notifications (user_id, actor_id, kind, body, link_user_id)
    values (
      new.opponent_id, new.challenger_id, 'game_invite',
      case new.game_id when 'chess' then 'invited you to play Chess' else 'invited you to play Tic-tac-toe' end,
      new.challenger_id
    );
  end if;
  return new;
end;
$$;

drop trigger if exists on_gather_game_invite_notify on public.game_challenges;
create trigger on_gather_game_invite_notify
  after insert on public.game_challenges
  for each row execute procedure public.notify_gather_game_invite();

create or replace function public.notify_gather_game_result()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  other_id uuid;
begin
  if new.status = 'finished' and old.status <> 'finished' and new.winner_id is not null then
    other_id := case when new.winner_id = new.challenger_id then new.opponent_id else new.challenger_id end;
    insert into public.notifications (user_id, actor_id, kind, body, link_user_id)
    values (other_id, new.winner_id, 'game_result', 'won a game against you', new.winner_id);
  end if;
  return new;
end;
$$;

drop trigger if exists on_gather_game_result_notify on public.game_challenges;
create trigger on_gather_game_result_notify
  after update on public.game_challenges
  for each row execute procedure public.notify_gather_game_result();

-- Realtime -------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_challenges'
    ) then
    alter publication supabase_realtime add table public.game_challenges;
  end if;
end;
$$;

notify pgrst, 'reload schema';
