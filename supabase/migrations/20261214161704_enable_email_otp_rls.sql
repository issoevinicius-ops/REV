-- Migration: 20261214161704_enable_email_otp_rls
-- Applied on Supabase project REV (sa-east-1) via Supabase MCP on 2026-12-14.
-- Updates RLS helper functions to accept verified 'email' (OTP) and 'google' providers
-- while keeping strict allowlist enforcement against public.users.

create or replace function private.verified_auth_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(btrim(au.email))
  from auth.users au
  where au.id = auth.uid()
    and auth.uid() is not null
    and coalesce(auth.jwt() -> 'app_metadata' ->> 'provider', '') in ('email', 'google')
    and au.is_anonymous is false
    and au.email is not null
    and au.email_confirmed_at is not null
    and au.deleted_at is null
    and (au.banned_until is null or au.banned_until <= now())
  limit 1;
$$;

create or replace function private.is_registered_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.users pu
    where lower(btrim(pu.email)) = private.verified_auth_email()
  );
$$;

revoke all on function private.verified_auth_email() from public, anon;
grant execute on function private.verified_auth_email() to authenticated;

drop policy if exists "users_delete_registered_google" on public.users;

create policy "users_delete_registered_auth"
  on public.users
  for delete
  to authenticated
  using (
    (select private.is_registered_user())
    and lower(btrim(email)) <> (select private.verified_auth_email())
    and (select private.users_count()) > 1
  );

drop function if exists private.verified_google_email();

notify pgrst, 'reload schema';
