-- Migration: 20261216131235_create_company_catalog_table
-- Applied on Supabase project REV (sa-east-1) via Supabase MCP on 2026-12-16.
-- Creates public.company_catalog (~188k corporate base) with RLS enabled.

create table if not exists public.company_catalog (
  id bigint generated always as identity primary key,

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
  updated_at timestamptz not null default now(),

  constraint company_catalog_empresa_id_not_blank check (char_length(btrim(empresa_id)) > 0),
  constraint company_catalog_empresa_id_digits_fmt check (empresa_id_digits ~ '^[0-9]{1,20}$'),
  constraint company_catalog_empresa_id_digits_key unique (empresa_id_digits),
  constraint company_catalog_empresa_cnpj_digits_fmt check (
    empresa_cnpj_digits is null or empresa_cnpj_digits ~ '^[0-9]{14}$'
  ),
  constraint company_catalog_empresa_nome_not_blank check (char_length(btrim(empresa_nome)) > 0)
);

create index if not exists company_catalog_empresa_cnpj_digits_idx
  on public.company_catalog (empresa_cnpj_digits)
  where empresa_cnpj_digits is not null;

create index if not exists company_catalog_updated_at_desc_idx
  on public.company_catalog (updated_at desc);

drop trigger if exists set_company_catalog_updated_at on public.company_catalog;
create trigger set_company_catalog_updated_at
  before update on public.company_catalog
  for each row
  execute function private.set_updated_at();

alter table public.company_catalog enable row level security;

revoke all on table public.company_catalog from public, anon, authenticated;
revoke all on sequence public.company_catalog_id_seq from public, anon, authenticated;

notify pgrst, 'reload schema';
