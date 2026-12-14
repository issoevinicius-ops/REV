-- Migration: 20261213170731_create_users_table
-- Applied on Supabase project REV (sa-east-1) via Supabase MCP on 2026-12-13.
-- NOTE: Current RLS policies allow anon/authenticated CRUD for initial MVP prototyping
-- (no authentication layer yet). Tighten policies once Supabase Auth is introduced.

create table if not exists public.users (
  id bigint generated always as identity primary key,
  first_name text not null check (char_length(btrim(first_name)) > 0),
  last_name text not null check (char_length(btrim(last_name)) > 0),
  email text not null check (position('@' in btrim(email)) > 1),
  created_at timestamptz not null default now()
);

create unique index if not exists users_email_lower_idx
  on public.users (lower(btrim(email)));

alter table public.users enable row level security;

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table public.users to anon, authenticated;
grant usage, select on sequence public.users_id_seq to anon, authenticated;

create policy "users_select_policy"
  on public.users
  for select
  to anon, authenticated
  using (true);

create policy "users_insert_policy"
  on public.users
  for insert
  to anon, authenticated
  with check (
    char_length(btrim(first_name)) > 0
    and char_length(btrim(last_name)) > 0
    and position('@' in btrim(email)) > 1
  );

create policy "users_update_policy"
  on public.users
  for update
  to anon, authenticated
  using (true)
  with check (
    char_length(btrim(first_name)) > 0
    and char_length(btrim(last_name)) > 0
    and position('@' in btrim(email)) > 1
  );

create policy "users_delete_policy"
  on public.users
  for delete
  to anon, authenticated
  using (true);

notify pgrst, 'reload schema';
