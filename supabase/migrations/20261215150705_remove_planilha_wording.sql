-- Migration: 20261215150705_remove_planilha_wording
-- Applied on Supabase project REV (sa-east-1) via Supabase MCP on 2026-12-15.
-- Updates private.log_opportunity_timeline_events() and existing imported events
-- to remove user-visible references to "planilha".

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
      'Oportunidade importada da base de origem.',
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

update public.opportunity_interactions
set description = 'Oportunidade importada da base de origem.'
where source = 'system'
  and event_type = 'imported'
  and description ilike '%planilha%';
