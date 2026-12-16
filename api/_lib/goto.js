import crypto from 'node:crypto';
import { getSupabaseConfig } from './auth.js';
import { buildServiceHeaders, getSupabaseSecretKey } from './catalog.js';

const GOTO_AUTHORIZE_URL = 'https://authentication.logmeininc.com/oauth/authorize';
const GOTO_TOKEN_URL = 'https://authentication.logmeininc.com/oauth/token';
const GOTO_LINES_URL = 'https://api.goto.com/users/v1/lines';
const GOTO_CALLS_URL = 'https://api.goto.com/calls/v2/calls';
const GOTO_NOTIFICATION_CHANNELS_URL = 'https://api.goto.com/notification-channel/v1/channels';
const GOTO_WEBRTC_DEVICES_URL = 'https://webrtc.jive.com/web-calls/v1/devices';
const GOTO_WEBRTC_CALLS_URL = 'https://webrtc.jive.com/web-calls/v1/calls';

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

const userTokenCache = new Map(); // userId -> { accessToken, expiresAt }
const userLineCache = new Map(); // userId -> { lineId, number, name, organizationId }
const userRefreshPromises = new Map(); // userId -> Promise<string>
const userLinePromises = new Map(); // userId -> Promise<object>

function createGoToError(message, status, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  err.isSafeMessage = true;
  return err;
}

function getGoToOAuthConfig() {
  const clientId = (process.env.GOTO_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOTO_CLIENT_SECRET || '').trim();

  if (!clientId || !clientSecret) {
    throw createGoToError(
      'Credenciais OAuth do GoTo Connect não configuradas no servidor.',
      500,
      'goto_misconfigured'
    );
  }

  return { clientId, clientSecret };
}

function getSupabaseServiceContext() {
  const { url: supabaseUrl } = getSupabaseConfig();
  const secretKey = getSupabaseSecretKey();

  if (!supabaseUrl || !secretKey) {
    throw createGoToError(
      'Configuração de servidor do Supabase ausente para integração GoTo.',
      500,
      'supabase_misconfigured'
    );
  }

  return { supabaseUrl, secretKey };
}

function deriveKey(purpose) {
  const explicitKey = (process.env.GOTO_TOKEN_ENCRYPTION_KEY || '').trim();
  const { clientSecret } = getGoToOAuthConfig();
  const secretKey = getSupabaseSecretKey();
  const ikm = explicitKey || `${clientSecret}:${secretKey}`;
  if (!ikm || ikm === ':') {
    throw createGoToError(
      'Chave de criptografia do servidor não configurada.',
      500,
      'goto_crypto_misconfigured'
    );
  }
  return Buffer.from(
    crypto.hkdfSync('sha256', ikm, 'rev-goto-oauth-v1', purpose, 32)
  );
}

