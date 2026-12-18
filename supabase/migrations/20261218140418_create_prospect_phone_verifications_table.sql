-- 1. Create public.prospect_phone_verifications
create table if not exists public.prospect_phone_verifications (
  id bigint generated always as identity primary key,
  prospect_id bigint not null references public.prospects(id) on delete cascade,
  phone_digits text not null,
  status text not null,
  contact_id bigint references public.prospect_contacts(id) on delete set null,
  verified_by_user_id bigint references public.users(id) on delete set null,
  verified_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint prospect_phone_verifications_digits_chk check (phone_digits ~ '^[0-9]{8,15}$'),
  constraint prospect_phone_verifications_status_chk check (status in ('valid', 'invalid')),
  constraint prospect_phone_verifications_prospect_phone_key unique (prospect_id, phone_digits)
);

-- 2. Indexes
create index if not exists prospect_phone_verifications_prospect_status_idx
  on public.prospect_phone_verifications (prospect_id, status, verified_at desc);

create index if not exists prospect_phone_verifications_contact_idx
  on public.prospect_phone_verifications (contact_id)
  where contact_id is not null;

-- 3. Expand prospect_interactions_event_type_chk
alter table public.prospect_interactions
  drop constraint if exists prospect_interactions_event_type_chk;

alter table public.prospect_interactions
  add constraint prospect_interactions_event_type_chk check (
    event_type in (
      'imported',
      'owner_changed',
      'notes_updated',
      'contact_added',
      'ticket_added',
      'ticket_closed',
      'ticket_reopened',
      'ticket_removed',
      'phone_verified',
      'phone_invalidated',
      'phone_verification_cleared',
      'call',
      'whatsapp',
      'email',
      'meeting',
      'note'
    )
  );

-- 4. Updated_at trigger
create trigger set_prospect_phone_verifications_updated_at
  before update on public.prospect_phone_verifications
  for each row
  execute function private.set_updated_at();

-- 5. Timeline audit trigger
create or replace function private.log_prospect_phone_verification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id bigint;
  v_event_type text;
  v_desc text;
begin
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and old.status is distinct from new.status) then
    v_actor_id := coalesce(new.verified_by_user_id, private.resolve_current_rev_user_id());
    if new.status = 'valid' then
      v_event_type := 'phone_verified';
      v_desc := format('Telefone marcado como válido: %s', new.phone_digits);
    else
      v_event_type := 'phone_invalidated';
      v_desc := format('Telefone marcado como inválido: %s', new.phone_digits);
    end if;

    insert into public.prospect_interactions (
      prospect_id, actor_user_id, source, event_type, description, metadata
    ) values (
      new.prospect_id,
      v_actor_id,
      'system',
      v_event_type,
      v_desc,
      jsonb_build_object(
        'verification_id', new.id,
        'phone_digits', new.phone_digits,
        'status', new.status,
        'previous_status', case when tg_op = 'UPDATE' then old.status else null end,
        'contact_id', new.contact_id
      )
    );
    return new;
  end if;

  if tg_op = 'DELETE' then
    if exists (select 1 from public.prospects where id = old.prospect_id) then
      v_actor_id := private.resolve_current_rev_user_id();
      insert into public.prospect_interactions (
        prospect_id, actor_user_id, source, event_type, description, metadata
      ) values (
        old.prospect_id,
        v_actor_id,
        'system',
        'phone_verification_cleared',
        format('Verificação removida do telefone: %s', old.phone_digits),
        jsonb_build_object(
          'verification_id', old.id,
          'phone_digits', old.phone_digits,
          'previous_status', old.status,
          'contact_id', old.contact_id
        )
      );
    end if;
    return old;
  end if;

  return coalesce(new, old);
end;
$$;

create trigger trg_prospect_phone_verifications_timeline
  after insert or update or delete on public.prospect_phone_verifications
  for each row
  execute function private.log_prospect_phone_verification();

-- 6. Zero-Trust RLS
revoke all on table public.prospect_phone_verifications from public, anon, authenticated;
revoke all on sequence public.prospect_phone_verifications_id_seq from public, anon, authenticated;

grant select, insert, update, delete on table public.prospect_phone_verifications to authenticated;
grant usage, select on sequence public.prospect_phone_verifications_id_seq to authenticated;

alter table public.prospect_phone_verifications enable row level security;

create policy "prospect_phone_verifications_select_module_access"
  on public.prospect_phone_verifications
  for select
  to authenticated
  using ((select private.has_module_access('prospects')));

create policy "prospect_phone_verifications_insert_module_access"
  on public.prospect_phone_verifications
  for insert
  to authenticated
  with check ((select private.has_module_access('prospects')));

create policy "prospect_phone_verifications_update_module_access"
  on public.prospect_phone_verifications
  for update
  to authenticated
  using ((select private.has_module_access('prospects')))
  with check ((select private.has_module_access('prospects')));

create policy "prospect_phone_verifications_delete_module_access"
  on public.prospect_phone_verifications
  for delete
  to authenticated
  using ((select private.has_module_access('prospects')));

notify pgrst, 'reload schema';
