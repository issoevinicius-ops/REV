export const VALID_MODULES = ['opportunities', 'settings'];
const VALID_MODULE_SET = new Set(VALID_MODULES);

export function normalizeAllowedModules(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  for (const item of raw) {
    if (typeof item === 'string') {
      const mod = item.trim();
      if (VALID_MODULE_SET.has(mod)) seen.add(mod);
    }
  }
  return [...seen];
}

export function hasModuleAccess(user, moduleName) {
  return Array.isArray(user?.allowed_modules) && user.allowed_modules.includes(moduleName);
}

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

// Fast-fail pre-check ONLY to discard malformed or expired tokens before hitting Supabase.
// Never used for trust/authorization — GoTrue validates signature & active session.
function isJwtStructurallyValidAndUnexpired(token) {
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((p) => !/^[A-Za-z0-9_-]+$/.test(p))) {
    return false;
  }

  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const payload = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
    if (typeof payload?.exp === 'number' && payload.exp <= Math.floor(Date.now() / 1000)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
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

  if (!accessToken || !isJwtStructurallyValidAndUnexpired(accessToken)) {
    return {
      ok: false,
      status: 401,
      outcome: 'unauthenticated',
      error: 'Autenticação necessária.',
    };
  }

  const headers = buildUserHeaders(supabaseKey, accessToken);

  // Run GoTrue session validation and RLS-protected allowlist query in parallel
  const [authRes, usersRes] = await Promise.all([
    fetch(`${supabaseUrl}/auth/v1/user`, { method: 'GET', headers }),
    fetch(
      `${supabaseUrl}/rest/v1/users?select=id,first_name,last_name,email,allowed_modules&order=id.asc`,
      {
        method: 'GET',
        headers,
      }
    ),
  ]);

  // Strict evaluation order: always validate GoTrue authUser BEFORE reading usersRes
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

  if (!usersRes.ok) {
    return {
      ok: false,
      status: 403,
      outcome: 'forbidden',
      error: 'Acesso não autorizado.',
    };
  }

  const rawRows = await usersRes.json().catch(() => []);
  const rows = Array.isArray(rawRows)
    ? rawRows.map((u) => ({
        ...u,
        allowed_modules: normalizeAllowedModules(u.allowed_modules),
      }))
    : [];

  const currentUser = rows.find((u) => (u.email || '').trim().toLowerCase() === email) || null;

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
