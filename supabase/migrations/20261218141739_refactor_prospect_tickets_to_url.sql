-- 1. Add ticket_url and relax ticket_number for URL-based tickets
alter table public.prospect_tickets
  add column if not exists ticket_url text;

alter table public.prospect_tickets
  alter column ticket_number drop not null;

alter table public.prospect_tickets
  drop constraint if exists prospect_tickets_number_digits_chk;

alter table public.prospect_tickets
  drop constraint if exists prospect_tickets_prospect_number_uniq;

alter table public.prospect_tickets
  add constraint prospect_tickets_url_https_chk check (
    ticket_url is null or (
      char_length(ticket_url) between 10 and 500
      and ticket_url ~ '^https://[^\s]+$'
    )
  );

alter table public.prospect_tickets
  add constraint prospect_tickets_number_len_chk check (
    ticket_number is null or char_length(btrim(ticket_number)) between 1 and 64
  );

alter table public.prospect_tickets
  add constraint prospect_tickets_url_or_number_chk check (
    ticket_url is not null or ticket_number is not null
  );

create unique index if not exists prospect_tickets_prospect_url_uniq
  on public.prospect_tickets (prospect_id, ticket_url)
  where ticket_url is not null;

-- 2. Update timeline trigger to reference link/label cleanly
create or replace function private.log_prospect_ticket_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id bigint;
  v_label text;
  v_desc text;
begin
  if tg_op = 'INSERT' then
    v_actor_id := coalesce(new.created_by_user_id, private.resolve_current_rev_user_id());
    v_label := coalesce(
      nullif(btrim(new.ticket_url), ''),
      case when new.ticket_number is not null then '#' || btrim(new.ticket_number) else 'Ticket' end
    );
    v_desc := case
      when new.note is not null and btrim(new.note) <> '' then
        format('Ticket adicionado ao monitoramento (%s): %s', v_label, btrim(new.note))
      else
        format('Ticket adicionado ao monitoramento: %s', v_label)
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
        'ticket_url', new.ticket_url,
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
      v_label := coalesce(
        case when new.ticket_number is not null then '#' || btrim(new.ticket_number) else null end,
        nullif(btrim(new.ticket_url), ''),
        'Ticket'
      );

      if new.status = 'closed' then
        insert into public.prospect_interactions (
          prospect_id, actor_user_id, source, event_type, description, metadata
        ) values (
          new.prospect_id,
          v_actor_id,
          'system',
          'ticket_closed',
          format('Monitoramento do ticket %s encerrado.', v_label),
          jsonb_build_object(
            'ticket_id', new.id,
            'ticket_number', new.ticket_number,
            'ticket_url', new.ticket_url,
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
          format('Monitoramento do ticket %s reaberto.', v_label),
          jsonb_build_object(
            'ticket_id', new.id,
            'ticket_number', new.ticket_number,
            'ticket_url', new.ticket_url,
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
      v_label := coalesce(
        case when old.ticket_number is not null then '#' || btrim(old.ticket_number) else null end,
        nullif(btrim(old.ticket_url), ''),
        'Ticket'
      );
      insert into public.prospect_interactions (
        prospect_id, actor_user_id, source, event_type, description, metadata
      ) values (
        old.prospect_id,
        v_actor_id,
        'system',
        'ticket_removed',
        format('Ticket %s removido do monitoramento.', v_label),
        jsonb_build_object(
          'ticket_id', old.id,
          'ticket_number', old.ticket_number,
          'ticket_url', old.ticket_url
        )
      );
    end if;
    return old;
  end if;

  return null;
end;
$$;

notify pgrst, 'reload schema';
