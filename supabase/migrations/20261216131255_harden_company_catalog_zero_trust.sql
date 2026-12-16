-- Migration: 20261216131255_harden_company_catalog_zero_trust
-- Applied on Supabase project REV (sa-east-1) via Supabase MCP on 2026-12-16.
-- Enforces explicit deny-all RLS policy on public.company_catalog for anon/authenticated.
-- Access is mediated strictly by Vercel Functions after JWT + module permission verification.

drop function if exists public.lookup_company_catalog(text, text);
drop function if exists public.get_company_catalog_stats();
drop function if exists public.upsert_company_catalog_batch(jsonb, bigint);

drop policy if exists "company_catalog_deny_all" on public.company_catalog;
create policy "company_catalog_deny_all"
  on public.company_catalog
  for all
  to authenticated
  using (false)
  with check (false);

notify pgrst, 'reload schema';
