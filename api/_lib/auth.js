export function getSupabaseConfig() {
  const url =
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL;

  const key =
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY;

  return { url: url ? url.replace(/\/+$/, '') : '', key: key || '' };
}

export function buildUserHeaders(apiKey, accessToken, extra = {}) {
  return {
    apikey: apiKey,
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/json',
    ...extra,
  };
}

export async function authenticateRequest(request) {
  const { url: supabaseUrl, key: supabaseKey } = getSupabaseConfig();
  if (!supabaseUrl || !supabaseKey) {
    return {
      ok: false,
      status: 500,
      outcome: 'misconfigured',
      error: 'Variáveis de integração do Supabase não configuradas.',
    };
  }

  const authHeader = request.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+([^\s]+)$/i);
  const accessToken = match ? match[1] : '';

  if (!accessToken) {
    return {
      ok: false,
      status: 401,
      outcome: 'unauthenticated',
      error: 'Autenticação necessária.',
    };
  }

  // 1. Validate JWT signature and active session directly with Supabase Auth (GoTrue)
  const authRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    method: 'GET',
    headers: buildUserHeaders(supabaseKey, accessToken),
  });

  if (!authRes.ok) {
    return {
      ok: false,
      status: 401,
      outcome: 'unauthenticated',
      error: 'Sessão inválida ou expirada.',
    };
  }

  const authUser = await authRes.json().catch(() => null);
  if (!authUser || authUser.is_anonymous === true) {
    return {
      ok: false,
      status: 403,
      outcome: 'forbidden',
      error: 'Acesso não autorizado.',
    };
  }

  // 2. Enforce verified 'email' (OTP) or 'google' provider using server-controlled app_metadata
  const provider = authUser.app_metadata?.provider;
  const hasVerifiedGoogleIdentity = Array.isArray(authUser.identities)
    ? authUser.identities.some(
        (identity) =>
          identity?.provider === 'google' &&
          identity?.identity_data?.email_verified === true
      )
    : false;

  const email = typeof authUser.email === 'string' ? authUser.email.trim().toLowerCase() : '';
  const isAllowedProvider =
    provider === 'email' || (provider === 'google' && hasVerifiedGoogleIdentity);

  if (!isAllowedProvider || !authUser.email_confirmed_at || !email) {
    return {
      ok: false,
      status: 403,
      outcome: 'forbidden',
      error: 'Acesso permitido apenas com e-mail verificado.',
    };
  }

  // 3. Verify allowlist membership in public.users under user's own JWT + RLS
  const usersRes = await fetch(
    `${supabaseUrl}/rest/v1/users?select=id,first_name,last_name,email&order=id.asc`,
    {
      method: 'GET',
      headers: buildUserHeaders(supabaseKey, accessToken),
    }
  );

  if (!usersRes.ok) {
    return {
      ok: false,
      status: 403,
      outcome: 'forbidden',
      error: 'Acesso não autorizado.',
    };
  }

  const rows = await usersRes.json().catch(() => []);
  const currentUser = Array.isArray(rows)
    ? rows.find((u) => (u.email || '').trim().toLowerCase() === email)
    : null;

  if (!currentUser) {
    return {
      ok: false,
      status: 403,
      outcome: 'forbidden',
      error: 'Este e-mail não está cadastrado no Rev.',
    };
  }

  return {
    ok: true,
    supabaseUrl,
    supabaseKey,
    accessToken,
    currentUser,
    users: rows,
  };
}
