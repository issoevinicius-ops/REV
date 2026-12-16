-- Migration: 20261216213542_create_user_goto_connections_table
-- Applied on Supabase project REV (sa-east-1) via Supabase MCP on 2026-12-16.
-- Stores per-user GoTo Connect OAuth 2.0 encrypted refresh/access tokens and primary line metadata.
-- RLS Zero-Trust (deny-all): accessed strictly by Vercel Functions via SUPABASE_SECRET_KEY.

create table if not exists public.user_goto_connections (
  user_id bigint primary key references public.users(id) on delete cascade,
  encrypted_refresh_token text not null,
  encrypted_access_token text,
  access_token_expires_at timestamptz,
  goto_account_key text,
  goto_principal text,
  primary_line_id text,
  primary_line_number text,
  primary_line_name text,
  organization_id text,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_user_goto_connections_updated_at on public.user_goto_connections;
create trigger trg_user_goto_connections_updated_at
  before update on public.user_goto_connections
  for each row
  execute function private.set_updated_at();

revoke all on table public.user_goto_connections from anon, public;
revoke all on table public.user_goto_connections from authenticated;
grant all on table public.user_goto_connections to service_role;

alter table public.user_goto_connections enable row level security;

drop policy if exists "user_goto_connections_deny_all" on public.user_goto_connections;
create policy "user_goto_connections_deny_all"
  on public.user_goto_connections
  for all
  to authenticated
  using (false)
  with check (false);

notify pgrst, 'reload schema';
