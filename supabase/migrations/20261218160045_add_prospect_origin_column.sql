-- 1. Add origin column + check constraint on public.prospects
alter table public.prospects
  add column if not exists origin text not null default 'catalog';

alter table public.prospects
  drop constraint if exists prospects_origin_chk;

alter table public.prospects
  add constraint prospects_origin_chk
  check (origin in ('queue', 'catalog'));

-- 2. Backfill existing prospects pulled from public.prospect_queue
update public.prospects p
set origin = 'queue'
where exists (
  select 1
  from public.prospect_queue q
  where q.prospect_id = p.id
    and q.status = 'pulled'
);

-- 3. Update claim_next_prospect(p_user_id) to record origin = 'queue'
create or replace function public.claim_next_prospect(p_user_id bigint)
returns setof public.prospects
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_queue_row public.prospect_queue%rowtype;
  v_prospect_row public.prospects%rowtype;
begin
  if p_user_id is null then
    raise exception 'p_user_id is required' using errcode = '22004';
  end if;

  loop
    select q.*
    into v_queue_row
    from public.prospect_queue q
    where q.status = 'pending'
      and not exists (
        select 1
        from public.prospects p
        where p.empresa_id_digits = q.empresa_id_digits
      )
    order by q.source_row_number asc nulls last, q.id asc
    limit 1
    for update of q skip locked;

    if not found then
      return;
    end if;

    insert into public.prospects (
      empresa_id,
      empresa_id_digits,
      empresa_cnpj,
      empresa_cnpj_digits,
      empresa_nome,
      empresa_cidade,
      empresa_email,
      email_usuario_admin,
      empresa_fone,
      empresa_celular,
      empresa_celular_inscricao,
      empresa_plano,
      lojas_utilizadas,
      plataformas_logisticas_utilizadas,
      source_row_number,
      notes,
      owner_user_id,
      created_by_user_id,
      origin
    ) values (
      v_queue_row.empresa_id,
      v_queue_row.empresa_id_digits,
      v_queue_row.empresa_cnpj,
      v_queue_row.empresa_cnpj_digits,
      v_queue_row.empresa_nome,
      v_queue_row.empresa_cidade,
      v_queue_row.empresa_email,
      v_queue_row.email_usuario_admin,
      v_queue_row.empresa_fone,
      v_queue_row.empresa_celular,
      v_queue_row.empresa_celular_inscricao,
      v_queue_row.empresa_plano,
      v_queue_row.lojas_utilizadas,
      v_queue_row.plataformas_logisticas_utilizadas,
      v_queue_row.source_row_number,
      '',
      p_user_id,
      p_user_id,
      'queue'
    )
    on conflict (empresa_id_digits) do nothing
    returning * into v_prospect_row;

    if v_prospect_row.id is null then
      update public.prospect_queue
      set status = 'skipped'
      where id = v_queue_row.id;

      continue;
    end if;

    update public.prospect_queue
    set
      status = 'pulled',
      pulled_by_user_id = p_user_id,
      pulled_at = now(),
      prospect_id = v_prospect_row.id
    where id = v_queue_row.id;

    return next v_prospect_row;
    return;
  end loop;
end;
$$;

revoke all on function public.claim_next_prospect(bigint) from public, anon, authenticated;
grant execute on function public.claim_next_prospect(bigint) to service_role;

-- 4. Update private.log_prospect_timeline_events() to describe origin clearly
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
        else 'Prospecção adicionada pela base de empresas.'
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

notify pgrst, 'reload schema';
