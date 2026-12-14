-- Migration: 20261214194330_create_opportunities_table
-- Applied on Supabase project REV (sa-east-1) via Supabase MCP on 2026-12-14.
-- Creates public.opportunities with strict uniqueness on empresa_id_digits (1x import per ID),
-- no funnel/stage column, and Zero-Trust RLS reusing private.is_registered_user().

create table if not exists public.opportunities (
  id bigint generated always as identity primary key,

  -- Chaves de origem e unicidade (trava única estritamente por empresa_id)
  empresa_id text not null,
  empresa_id_digits text not null,
  empresa_cnpj text,
  empresa_cnpj_digits text,

  -- Snapshot das demais 10 colunas da planilha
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

  -- Campos operacionais do Rev (sem estágios/funil)
  notes text not null default '',
  owner_user_id bigint references public.users(id) on delete set null,
  created_by_user_id bigint references public.users(id) on delete set null,
  source_row_number integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint opportunities_empresa_id_not_blank check (char_length(btrim(empresa_id)) > 0),
  constraint opportunities_empresa_id_digits_fmt check (empresa_id_digits ~ '^[0-9]+$'),
  constraint opportunities_empresa_id_digits_key unique (empresa_id_digits),
  constraint opportunities_empresa_cnpj_digits_fmt check (
    empresa_cnpj_digits is null or empresa_cnpj_digits ~ '^[0-9]{14}$'
  ),
  constraint opportunities_empresa_nome_not_blank check (char_length(btrim(empresa_nome)) > 0),
  constraint opportunities_notes_max_len check (char_length(notes) <= 4000)
);

create index if not exists opportunities_empresa_cnpj_digits_idx
  on public.opportunities (empresa_cnpj_digits)
  where empresa_cnpj_digits is not null;

create index if not exists opportunities_owner_user_id_idx
  on public.opportunities (owner_user_id)
  where owner_user_id is not null;

create index if not exists opportunities_created_by_user_id_idx
  on public.opportunities (created_by_user_id)
  where created_by_user_id is not null;

create index if not exists opportunities_created_at_desc_idx
  on public.opportunities (created_at desc, id desc);

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists set_opportunities_updated_at on public.opportunities;
create trigger set_opportunities_updated_at
  before update on public.opportunities
  for each row
  execute function private.set_updated_at();

alter table public.opportunities enable row level security;

revoke all on table public.opportunities from public, anon, authenticated;
revoke all on sequence public.opportunities_id_seq from public, anon, authenticated;

grant select, insert, update on table public.opportunities to authenticated;
grant usage, select on sequence public.opportunities_id_seq to authenticated;

drop policy if exists "opportunities_select_registered" on public.opportunities;
create policy "opportunities_select_registered"
  on public.opportunities
  for select
  to authenticated
  using ((select private.is_registered_user()));

drop policy if exists "opportunities_insert_registered" on public.opportunities;
create policy "opportunities_insert_registered"
  on public.opportunities
  for insert
  to authenticated
  with check ((select private.is_registered_user()));

drop policy if exists "opportunities_update_registered" on public.opportunities;
create policy "opportunities_update_registered"
  on public.opportunities
  for update
  to authenticated
  using ((select private.is_registered_user()))
  with check ((select private.is_registered_user()));

notify pgrst, 'reload schema';
