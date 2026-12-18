drop policy if exists "company_catalog_staging_deny_all" on public.company_catalog_staging;
create policy "company_catalog_staging_deny_all"
  on public.company_catalog_staging
  for all
  to authenticated
  using (false)
  with check (false);

notify pgrst, 'reload schema';
