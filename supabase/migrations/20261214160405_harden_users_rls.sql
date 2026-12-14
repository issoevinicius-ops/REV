-- Migration: 20261214160405_harden_users_rls
-- Applied on Supabase project REV (sa-east-1) via Supabase MCP on 2026-12-14.
-- Hardens public.users privileges and RLS policies so only authenticated
-- Google OAuth users pre-registered in public.users can access or manage rows.

drop policy if exists "users_select_policy" on public.users;
drop policy if exists "users_insert_policy" on public.users;
drop policy if exists "users_update_policy" on public.users;
drop policy if exists "users_delete_policy" on public.users;

revoke all on table public.users from public, anon;
revoke all on sequence public.users_id_seq from public, anon;

grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.users to authenticated;
grant usage, select on sequence public.users_id_seq to authenticated;

alter table public.users enable row level security;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create or replace function private.verified_google_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(btrim(au.email))
  from auth.users au
  where au.id = auth.uid()
    and auth.uid() is not null
    and coalesce(auth.jwt() -> 'app_metadata' ->> 'provider', '') = 'google'
    and au.is_anonymous is false
    and au.email is not null
    and au.email_confirmed_at is not null
    and au.deleted_at is null
    and (au.banned_until is null or au.banned_until <= now())
  limit 1;
$$;

create or replace function private.is_registered_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.users pu
    where lower(btrim(pu.email)) = private.verified_google_email()
  );
$$;

create or replace function private.users_count()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) from public.users;
$$;

revoke all on function private.verified_google_email() from public, anon;
revoke all on function private.is_registered_user() from public, anon;
revoke all on function private.users_count() from public, anon;

grant execute on function private.verified_google_email() to authenticated;
grant execute on function private.is_registered_user() to authenticated;
grant execute on function private.users_count() to authenticated;

create policy "users_select_registered_google"
  on public.users
  for select
  to authenticated
  using ((select private.is_registered_user()));

create policy "users_insert_registered_google"
  on public.users
  for insert
  to authenticated
  with check (
    (select private.is_registered_user())
    and char_length(btrim(first_name)) > 0
    and char_length(btrim(last_name)) > 0
    and position('@' in btrim(email)) > 1
  );

create policy "users_update_registered_google"
  on public.users
  for update
  to authenticated
  using ((select private.is_registered_user()))
  with check (
    (select private.is_registered_user())
    and char_length(btrim(first_name)) > 0
    and char_length(btrim(last_name)) > 0
    and position('@' in btrim(email)) > 1
  );

create policy "users_delete_registered_google"
  on public.users
  for delete
  to authenticated
  using (
    (select private.is_registered_user())
    and lower(btrim(email)) <> (select private.verified_google_email())
    and (select private.users_count()) > 1
  );

notify pgrst, 'reload schema';
