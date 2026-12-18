-- 1. Staging table for zero-downtime atomic catalog replacement
create table if not exists public.company_catalog_staging (
  import_session_id uuid not null,
  empresa_id text not null,
  empresa_id_digits text not null,
  empresa_cnpj text,
  empresa_cnpj_digits text,
  empresa_nome text not null,
  empresa_cidade text,
  empresa_email text,
  email_usuario_admin text,
  empresa_fone text,
  empresa_celular text,
  empresa_celular_inscricao text,
  empresa_plano text,
  lojas_utilizadas text,
  plataformas_logisticas_utilizadas text,
  source_row_number integer,
  imported_by_user_id bigint references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (import_session_id, empresa_id_digits),
  constraint company_catalog_staging_empresa_id_not_blank check (char_length(btrim(empresa_id)) > 0),
  constraint company_catalog_staging_empresa_id_digits_fmt check (empresa_id_digits ~ '^[0-9]{1,20}$'),
  constraint company_catalog_staging_empresa_cnpj_digits_fmt check (
    empresa_cnpj_digits is null or empresa_cnpj_digits ~ '^[0-9]{14}$'
  ),
  constraint company_catalog_staging_empresa_nome_not_blank check (char_length(btrim(empresa_nome)) > 0)
);

-- Zero-Trust RLS (deny-all for anon/authenticated, service_role only)
alter table public.company_catalog_staging enable row level security;
revoke all on table public.company_catalog_staging from public, anon, authenticated;

-- 2. Atomic swap RPC: replaces public.company_catalog only after 100% of batches succeed
create or replace function public.finalize_company_catalog_import(
  p_session_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
set statement_timeout = '45s'
set lock_timeout = '5s'
as $$
declare
  v_inserted integer := 0;
begin
  if p_session_id is null then
    raise exception 'Sessão de importação inválida.';
  end if;

  if not exists (
    select 1
    from public.company_catalog_staging
    where import_session_id = p_session_id
  ) then
    raise exception 'Nenhuma empresa válida encontrada na sessão de importação.';
  end if;

  truncate table public.company_catalog restart identity;

  insert into public.company_catalog (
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
    imported_by_user_id
  )
  select
    s.empresa_id,
    s.empresa_id_digits,
    s.empresa_cnpj,
    s.empresa_cnpj_digits,
    s.empresa_nome,
    s.empresa_cidade,
    s.empresa_email,
    s.email_usuario_admin,
    s.empresa_fone,
    s.empresa_celular,
    s.empresa_celular_inscricao,
    s.empresa_plano,
    s.lojas_utilizadas,
    s.plataformas_logisticas_utilizadas,
    s.source_row_number,
    s.imported_by_user_id
  from public.company_catalog_staging s
  where s.import_session_id = p_session_id
  order by s.source_row_number asc nulls last, s.empresa_id_digits asc
  on conflict (empresa_id_digits) do nothing;

  get diagnostics v_inserted = row_count;

  if v_inserted <= 0 then
    raise exception 'Falha ao substituir a base de empresas.';
  end if;

  delete from public.company_catalog_staging
  where import_session_id = p_session_id
     or created_at < now() - interval '6 hours';

  return v_inserted;
end;
$$;

revoke all on function public.finalize_company_catalog_import(uuid) from public, anon, authenticated;
grant execute on function public.finalize_company_catalog_import(uuid) to service_role;

-- 3. Cleanup RPC for cancelled/aborted imports
create or replace function public.cancel_company_catalog_import(
  p_session_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer := 0;
begin
  if p_session_id is null then
    return 0;
  end if;

  delete from public.company_catalog_staging
  where import_session_id = p_session_id
     or created_at < now() - interval '6 hours';

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.cancel_company_catalog_import(uuid) from public, anon, authenticated;
grant execute on function public.cancel_company_catalog_import(uuid) to service_role;

notify pgrst, 'reload schema';
