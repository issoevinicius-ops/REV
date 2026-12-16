-- Migration: 20261216165301_rename_opportunities_to_prospects
-- Applied on Supabase project REV (sa-east-1) via Supabase MCP on 2026-12-16.
-- Renames module key 'opportunities' -> 'prospects' and tables
-- public.opportunities -> public.prospects,
-- public.opportunity_contacts -> public.prospect_contacts,
-- public.opportunity_interactions -> public.prospect_interactions
-- along with sequences, constraints, indexes, triggers, and RLS policies.

-- 1. Drop triggers before renaming tables/columns
drop trigger if exists trg_opportunities_timeline on public.opportunities;
drop trigger if exists trg_opportunity_contacts_timeline on public.opportunity_contacts;
drop trigger if exists set_opportunities_updated_at on public.opportunities;
drop trigger if exists set_opportunity_contacts_updated_at on public.opportunity_contacts;

-- 2. Drop old RLS policies referencing 'opportunities'
drop policy if exists "users_insert_settings_access" on public.users;
drop policy if exists "users_update_settings_access" on public.users;

drop policy if exists "opportunities_select_registered" on public.opportunities;
drop policy if exists "opportunities_insert_registered" on public.opportunities;
drop policy if exists "opportunities_update_registered" on public.opportunities;

drop policy if exists "opportunity_contacts_select_registered" on public.opportunity_contacts;
drop policy if exists "opportunity_contacts_insert_registered" on public.opportunity_contacts;
drop policy if exists "opportunity_contacts_update_registered" on public.opportunity_contacts;
drop policy if exists "opportunity_contacts_delete_registered" on public.opportunity_contacts;

drop policy if exists "opportunity_interactions_select_registered" on public.opportunity_interactions;
drop policy if exists "opportunity_interactions_insert_manual_registered" on public.opportunity_interactions;

-- 3. Migrate public.users.allowed_modules ('opportunities' -> 'prospects')
alter table public.users
  drop constraint if exists users_allowed_modules_valid_chk;

update public.users
set allowed_modules = array_replace(allowed_modules, 'opportunities', 'prospects')
where 'opportunities' = any(allowed_modules);

alter table public.users
  alter column allowed_modules set default array['prospects']::text[];

alter table public.users
  add constraint users_allowed_modules_valid_chk
  check (allowed_modules <@ array['prospects', 'settings']::text[]);

-- 4. Rename tables and foreign-key columns
alter table public.opportunities rename to prospects;
alter table public.opportunity_contacts rename to prospect_contacts;
alter table public.opportunity_interactions rename to prospect_interactions;

alter table public.prospect_contacts rename column opportunity_id to prospect_id;
alter table public.prospect_interactions rename column opportunity_id to prospect_id;

-- 5. Rename sequences, constraints, and indexes
alter sequence if exists public.opportunities_id_seq rename to prospects_id_seq;
alter sequence if exists public.opportunity_contacts_id_seq rename to prospect_contacts_id_seq;
alter sequence if exists public.opportunity_interactions_id_seq rename to prospect_interactions_id_seq;

alter table public.prospects rename constraint opportunities_empresa_id_not_blank to prospects_empresa_id_not_blank;
alter table public.prospects rename constraint opportunities_empresa_id_digits_fmt to prospects_empresa_id_digits_fmt;
alter table public.prospects rename constraint opportunities_empresa_id_digits_key to prospects_empresa_id_digits_key;
alter table public.prospects rename constraint opportunities_empresa_cnpj_digits_fmt to prospects_empresa_cnpj_digits_fmt;
alter table public.prospects rename constraint opportunities_empresa_nome_not_blank to prospects_empresa_nome_not_blank;
alter table public.prospects rename constraint opportunities_notes_max_len to prospects_notes_max_len;

alter table public.prospect_contacts rename constraint opportunity_contacts_opportunity_id_fkey to prospect_contacts_prospect_id_fkey;
alter table public.prospect_contacts rename constraint opportunity_contacts_name_not_blank to prospect_contacts_name_not_blank;
alter table public.prospect_contacts rename constraint opportunity_contacts_role_max_len to prospect_contacts_role_max_len;
alter table public.prospect_contacts rename constraint opportunity_contacts_phone_max_len to prospect_contacts_phone_max_len;
alter table public.prospect_contacts rename constraint opportunity_contacts_email_fmt to prospect_contacts_email_fmt;

alter table public.prospect_interactions rename constraint opportunity_interactions_opportunity_id_fkey to prospect_interactions_prospect_id_fkey;
alter table public.prospect_interactions rename constraint opportunity_interactions_source_chk to prospect_interactions_source_chk;
alter table public.prospect_interactions rename constraint opportunity_interactions_event_type_chk to prospect_interactions_event_type_chk;
alter table public.prospect_interactions rename constraint opportunity_interactions_description_chk to prospect_interactions_description_chk;

alter index if exists public.opportunities_empresa_cnpj_digits_idx rename to prospects_empresa_cnpj_digits_idx;
alter index if exists public.opportunities_owner_user_id_idx rename to prospects_owner_user_id_idx;
alter index if exists public.opportunities_created_by_user_id_idx rename to prospects_created_by_user_id_idx;
alter index if exists public.opportunities_created_at_desc_idx rename to prospects_created_at_desc_idx;

alter index if exists public.opportunity_contacts_opp_created_idx rename to prospect_contacts_prospect_created_idx;
alter index if exists public.opportunity_contacts_created_by_idx rename to prospect_contacts_created_by_idx;

