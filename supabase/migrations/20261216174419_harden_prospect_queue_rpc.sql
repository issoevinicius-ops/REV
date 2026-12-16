-- Migration: 20261216174419_harden_prospect_queue_rpc
-- Applied on Supabase project REV (sa-east-1) via Supabase MCP on 2026-12-16.
-- Adds transactional, idempotent import_prospect_queue_batch RPC and optimizes
-- claim_next_prospect to skip rows already present in public.prospects in SQL.

create or replace function public.import_prospect_queue_batch(
  p_rows jsonb,
  p_imported_by_user_id bigint,
  p_replace_pending boolean default false
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inserted integer := 0;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    return 0;
  end if;

  if p_replace_pending then
    delete from public.prospect_queue
    where status = 'pending';
  end if;

  insert into public.prospect_queue (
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
    status,
    imported_by_user_id
  )
  select
    r.empresa_id,
    r.empresa_id_digits,
    r.empresa_cnpj,
    r.empresa_cnpj_digits,
    r.empresa_nome,
    r.empresa_cidade,
    r.empresa_email,
    r.email_usuario_admin,
    r.empresa_fone,
    r.empresa_celular,
    r.empresa_celular_inscricao,
    r.empresa_plano,
    r.lojas_utilizadas,
    r.plataformas_logisticas_utilizadas,
    r.source_row_number,
    'pending',
    p_imported_by_user_id
  from jsonb_to_recordset(p_rows) as r(
    empresa_id text,
    empresa_id_digits text,
    empresa_cnpj text,
    empresa_cnpj_digits text,
    empresa_nome text,
    empresa_cidade text,
    empresa_email text,
    email_usuario_admin text,
    empresa_fone text,
    empresa_celular text,
    empresa_celular_inscricao text,
    empresa_plano text,
    lojas_utilizadas text,
    plataformas_logisticas_utilizadas text,
    source_row_number integer
  )
  on conflict (empresa_id_digits) where status = 'pending' do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke all on function public.import_prospect_queue_batch(jsonb, bigint, boolean) from public, anon, authenticated;
grant execute on function public.import_prospect_queue_batch(jsonb, bigint, boolean) to service_role;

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
      created_by_user_id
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
      p_user_id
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

notify pgrst, 'reload schema';
