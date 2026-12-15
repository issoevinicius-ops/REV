-- Migration: 20261215190435_add_user_allowed_modules
-- Applied on Supabase project REV (sa-east-1) via Supabase MCP on 2026-12-15.
-- Adds per-user module permissions ('opportunities', 'settings') to public.users,
-- backfills existing users with full access, and enforces module-level RLS.

-- 1. Coluna allowed_modules com backfill seguro para usuários existentes
alter table public.users
  add column if not exists allowed_modules text[];

update public.users
set allowed_modules = array['opportunities', 'settings']::text[]
where allowed_modules is null;

alter table public.users
  alter column allowed_modules set default array['opportunities']::text[],
  alter column allowed_modules set not null;

alter table public.users
  drop constraint if exists users_allowed_modules_valid_chk;

alter table public.users
  add constraint users_allowed_modules_valid_chk
  check (allowed_modules <@ array['opportunities', 'settings']::text[]);

-- 2. Função auxiliar Zero-Trust para checagem de módulo no RLS
create or replace function private.has_module_access(p_module text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.users pu
    where lower(btrim(pu.email)) = private.verified_auth_email()
      and p_module = any(pu.allowed_modules)
  );
$$;

revoke all on function private.has_module_access(text) from public, anon;
grant execute on function private.has_module_access(text) to authenticated;

-- 3. Atualização das policies RLS em public.users
drop policy if exists "users_insert_registered_google" on public.users;
drop policy if exists "users_insert_settings_access" on public.users;
create policy "users_insert_settings_access"
  on public.users
  for insert
  to authenticated
  with check (
    (select private.has_module_access('settings'))
    and char_length(btrim(first_name)) > 0
    and char_length(btrim(last_name)) > 0
    and position('@' in btrim(email)) > 1
    and allowed_modules <@ array['opportunities', 'settings']::text[]
  );

drop policy if exists "users_update_registered_google" on public.users;
drop policy if exists "users_update_settings_access" on public.users;
create policy "users_update_settings_access"
  on public.users
  for update
  to authenticated
  using ((select private.has_module_access('settings')))
  with check (
    (select private.has_module_access('settings'))
    and char_length(btrim(first_name)) > 0
    and char_length(btrim(last_name)) > 0
    and position('@' in btrim(email)) > 1
    and allowed_modules <@ array['opportunities', 'settings']::text[]
    and (
      lower(btrim(email)) <> (select private.verified_auth_email())
      or 'settings' = any(allowed_modules)
    )
  );

drop policy if exists "users_delete_registered_auth" on public.users;
drop policy if exists "users_delete_settings_access" on public.users;
create policy "users_delete_settings_access"
  on public.users
  for delete
  to authenticated
  using (
    (select private.has_module_access('settings'))
    and lower(btrim(email)) <> (select private.verified_auth_email())
    and (select private.users_count()) > 1
  );

-- 4. Atualização das policies RLS em public.opportunities
drop policy if exists "opportunities_select_registered" on public.opportunities;
create policy "opportunities_select_registered"
  on public.opportunities
  for select
  to authenticated
  using ((select private.has_module_access('opportunities')));

drop policy if exists "opportunities_insert_registered" on public.opportunities;
create policy "opportunities_insert_registered"
  on public.opportunities
  for insert
  to authenticated
  with check ((select private.has_module_access('opportunities')));

drop policy if exists "opportunities_update_registered" on public.opportunities;
create policy "opportunities_update_registered"
  on public.opportunities
  for update
  to authenticated
  using ((select private.has_module_access('opportunities')))
  with check ((select private.has_module_access('opportunities')));

-- 5. Atualização das policies RLS em public.opportunity_contacts
drop policy if exists "opportunity_contacts_select_registered" on public.opportunity_contacts;
create policy "opportunity_contacts_select_registered"
  on public.opportunity_contacts
  for select
  to authenticated
  using ((select private.has_module_access('opportunities')));

drop policy if exists "opportunity_contacts_insert_registered" on public.opportunity_contacts;
create policy "opportunity_contacts_insert_registered"
  on public.opportunity_contacts
  for insert
  to authenticated
  with check ((select private.has_module_access('opportunities')));

drop policy if exists "opportunity_contacts_update_registered" on public.opportunity_contacts;
create policy "opportunity_contacts_update_registered"
  on public.opportunity_contacts
  for update
  to authenticated
  using ((select private.has_module_access('opportunities')))
  with check ((select private.has_module_access('opportunities')));

drop policy if exists "opportunity_contacts_delete_registered" on public.opportunity_contacts;
create policy "opportunity_contacts_delete_registered"
  on public.opportunity_contacts
  for delete
  to authenticated
  using ((select private.has_module_access('opportunities')));

-- 6. Atualização das policies RLS em public.opportunity_interactions
drop policy if exists "opportunity_interactions_select_registered" on public.opportunity_interactions;
create policy "opportunity_interactions_select_registered"
  on public.opportunity_interactions
  for select
  to authenticated
  using ((select private.has_module_access('opportunities')));

drop policy if exists "opportunity_interactions_insert_manual_registered" on public.opportunity_interactions;
create policy "opportunity_interactions_insert_manual_registered"
  on public.opportunity_interactions
  for insert
  to authenticated
  with check (
    (select private.has_module_access('opportunities'))
    and source = 'manual'
    and event_type in ('call', 'whatsapp', 'email', 'meeting', 'note')
  );

notify pgrst, 'reload schema';