alter index if exists public.opportunity_interactions_opp_created_idx rename to prospect_interactions_prospect_created_idx;
alter index if exists public.opportunity_interactions_actor_idx rename to prospect_interactions_actor_idx;

-- 6. Recreate updated_at & timeline trigger functions for prospects
create trigger set_prospects_updated_at
  before update on public.prospects
  for each row
  execute function private.set_updated_at();

create trigger set_prospect_contacts_updated_at
  before update on public.prospect_contacts
  for each row
  execute function private.set_updated_at();

create or replace function private.log_prospect_timeline_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id bigint;
begin
  if tg_op = 'INSERT' then
    v_actor_id := coalesce(new.created_by_user_id, private.resolve_current_rev_user_id());

    insert into public.prospect_interactions (
      prospect_id, actor_user_id, source, event_type, description, metadata
    ) values (
      new.id,
      v_actor_id,
      'system',
      'imported',
      'Prospecção importada da base de origem.',
      jsonb_build_object(
        'empresa_id', new.empresa_id,
        'owner_user_id', new.owner_user_id
      )
    );
    return new;
  end if;

  if tg_op = 'UPDATE' then
    v_actor_id := private.resolve_current_rev_user_id();

    if old.owner_user_id is distinct from new.owner_user_id then
      insert into public.prospect_interactions (
        prospect_id, actor_user_id, source, event_type, description, metadata
      ) values (
        new.id,
        v_actor_id,
        'system',
        'owner_changed',
        'Responsável atualizado.',
        jsonb_build_object(
          'previous_owner_user_id', old.owner_user_id,
          'new_owner_user_id', new.owner_user_id
        )
      );
    end if;

    if old.notes is distinct from new.notes then
      insert into public.prospect_interactions (
        prospect_id, actor_user_id, source, event_type, description, metadata
      ) values (
        new.id,
        v_actor_id,
        'system',
        'notes_updated',
        'Notas atualizadas.',
        jsonb_build_object(
          'previous_length', char_length(old.notes),
          'new_length', char_length(new.notes)
        )
      );
    end if;

    return new;
  end if;

  return new;
end;
$$;

create trigger trg_prospects_timeline
  after insert or update on public.prospects
  for each row
  execute function private.log_prospect_timeline_events();

create or replace function private.log_prospect_contact_added()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id bigint;
begin
  v_actor_id := coalesce(new.created_by_user_id, private.resolve_current_rev_user_id());

  insert into public.prospect_interactions (
    prospect_id, actor_user_id, source, event_type, description, metadata
  ) values (
    new.prospect_id,
    v_actor_id,
    'system',
    'contact_added',
    format('Contato adicionado: %s', new.name),
    jsonb_build_object(
      'contact_id', new.id,
      'name', new.name,
      'role', new.role,
      'phone', new.phone,
      'email', new.email
    )
  );

  return new;
end;
$$;

create trigger trg_prospect_contacts_timeline
  after insert on public.prospect_contacts
  for each row
  execute function private.log_prospect_contact_added();

drop function if exists private.log_opportunity_timeline_events();
drop function if exists private.log_opportunity_contact_added();

-- 7. Recreate RLS policies using 'prospects'
create policy "users_insert_settings_access"
  on public.users
  for insert
  to authenticated
  with check (
    (select private.has_module_access('settings'))
    and char_length(btrim(first_name)) > 0
    and char_length(btrim(last_name)) > 0
    and position('@' in btrim(email)) > 1
    and allowed_modules <@ array['prospects', 'settings']::text[]
  );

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
    and allowed_modules <@ array['prospects', 'settings']::text[]
    and (
      lower(btrim(email)) <> (select private.verified_auth_email())
      or 'settings' = any(allowed_modules)
    )
  );

create policy "prospects_select_registered"
  on public.prospects
  for select
  to authenticated
  using ((select private.has_module_access('prospects')));

create policy "prospects_insert_registered"
  on public.prospects
  for insert
  to authenticated
  with check ((select private.has_module_access('prospects')));

create policy "prospects_update_registered"
  on public.prospects
  for update
  to authenticated
  using ((select private.has_module_access('prospects')))
  with check ((select private.has_module_access('prospects')));

create policy "prospect_contacts_select_registered"
  on public.prospect_contacts
  for select
  to authenticated
  using ((select private.has_module_access('prospects')));

create policy "prospect_contacts_insert_registered"
  on public.prospect_contacts
  for insert
  to authenticated
  with check ((select private.has_module_access('prospects')));

create policy "prospect_contacts_update_registered"
  on public.prospect_contacts
  for update
  to authenticated
  using ((select private.has_module_access('prospects')))
  with check ((select private.has_module_access('prospects')));

create policy "prospect_contacts_delete_registered"
  on public.prospect_contacts
  for delete
  to authenticated
  using ((select private.has_module_access('prospects')));

create policy "prospect_interactions_select_registered"
  on public.prospect_interactions
  for select
  to authenticated
  using ((select private.has_module_access('prospects')));

create policy "prospect_interactions_insert_manual_registered"
  on public.prospect_interactions
  for insert
  to authenticated
  with check (
    (select private.has_module_access('prospects'))
    and source = 'manual'
    and event_type in ('call', 'whatsapp', 'email', 'meeting', 'note')
  );

notify pgrst, 'reload schema';
