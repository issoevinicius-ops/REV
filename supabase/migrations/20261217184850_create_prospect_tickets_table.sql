-- 1. Create public.prospect_tickets
create table if not exists public.prospect_tickets (
  id bigint generated always as identity primary key,
  prospect_id bigint not null references public.prospects(id) on delete cascade,
  ticket_number text not null,
  status text not null default 'monitoring',
  note text,
  created_by_user_id bigint references public.users(id) on delete set null,
  closed_by_user_id bigint references public.users(id) on delete set null,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint prospect_tickets_number_digits_chk check (ticket_number ~ '^[0-9]{1,30}$'),
  constraint prospect_tickets_prospect_number_uniq unique (prospect_id, ticket_number),
  constraint prospect_tickets_status_chk check (status in ('monitoring', 'closed')),
  constraint prospect_tickets_closed_consistency_chk check (
    (status = 'monitoring' and closed_at is null)
    or (status = 'closed' and closed_at is not null)
  ),
  constraint prospect_tickets_note_max_len check (note is null or char_length(note) <= 280)
);

-- 2. Indexes
create index if not exists prospect_tickets_prospect_status_created_idx
  on public.prospect_tickets (prospect_id, status, created_at desc, id desc);

create index if not exists prospect_tickets_number_idx
  on public.prospect_tickets (ticket_number);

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
      'call',
      'whatsapp',
      'email',
      'meeting',
      'note'
    )
  );

-- 4. Updated_at trigger
create trigger set_prospect_tickets_updated_at
  before update on public.prospect_tickets
  for each row
  execute function private.set_updated_at();

-- 5. Timeline audit trigger
create or replace function private.log_prospect_ticket_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id bigint;
  v_desc text;
begin
  if tg_op = 'INSERT' then
    v_actor_id := coalesce(new.created_by_user_id, private.resolve_current_rev_user_id());
    v_desc := case
      when new.note is not null and btrim(new.note) <> '' then
        format('Ticket #%s adicionado ao monitoramento: %s', new.ticket_number, btrim(new.note))
      else
        format('Ticket #%s adicionado ao monitoramento.', new.ticket_number)
    end;

    insert into public.prospect_interactions (
      prospect_id, actor_user_id, source, event_type, description, metadata
    ) values (
      new.prospect_id,
      v_actor_id,
      'system',
      'ticket_added',
      v_desc,
      jsonb_build_object(
        'ticket_id', new.id,
        'ticket_number', new.ticket_number,
        'status', new.status,
        'note', new.note
      )
    );
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.status is distinct from new.status then
      v_actor_id := coalesce(
        case when new.status = 'closed' then new.closed_by_user_id else null end,
        private.resolve_current_rev_user_id()
      );

      if new.status = 'closed' then
        insert into public.prospect_interactions (
          prospect_id, actor_user_id, source, event_type, description, metadata
        ) values (
          new.prospect_id,
          v_actor_id,
          'system',
          'ticket_closed',
          format('Monitoramento do ticket #%s encerrado.', new.ticket_number),
          jsonb_build_object(
            'ticket_id', new.id,
            'ticket_number', new.ticket_number,
            'status', new.status
          )
        );
      elsif new.status = 'monitoring' then
        insert into public.prospect_interactions (
          prospect_id, actor_user_id, source, event_type, description, metadata
        ) values (
          new.prospect_id,
          v_actor_id,
          'system',
          'ticket_reopened',
          format('Monitoramento do ticket #%s reaberto.', new.ticket_number),
          jsonb_build_object(
            'ticket_id', new.id,
            'ticket_number', new.ticket_number,
            'status', new.status
          )
        );
      end if;
    end if;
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
        'ticket_removed',
        format('Ticket #%s removido do monitoramento.', old.ticket_number),
        jsonb_build_object(
          'ticket_id', old.id,
          'ticket_number', old.ticket_number
        )
      );
    end if;
    return old;
  end if;

  return null;
end;
$$;

create trigger trg_prospect_tickets_timeline
  after insert or update or delete on public.prospect_tickets
  for each row
  execute function private.log_prospect_ticket_events();

-- 6. Zero-Trust RLS
revoke all on table public.prospect_tickets from public, anon;
grant select, insert, update, delete on table public.prospect_tickets to authenticated;

alter table public.prospect_tickets enable row level security;

create policy "prospect_tickets_select_module_access"
  on public.prospect_tickets
  for select
  to authenticated
  using ((select private.has_module_access('prospects')));

create policy "prospect_tickets_insert_module_access"
  on public.prospect_tickets
  for insert
  to authenticated
  with check ((select private.has_module_access('prospects')));

create policy "prospect_tickets_update_module_access"
  on public.prospect_tickets
  for update
  to authenticated
  using ((select private.has_module_access('prospects')))
  with check ((select private.has_module_access('prospects')));

create policy "prospect_tickets_delete_module_access"
  on public.prospect_tickets
  for delete
  to authenticated
  using ((select private.has_module_access('prospects')));
