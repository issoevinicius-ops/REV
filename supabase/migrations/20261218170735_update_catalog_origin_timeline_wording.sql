-- 1. Update trigger function wording for catalog origin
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
      case new.origin
        when 'queue' then 'Prospecção puxada da lista de prospecção.'
        else 'Card adicionado pela base de empresas.'
      end,
      jsonb_build_object(
        'empresa_id', new.empresa_id,
        'owner_user_id', new.owner_user_id,
        'origin', new.origin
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

-- 2. Update existing catalog timeline entries
update public.prospect_interactions i
set description = 'Card adicionado pela base de empresas.'
from public.prospects p
where i.prospect_id = p.id
  and i.source = 'system'
  and i.event_type = 'imported'
  and p.origin = 'catalog';

notify pgrst, 'reload schema';
