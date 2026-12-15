alter table public.posts
  add column if not exists deleted_at timestamptz,
  add column if not exists archived_at timestamptz;

create index if not exists posts_author_deleted_at_idx
  on public.posts (author_id, deleted_at)
  where deleted_at is not null;

create index if not exists posts_author_archived_at_idx
  on public.posts (author_id, archived_at)
  where archived_at is not null;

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
