-- Migration: 20261216173744_create_prospect_queue_and_claim_rpc
-- Applied on Supabase project REV (sa-east-1) via Supabase MCP on 2026-12-16.
-- Creates public.prospect_queue with Zero-Trust RLS, partial FIFO indexes,
-- and atomic claim RPC public.claim_next_prospect(bigint) using SKIP LOCKED.

create table if not exists public.prospect_queue (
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
  status text not null default 'pending',
  pulled_by_user_id bigint references public.users(id) on delete set null,
  pulled_at timestamptz,
  prospect_id bigint references public.prospects(id) on delete set null,
  imported_by_user_id bigint references public.users(id) on delete set null,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint prospect_queue_empresa_id_not_blank check (char_length(btrim(empresa_id)) > 0),
  constraint prospect_queue_empresa_id_digits_fmt check (empresa_id_digits ~ '^[0-9]{1,20}$'),
  constraint prospect_queue_empresa_cnpj_digits_fmt check (
    empresa_cnpj_digits is null or empresa_cnpj_digits ~ '^[0-9]{14}$'
  ),
  constraint prospect_queue_empresa_nome_not_blank check (char_length(btrim(empresa_nome)) > 0),
  constraint prospect_queue_status_chk check (status in ('pending', 'pulled', 'skipped'))
);

create unique index if not exists prospect_queue_pending_empresa_id_digits_uidx
  on public.prospect_queue (empresa_id_digits)
  where status = 'pending';

create index if not exists prospect_queue_pending_fifo_idx
  on public.prospect_queue (source_row_number asc nulls last, id asc)
  where status = 'pending';

create index if not exists prospect_queue_pulled_by_user_id_idx
  on public.prospect_queue (pulled_by_user_id)
  where pulled_by_user_id is not null;

create index if not exists prospect_queue_prospect_id_idx
  on public.prospect_queue (prospect_id)
  where prospect_id is not null;

create index if not exists prospect_queue_imported_by_user_id_idx
  on public.prospect_queue (imported_by_user_id)
  where imported_by_user_id is not null;

create index if not exists prospect_queue_status_pulled_at_idx
  on public.prospect_queue (status, pulled_at desc);

drop trigger if exists set_prospect_queue_updated_at on public.prospect_queue;
create trigger set_prospect_queue_updated_at
  before update on public.prospect_queue
  for each row
  execute function private.set_updated_at();

alter table public.prospect_queue enable row level security;

revoke all on table public.prospect_queue from public, anon, authenticated;
revoke all on sequence public.prospect_queue_id_seq from public, anon, authenticated;

drop policy if exists "prospect_queue_deny_all" on public.prospect_queue;
create policy "prospect_queue_deny_all"
  on public.prospect_queue
  for all
  to authenticated, anon
  using (false)
  with check (false);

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
