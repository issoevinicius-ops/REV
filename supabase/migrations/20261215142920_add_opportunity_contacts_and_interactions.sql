-- Migration: 20261215142920_add_opportunity_contacts_and_interactions
-- Applied on Supabase project REV (sa-east-1) via Supabase MCP on 2026-12-15.
-- Adds public.opportunity_contacts (Folha 2) and public.opportunity_interactions (Folha 3)
-- with automatic timeline triggers, append-only interactions RLS, and Zero-Trust policies.

-- 1. Tabela de Contatos Adicionais da Empresa (Folha 2)
create table if not exists public.opportunity_contacts (
  id bigint generated always as identity primary key,
  opportunity_id bigint not null references public.opportunities(id) on delete cascade,
  name text not null,
  role text,
  phone text,
  email text,
  created_by_user_id bigint references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint opportunity_contacts_name_not_blank
    check (char_length(btrim(name)) > 0 and char_length(name) <= 160),
  constraint opportunity_contacts_role_max_len
    check (role is null or char_length(role) <= 120),
  constraint opportunity_contacts_phone_max_len
    check (phone is null or char_length(phone) <= 40),
  constraint opportunity_contacts_email_fmt
    check (
      email is null
      or (
        char_length(email) <= 254
        and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
      )
    )
);

create index if not exists opportunity_contacts_opp_created_idx
  on public.opportunity_contacts (opportunity_id, created_at desc, id desc);

create index if not exists opportunity_contacts_created_by_idx
  on public.opportunity_contacts (created_by_user_id)
  where created_by_user_id is not null;

drop trigger if exists set_opportunity_contacts_updated_at on public.opportunity_contacts;
create trigger set_opportunity_contacts_updated_at
  before update on public.opportunity_contacts
  for each row
  execute function private.set_updated_at();

alter table public.opportunity_contacts enable row level security;

revoke all on table public.opportunity_contacts from public, anon, authenticated;
revoke all on sequence public.opportunity_contacts_id_seq from public, anon, authenticated;

grant select, insert, update, delete on table public.opportunity_contacts to authenticated;
grant usage, select on sequence public.opportunity_contacts_id_seq to authenticated;

drop policy if exists "opportunity_contacts_select_registered" on public.opportunity_contacts;
create policy "opportunity_contacts_select_registered"
  on public.opportunity_contacts
  for select
  to authenticated
  using ((select private.is_registered_user()));

drop policy if exists "opportunity_contacts_insert_registered" on public.opportunity_contacts;
create policy "opportunity_contacts_insert_registered"
  on public.opportunity_contacts
  for insert
  to authenticated
  with check ((select private.is_registered_user()));

drop policy if exists "opportunity_contacts_update_registered" on public.opportunity_contacts;
create policy "opportunity_contacts_update_registered"
  on public.opportunity_contacts
  for update
  to authenticated
  using ((select private.is_registered_user()))
  with check ((select private.is_registered_user()));

drop policy if exists "opportunity_contacts_delete_registered" on public.opportunity_contacts;
create policy "opportunity_contacts_delete_registered"
  on public.opportunity_contacts
  for delete
  to authenticated
  using ((select private.is_registered_user()));

-- 2. Tabela da Timeline Vertical de Interações e Eventos (Folha 3)
create table if not exists public.opportunity_interactions (
  id bigint generated always as identity primary key,
  opportunity_id bigint not null references public.opportunities(id) on delete cascade,
  actor_user_id bigint references public.users(id) on delete set null,
  source text not null,
  event_type text not null,
  description text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),

  constraint opportunity_interactions_source_chk
    check (source in ('manual', 'system')),
  constraint opportunity_interactions_event_type_chk
    check (
      (source = 'manual' and event_type in ('call', 'whatsapp', 'email', 'meeting', 'note'))
      or
      (source = 'system' and event_type in ('imported', 'owner_changed', 'notes_updated', 'contact_added'))
    ),
  constraint opportunity_interactions_description_chk
    check (
      char_length(description) <= 4000
      and (source = 'system' or char_length(btrim(description)) > 0)
    )
);

create index if not exists opportunity_interactions_opp_created_idx
  on public.opportunity_interactions (opportunity_id, created_at desc, id desc);

create index if not exists opportunity_interactions_actor_idx
  on public.opportunity_interactions (actor_user_id)
  where actor_user_id is not null;

alter table public.opportunity_interactions enable row level security;

revoke all on table public.opportunity_interactions from public, anon, authenticated;
revoke all on sequence public.opportunity_interactions_id_seq from public, anon, authenticated;

grant select, insert on table public.opportunity_interactions to authenticated;
grant usage, select on sequence public.opportunity_interactions_id_seq to authenticated;

drop policy if exists "opportunity_interactions_select_registered" on public.opportunity_interactions;
create policy "opportunity_interactions_select_registered"
  on public.opportunity_interactions
  for select
  to authenticated
  using ((select private.is_registered_user()));

drop policy if exists "opportunity_interactions_insert_manual_registered" on public.opportunity_interactions;
create policy "opportunity_interactions_insert_manual_registered"
  on public.opportunity_interactions
  for insert
  to authenticated
  with check (
    (select private.is_registered_user())
    and source = 'manual'
    and event_type in ('call', 'whatsapp', 'email', 'meeting', 'note')
  );

-- 3. Triggers para Eventos Automáticos na Timeline
create or replace function private.resolve_current_rev_user_id()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select u.id
  from public.users u
  where lower(u.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;
$$;

create or replace function private.log_opportunity_timeline_events()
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

    insert into public.opportunity_interactions (
      opportunity_id, actor_user_id, source, event_type, description, metadata
    ) values (
      new.id,
      v_actor_id,
      'system',
      'imported',
      'Oportunidade importada da planilha de origem.',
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
      insert into public.opportunity_interactions (
        opportunity_id, actor_user_id, source, event_type, description, metadata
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
      insert into public.opportunity_interactions (
        opportunity_id, actor_user_id, source, event_type, description, metadata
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

drop trigger if exists trg_opportunities_timeline on public.opportunities;
create trigger trg_opportunities_timeline
  after insert or update on public.opportunities
  for each row
  execute function private.log_opportunity_timeline_events();

create or replace function private.log_opportunity_contact_added()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id bigint;
begin
  v_actor_id := coalesce(new.created_by_user_id, private.resolve_current_rev_user_id());

  insert into public.opportunity_interactions (
    opportunity_id, actor_user_id, source, event_type, description, metadata
  ) values (
    new.opportunity_id,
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

drop trigger if exists trg_opportunity_contacts_timeline on public.opportunity_contacts;
create trigger trg_opportunity_contacts_timeline
  after insert on public.opportunity_contacts
  for each row
  execute function private.log_opportunity_contact_added();

-- 4. Backfill Idempotente para Oportunidades Já Existentes
insert into public.opportunity_interactions (
  opportunity_id, actor_user_id, source, event_type, description, metadata, created_at
)
select
  o.id,
  o.created_by_user_id,
  'system',
  'imported',
  'Oportunidade importada da planilha de origem.',
  jsonb_build_object(
    'empresa_id', o.empresa_id,
    'owner_user_id', o.owner_user_id
  ),
  o.created_at
from public.opportunities o
where not exists (
  select 1
  from public.opportunity_interactions i
  where i.opportunity_id = o.id
    and i.source = 'system'
    and i.event_type = 'imported'
);

notify pgrst, 'reload schema';