function encryptToken(plaintext) {
  if (!plaintext || typeof plaintext !== 'string') return null;
  const key = deriveKey('token-aes-256-gcm');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

function decryptToken(payload) {
  if (!payload || typeof payload !== 'string') return null;
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    return null;
  }
  try {
    const key = deriveKey('token-aes-256-gcm');
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const encrypted = Buffer.from(parts[3], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || encrypted.length === 0) {
      return null;
    }
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function resolveGoToRedirectUri(request) {
  const configured = (process.env.GOTO_OAUTH_REDIRECT_URI || '').trim();
  if (configured) {
    return configured;
  }

  const forwardedHost = (request.headers.get('x-forwarded-host') || '').split(',')[0].trim();
  const host = forwardedHost || (request.headers.get('host') || '').trim();

  if (host && /^[a-z0-9.-]+(?::\d{1,5})?$/i.test(host)) {
    const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
    const proto = isLocal ? 'http' : 'https';
    return `${proto}://${host}/api/goto/oauth/callback`;
  }

  const reqUrl = new URL(request.url);
  return `${reqUrl.origin}/api/goto/oauth/callback`;
}

export function createGoToOAuthState({ userId, redirectUri }) {
  const payload = {
    u: Number(userId),
    r: String(redirectUri),
    exp: Date.now() + OAUTH_STATE_TTL_MS,
    n: crypto.randomBytes(12).toString('base64url'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const hmacKey = deriveKey('oauth-state-hmac-sha256');
  const sigB64 = crypto.createHmac('sha256', hmacKey).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

export function verifyGoToOAuthState(state) {
  if (typeof state !== 'string' || !state.includes('.')) {
    throw createGoToError('Parâmetro state OAuth inválido.', 400, 'invalid_oauth_state');
  }

  const parts = state.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw createGoToError('Parâmetro state OAuth malformado.', 400, 'invalid_oauth_state');
  }

  const [payloadB64, sigB64] = parts;
  const hmacKey = deriveKey('oauth-state-hmac-sha256');
  const expectedSig = crypto.createHmac('sha256', hmacKey).update(payloadB64).digest();

  let providedSig;
  try {
    providedSig = Buffer.from(sigB64, 'base64url');
  } catch {
    throw createGoToError('Assinatura OAuth inválida.', 400, 'invalid_oauth_state');
  }

  if (
    providedSig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(providedSig, expectedSig)
  ) {
    throw createGoToError('Assinatura OAuth inválida.', 400, 'invalid_oauth_state');
  }

  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    throw createGoToError('Conteúdo OAuth inválido.', 400, 'invalid_oauth_state');
  }

  const userId = Number(parsed?.u);
  const redirectUri = typeof parsed?.r === 'string' ? parsed.r : '';
  const exp = Number(parsed?.exp);

  if (!Number.isInteger(userId) || userId <= 0 || !redirectUri || !Number.isFinite(exp)) {
    throw createGoToError('Dados de sessão OAuth incompletos.', 400, 'invalid_oauth_state');
  }

  if (Date.now() > exp) {
    throw createGoToError(
      'Solicitação de conexão GoTo expirada. Tente novamente.',
      400,
      'expired_oauth_state'
    );
  }

  return { userId, redirectUri };
}

export function buildGoToAuthUrl({ request, userId }) {
  const { clientId } = getGoToOAuthConfig();
  const redirectUri = resolveGoToRedirectUri(request);
  const state = createGoToOAuthState({ userId, redirectUri });

  const url = new URL(GOTO_AUTHORIZE_URL);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('state', state);

  return {
    authUrl: url.toString(),
    redirectUri,
  };
}

async function fetchGoTo(url, options, timeoutMessage) {
  try {
    return await fetch(url, options);
  } catch (err) {
    if (err?.name === 'TimeoutError') {
      throw createGoToError(
        timeoutMessage || 'Tempo limite excedido ao comunicar com o GoTo Connect.',
        504,
        'goto_timeout'
      );
    }
    throw err;
  }
}

export function clearUserGoToCache(userId) {
  if (userId !== undefined && userId !== null) {
    const key = Number(userId);
    userTokenCache.delete(key);
    userLineCache.delete(key);
    userRefreshPromises.delete(key);
    userLinePromises.delete(key);
    return;
  }
  userTokenCache.clear();
  userLineCache.clear();
  userRefreshPromises.clear();
  userLinePromises.clear();
}

export function normalizeDialString(rawPhone) {
  if (typeof rawPhone !== 'string') return null;
  const trimmed = rawPhone.trim();
  if (!trimmed || trimmed.length > 64) return null;

  const hasPlus = trimmed.startsWith('+');
  const withoutExtension = trimmed.replace(/\b(?:ramal|ext\.?|r\.?|x)\s*\d+.*$/i, '').trim();
  const digits = withoutExtension.replace(/\D/g, '');

  if (hasPlus) {
    if (digits.length < 8 || digits.length > 15 || /^0/.test(digits)) {
      return null;
    }
    return `+${digits}`;
  }

  let normalizedDigits = digits;
  if (
    (normalizedDigits.length === 11 || normalizedDigits.length === 12) &&
    normalizedDigits.startsWith('0')
  ) {
    normalizedDigits = normalizedDigits.slice(1);
  }

  if (normalizedDigits.length < 8 || normalizedDigits.length > 15) {
    return null;
  }

  if (
    normalizedDigits.startsWith('55') &&
    (normalizedDigits.length === 12 || normalizedDigits.length === 13)
  ) {
    return `+${normalizedDigits}`;
  }

  if (normalizedDigits.length === 10 || normalizedDigits.length === 11) {
    return `+55${normalizedDigits}`;
  }

  return null;
}

async function postGoToTokenRequest(params) {
  const { clientId, clientSecret } = getGoToOAuthConfig();
  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64');

  const res = await fetchGoTo(
    GOTO_TOKEN_URL,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(10_000),
    },
    'Tempo limite excedido ao autenticar no GoTo Connect.'
  );

  return res;
}

export async function exchangeGoToAuthorizationCode({ code, redirectUri }) {
  if (typeof code !== 'string' || !code.trim()) {
    throw createGoToError('Código de autorização GoTo ausente.', 400, 'missing_oauth_code');
  }

  const res = await postGoToTokenRequest({
    grant_type: 'authorization_code',
    code: code.trim(),
    redirect_uri: redirectUri,
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    const detail =
      typeof errBody?.error_description === 'string' && errBody.error_description.trim()
        ? errBody.error_description.trim()
        : 'Falha ao trocar código de autorização no GoTo Connect.';
    throw createGoToError(detail, 502, 'goto_oauth_exchange_failed');
  }

  const data = await res.json().catch(() => null);
  const accessToken = typeof data?.access_token === 'string' ? data.access_token : '';
  const refreshToken = typeof data?.refresh_token === 'string' ? data.refresh_token : '';

  if (!accessToken || !refreshToken) {
    throw createGoToError(
      'Resposta OAuth do GoTo Connect sem tokens válidos.',
      502,
      'goto_oauth_tokens_missing'
    );
  }

  const expiresInSec = Number(data?.expires_in);
  const ttlSec = Number.isFinite(expiresInSec) && expiresInSec > 60 ? expiresInSec - 60 : 300;

  return {
    accessToken,
    refreshToken,
    expiresAtMs: Date.now() + ttlSec * 1000,
    accountKey: typeof data?.account_key === 'string' ? data.account_key : null,
    principal: typeof data?.principal === 'string' ? data.principal : null,
  };
}

async function fetchPrimaryLineWithToken(accessToken) {
  const res = await fetchGoTo(
    GOTO_LINES_URL,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
    },
    'Tempo limite excedido ao consultar as linhas do GoTo Connect.'
  );

  if (!res.ok) {
    if (res.status === 401) {
      throw createGoToError('Sessão do GoTo Connect expirada.', 401, 'goto_unauthorized');
    }
    throw createGoToError(
      'Não foi possível consultar as linhas do GoTo Connect.',
      res.status >= 500 ? 502 : res.status,
      'goto_lines_failed'
    );
  }

  const data = await res.json().catch(() => null);
  const items = Array.isArray(data?.items) ? data.items : [];
  const selected = items.find((l) => l?.primary) || items[0];
  const lineId = selected?.id || selected?.lineId || '';

  if (!lineId) {
    throw createGoToError(
      'Nenhuma linha ativa encontrada na sua conta GoTo Connect.',
      422,
      'goto_no_line'
    );
  }

  return {
    lineId: String(lineId),
    number: typeof selected?.number === 'string' ? selected.number : '',
    name: typeof selected?.name === 'string' ? selected.name : '',
    organizationId: selected?.organization?.id || null,
  };
}

async function loadUserGoToConnectionRow(userId) {
  const { supabaseUrl, secretKey } = getSupabaseServiceContext();
  const res = await fetch(
    `${supabaseUrl}/rest/v1/user_goto_connections?user_id=eq.${encodeURIComponent(String(userId))}&select=user_id,encrypted_refresh_token,encrypted_access_token,access_token_expires_at,goto_account_key,goto_principal,primary_line_id,primary_line_number,primary_line_name,organization_id,connected_at,updated_at&limit=1`,
    {
      method: 'GET',
      headers: buildServiceHeaders(secretKey),
      signal: AbortSignal.timeout(8_000),
    }
  );

  if (!res.ok) {
    throw createGoToError(
      'Não foi possível consultar sua conexão GoTo Connect.',
      502,
      'goto_connection_lookup_failed'
    );
  }

  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

export async function getUserGoToStatus(userId) {
  const { supabaseUrl, secretKey } = getSupabaseServiceContext();
  const res = await fetch(
    `${supabaseUrl}/rest/v1/user_goto_connections?user_id=eq.${encodeURIComponent(String(userId))}&select=user_id,goto_principal,primary_line_number,primary_line_name,connected_at&limit=1`,
    {
      method: 'GET',
      headers: buildServiceHeaders(secretKey),
      signal: AbortSignal.timeout(8_000),
    }
  );

  if (!res.ok) {
    throw createGoToError(
      'Não foi possível verificar o status da conexão GoTo Connect.',
      502,
      'goto_status_failed'
    );
  }

  const rows = await res.json().catch(() => []);
  const row = Array.isArray(rows) && rows[0] ? rows[0] : null;

  if (!row) {
    return { connected: false };
  }

  return {
    connected: true,
    principal: row.goto_principal || null,
    lineNumber: row.primary_line_number || null,
    lineName: row.primary_line_name || null,
    connectedAt: row.connected_at || null,
  };
}

export async function saveUserGoToConnection({ userId, tokenData, line }) {
  const { supabaseUrl, secretKey } = getSupabaseServiceContext();
  const numericUserId = Number(userId);
  const nowIso = new Date().toISOString();

  const payload = {
    user_id: numericUserId,
    encrypted_refresh_token: encryptToken(tokenData.refreshToken),
    encrypted_access_token: encryptToken(tokenData.accessToken),
    access_token_expires_at: new Date(tokenData.expiresAtMs).toISOString(),
    goto_account_key: tokenData.accountKey || null,
    goto_principal: tokenData.principal || null,
    primary_line_id: line?.lineId || null,
    primary_line_number: line?.number || null,
    primary_line_name: line?.name || null,
    organization_id: line?.organizationId || null,
    connected_at: nowIso,
  };

  const res = await fetch(
    `${supabaseUrl}/rest/v1/user_goto_connections?on_conflict=user_id`,
    {
      method: 'POST',
      headers: buildServiceHeaders(secretKey, {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=representation',
      }),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8_000),
    }
  );

  if (!res.ok) {
    throw createGoToError(
      'Não foi possível salvar a conexão do GoTo Connect.',
      502,
      'goto_save_failed'
    );
  }

  userTokenCache.set(numericUserId, {
    accessToken: tokenData.accessToken,
    expiresAt: tokenData.expiresAtMs,
  });

  if (line?.lineId) {
    userLineCache.set(numericUserId, line);
  }

  return {
    connected: true,
    principal: tokenData.principal || null,
    lineNumber: line?.number || null,
    lineName: line?.name || null,
    connectedAt: nowIso,
  };
}

export async function disconnectUserGoTo(userId) {
  const { supabaseUrl, secretKey } = getSupabaseServiceContext();
  const numericUserId = Number(userId);
  clearUserGoToCache(numericUserId);

  const res = await fetch(
    `${supabaseUrl}/rest/v1/user_goto_connections?user_id=eq.${encodeURIComponent(String(numericUserId))}`,
    {
      method: 'DELETE',
      headers: buildServiceHeaders(secretKey),
      signal: AbortSignal.timeout(8_000),
    }
  );

  if (!res.ok) {
    throw createGoToError(
      'Não foi possível desconectar a conta GoTo Connect.',
      502,
      'goto_disconnect_failed'
    );
  }

  return { ok: true, connected: false };
}

async function persistRefreshedTokens(userId, patch) {
  const { supabaseUrl, secretKey } = getSupabaseServiceContext();
  const maxAttempts = patch?.encrypted_refresh_token ? 2 : 1;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/user_goto_connections?user_id=eq.${encodeURIComponent(String(userId))}`,
        {
          method: 'PATCH',
          headers: buildServiceHeaders(secretKey, {
            'Content-Type': 'application/json',
          }),
          body: JSON.stringify(patch),
          signal: AbortSignal.timeout(8_000),
        }
      );
      if (res.ok) return true;
    } catch {
      // retry once if rotated refresh_token
    }
  }
  return false;
}

export async function completeUserGoToOAuth({ code, state }) {
  const { userId, redirectUri } = verifyGoToOAuthState(state);
  const tokenData = await exchangeGoToAuthorizationCode({ code, redirectUri });
  const line = await fetchPrimaryLineWithToken(tokenData.accessToken);
  const saved = await saveUserGoToConnection({ userId, tokenData, line });
  return { userId, ...saved };
}

export async function getUserGoToAccessToken(userId, { forceRefresh = false } = {}) {
  const numericUserId = Number(userId);
  const now = Date.now();

  if (!forceRefresh) {
    const cached = userTokenCache.get(numericUserId);
    if (cached && cached.accessToken && now < cached.expiresAt) {
      return cached.accessToken;
    }
  } else {
    userTokenCache.delete(numericUserId);
  }

  const existingPromise = userRefreshPromises.get(numericUserId);
  if (existingPromise) {
    if (!forceRefresh) {
      return existingPromise;
    }
    await existingPromise.catch(() => null);
  }

  const pending = (async () => {
    try {
      const row = await loadUserGoToConnectionRow(numericUserId);
      if (!row || !row.encrypted_refresh_token) {
        throw createGoToError(
          'Conecte sua conta GoTo Connect antes de realizar ligações.',
          412,
          'goto_not_connected'
        );
      }

      if (!forceRefresh && row.encrypted_access_token && row.access_token_expires_at) {
        const dbExpiresAtMs = new Date(row.access_token_expires_at).getTime();
        if (Number.isFinite(dbExpiresAtMs) && dbExpiresAtMs - 60_000 > Date.now()) {
          const decryptedAccess = decryptToken(row.encrypted_access_token);
          if (decryptedAccess) {
            userTokenCache.set(numericUserId, {
              accessToken: decryptedAccess,
              expiresAt: dbExpiresAtMs,
            });
            return decryptedAccess;
          }
        }
      }

      const refreshToken = decryptToken(row.encrypted_refresh_token);
      if (!refreshToken) {
        await disconnectUserGoTo(numericUserId).catch(() => null);
        throw createGoToError(
          'Sua conexão com o GoTo Connect precisa ser refeita. Reconecte sua conta.',
          412,
          'goto_not_connected'
        );
      }

      const res = await postGoToTokenRequest({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      });

      if (!res.ok) {
        if (res.status === 400 || res.status === 401) {
          await disconnectUserGoTo(numericUserId).catch(() => clearUserGoToCache(numericUserId));
          throw createGoToError(
            'Sua conexão com o GoTo Connect expirou. Reconecte sua conta para ligar.',
            412,
            'goto_not_connected'
          );
        }
        throw createGoToError(
          'Falha ao renovar a sessão do GoTo Connect.',
          502,
          'goto_refresh_failed'
        );
      }

      const data = await res.json().catch(() => null);
      const accessToken = typeof data?.access_token === 'string' ? data.access_token : '';
      if (!accessToken) {
        throw createGoToError(
          'Token de acesso inválido retornado pelo GoTo Connect.',
          502,
          'goto_auth_invalid'
        );
      }

      const expiresInSec = Number(data?.expires_in);
      const ttlSec = Number.isFinite(expiresInSec) && expiresInSec > 60 ? expiresInSec - 60 : 300;
      const expiresAtMs = Date.now() + ttlSec * 1000;

      userTokenCache.set(numericUserId, {
        accessToken,
        expiresAt: expiresAtMs,
      });

      const patch = {
        encrypted_access_token: encryptToken(accessToken),
        access_token_expires_at: new Date(expiresAtMs).toISOString(),
      };
      if (typeof data?.refresh_token === 'string' && data.refresh_token.trim()) {
        patch.encrypted_refresh_token = encryptToken(data.refresh_token.trim());
      }
      await persistRefreshedTokens(numericUserId, patch);

      return accessToken;
    } finally {
      if (userRefreshPromises.get(numericUserId) === pending) {
        userRefreshPromises.delete(numericUserId);
      }
    }
  })();

  userRefreshPromises.set(numericUserId, pending);
  return pending;
}

export async function resolvePrimaryLineForUser(userId, accessToken) {
  const numericUserId = Number(userId);
  const cached = userLineCache.get(numericUserId);
  if (cached && cached.lineId) {
    return cached;
  }

  const existingPromise = userLinePromises.get(numericUserId);
  if (existingPromise) {
    return existingPromise;
  }

  const pending = (async () => {
    try {
      const line = await fetchPrimaryLineWithToken(accessToken);
      userLineCache.set(numericUserId, line);
      await persistRefreshedTokens(numericUserId, {
        primary_line_id: line.lineId,
        primary_line_number: line.number || null,
        primary_line_name: line.name || null,
        organization_id: line.organizationId || null,
      });
      return line;
    } finally {
      if (userLinePromises.get(numericUserId) === pending) {
        userLinePromises.delete(numericUserId);
      }
    }
  })();

  userLinePromises.set(numericUserId, pending);
  return pending;
}

async function withGoToUserAuthRetry(userId, operation) {
  let accessToken = await getUserGoToAccessToken(userId);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const result = await operation(accessToken);
      if (result && typeof result === 'object' && 'status' in result && result.status === 401) {
        if (attempt === 0) {
          accessToken = await getUserGoToAccessToken(userId, { forceRefresh: true });
          continue;
        }
        throw createGoToError(
          'Sua conexão com o GoTo Connect expirou. Reconecte sua conta para ligar.',
          412,
          'goto_not_connected'
        );
      }
      return result;
    } catch (err) {
      if (err?.status === 401) {
        if (attempt === 0) {
          accessToken = await getUserGoToAccessToken(userId, { forceRefresh: true });
          continue;
        }
        throw createGoToError(
          'Sua conexão com o GoTo Connect expirou. Reconecte sua conta para ligar.',
          412,
          'goto_not_connected'
        );
      }
      throw err;
    }
  }

  throw createGoToError(
    'Sua conexão com o GoTo Connect expirou. Reconecte sua conta para ligar.',
    412,
    'goto_not_connected'
  );
}

async function parseGoToFailure(res, fallbackMessage, code) {
  const errBody = await res.json().catch(() => null);
  const detail =
    res.status < 500 && typeof errBody?.message === 'string' && errBody.message.trim()
      ? errBody.message.trim()
      : fallbackMessage;
  return createGoToError(detail, res.status >= 500 ? 502 : res.status, code);
}

async function postGoToCall(accessToken, lineId, dialString) {
  return fetchGoTo(
    GOTO_CALLS_URL,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        dialString,
        from: { lineId },
        autoAnswer: false,
      }),
      signal: AbortSignal.timeout(15_000),
    },
    'Tempo limite excedido ao iniciar a chamada no GoTo Connect.'
  );
}

export async function initiateGoToCall({ userId, phone }) {
  const dialString = normalizeDialString(phone);
  if (!dialString) {
    throw createGoToError('Número de telefone inválido para discagem.', 400, 'invalid_phone');
  }

  return withGoToUserAuthRetry(userId, async (accessToken) => {
    const line = await resolvePrimaryLineForUser(userId, accessToken);
    const res = await postGoToCall(accessToken, line.lineId, dialString);

    if (res.status === 401) return res;
    if (!res.ok) {
      throw await parseGoToFailure(
        res,
        'Não foi possível iniciar a chamada no GoTo Connect.',
        'goto_call_failed'
      );
    }

    const call = await res.json().catch(() => ({}));
    return {
      dialString,
      lineNumber: line.number,
      lineName: line.name,
      lineId: line.lineId,
      call,
    };
  });
}

export async function createWebRtcSession({ userId, clientDeviceId } = {}) {
  const deviceId =
    typeof clientDeviceId === 'string' && clientDeviceId.trim()
      ? clientDeviceId.trim().slice(0, 128)
      : crypto.randomUUID();
  const nickname = `rev-webrtc-${userId}-${deviceId}`;

  return withGoToUserAuthRetry(userId, async (accessToken) => {
    const line = await resolvePrimaryLineForUser(userId, accessToken);
    if (!line.number || !line.organizationId) {
      throw createGoToError(
        'Linha primária do GoTo Connect sem número ou organização configurada.',
        422,
        'goto_line_incomplete'
      );
    }

    const channelRes = await fetchGoTo(
      `${GOTO_NOTIFICATION_CHANNELS_URL}/${encodeURIComponent(nickname)}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ channelType: 'WebSockets' }),
        signal: AbortSignal.timeout(15_000),
      },
      'Tempo limite excedido ao criar canal WebSocket no GoTo Connect.'
    );

    if (channelRes.status === 401) return channelRes;
    if (!channelRes.ok) {
      throw await parseGoToFailure(
        channelRes,
        'Não foi possível criar o canal de notificações WebRTC.',
        'goto_webrtc_channel_failed'
      );
    }

    const channelData = await channelRes.json().catch(() => null);
    const channelId = typeof channelData?.channelId === 'string' ? channelData.channelId : '';
    const channelUrl =
      typeof channelData?.channelData?.channelURL === 'string'
        ? channelData.channelData.channelURL
        : typeof channelData?.channelData?.channelUrl === 'string'
          ? channelData.channelData.channelUrl
          : '';

    if (!channelId || !channelUrl) {
      throw createGoToError(
        'Resposta inválida ao criar canal WebSocket do GoTo Connect.',
        502,
        'goto_webrtc_channel_invalid'
      );
    }

    const deviceRes = await fetchGoTo(
      GOTO_WEBRTC_DEVICES_URL,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          clientInformation: {
            deviceId,
            appId: 'REV',
            appVersion: '1.0.0',
            platform: 'INTEGRATOR',
          },
          callbackReference: {
            incomingCallChannelId: channelId,
            sessionManagementChannelId: channelId,
          },
        }),
        signal: AbortSignal.timeout(15_000),
      },
      'Tempo limite excedido ao registrar dispositivo WebRTC no GoTo Connect.'
    );

    if (deviceRes.status === 401) return deviceRes;
    if (!deviceRes.ok) {
      throw await parseGoToFailure(
        deviceRes,
        'Não foi possível registrar o dispositivo WebRTC no GoTo Connect.',
        'goto_webrtc_device_failed'
      );
    }

    const extRes = await fetchGoTo(
      `${GOTO_WEBRTC_DEVICES_URL}/${encodeURIComponent(deviceId)}/extensions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          organizationId: line.organizationId,
          extensions: [{ number: line.number }],
        }),
        signal: AbortSignal.timeout(15_000),
      },
      'Tempo limite excedido ao registrar extensão WebRTC no GoTo Connect.'
    );

    if (extRes.status === 401) return extRes;
    if (!extRes.ok) {
      throw await parseGoToFailure(
        extRes,
        'Não foi possível registrar a extensão WebRTC no GoTo Connect.',
        'goto_webrtc_extension_failed'
      );
    }

    return {
      channelId,
      channelUrl,
      deviceId,
      organizationId: line.organizationId,
      extensionNumber: line.number,
    };
  });
}

export async function createWebRtcCall({
  userId,
  deviceId,
  organizationId,
  extensionNumber,
  channelId,
  phone,
  sdp,
}) {
  const dialString = normalizeDialString(phone);
  if (!dialString) {
    throw createGoToError('Número de telefone inválido para discagem.', 400, 'invalid_phone');
  }
  if (typeof sdp !== 'string' || !sdp.trim()) {
    throw createGoToError('Oferta SDP inválida para chamada WebRTC.', 400, 'invalid_sdp');
  }
  if (
    typeof deviceId !== 'string' ||
    !deviceId.trim() ||
    typeof organizationId !== 'string' ||
    !organizationId.trim() ||
    typeof extensionNumber !== 'string' ||
    !extensionNumber.trim() ||
    typeof channelId !== 'string' ||
    !channelId.trim()
  ) {
    throw createGoToError(
      'Parâmetros de sessão WebRTC incompletos.',
      400,
      'invalid_webrtc_session'
    );
  }

  return withGoToUserAuthRetry(userId, async (accessToken) => {
    const res = await fetchGoTo(
      GOTO_WEBRTC_CALLS_URL,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          deviceId: deviceId.trim(),
          organizationId: organizationId.trim(),
          extensionNumber: extensionNumber.trim(),
          dialString,
          inCallChannelId: channelId.trim(),
          sdp,
        }),
        signal: AbortSignal.timeout(15_000),
      },
      'Tempo limite excedido ao iniciar a chamada WebRTC no GoTo Connect.'
    );

    if (res.status === 401) return res;
    if (!res.ok) {
      throw await parseGoToFailure(
        res,
        'Não foi possível iniciar a chamada WebRTC no GoTo Connect.',
        'goto_webrtc_call_failed'
      );
    }

    const data = await res.json().catch(() => null);
    if (!data?.id || !data?.sdp) {
      throw createGoToError(
        'Resposta inválida da GoTo Connect ao iniciar a chamada WebRTC.',
        502,
        'goto_webrtc_call_invalid'
      );
    }

    return {
      callId: data.id,
      answerSdp: data.sdp,
      status: data?.status || 'CONNECTING',
      dialString,
    };
  });
}

export async function hangupWebRtcCall({ userId, callId }) {
  if (typeof callId !== 'string' || !callId.trim()) {
    throw createGoToError('Identificador da chamada WebRTC inválido.', 400, 'invalid_call_id');
  }

  const trimmedCallId = callId.trim();

  return withGoToUserAuthRetry(userId, async (accessToken) => {
    const res = await fetchGoTo(
      `${GOTO_WEBRTC_CALLS_URL}/${encodeURIComponent(trimmedCallId)}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10_000),
      },
      'Tempo limite excedido ao encerrar a chamada WebRTC no GoTo Connect.'
    );

    if (res.status === 401) return res;
    if (res.status === 404) {
      return { ok: true };
    }
    if (!res.ok) {
      throw await parseGoToFailure(
        res,
        'Não foi possível encerrar a chamada WebRTC no GoTo Connect.',
        'goto_webrtc_hangup_failed'
      );
    }

    return { ok: true };
  });
}
