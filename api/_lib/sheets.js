import crypto from 'node:crypto';

const SHEET_COLUMNS = [
  'empresa_id',
  'empresa_cnpj',
  'empresa_nome',
  'empresa_cidade',
  'empresa_email',
  'email_usuario_admin',
  'empresa_fone',
  'empresa_celular',
  'empresa_celular_inscricao',
  'empresa_plano',
  'lojas_utilizadas',
  'plataformas_logisticas_utilizadas',
];

const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const MAX_RESULTS = 25;
const INDEX_TTL_MS = 5 * 60 * 1000;

// Warm-instance in-memory caches (safe for serverless Node.js)
let tokenCache = { accessToken: '', expiresAt: 0 };
let sheetMetaCache = { spreadsheetId: '', tabName: '', expiresAt: 0 };
let indexCache = {
  spreadsheetId: '',
  tabName: '',
  byId: null,
  byCnpj: null,
  expiresAt: 0,
};

export function onlyDigits(value) {
  return String(value ?? '').replace(/\D/g, '');
}

export function normalizeCnpjDigits(value) {
  const digits = onlyDigits(value);
  if (!digits || digits.length > 14) return null;
  if (digits.length === 14) return digits;
  // Sheets sometimes strips leading zeros on unformatted numeric CNPJs
  if (digits.length >= 11 && digits.length < 14) {
    return digits.padStart(14, '0');
  }
  return null;
}

export function normalizeSheetCompany(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const normalized = {};
  for (const col of SHEET_COLUMNS) {
    const val = typeof raw[col] === 'string' ? raw[col].trim() : String(raw[col] ?? '').trim();
    normalized[col] = val || null;
  }

  const empresaIdDigits = onlyDigits(normalized.empresa_id);
  if (!empresaIdDigits || !normalized.empresa_nome) {
    return null;
  }

  const empresaCnpjDigits = normalizeCnpjDigits(normalized.empresa_cnpj);
  const sourceRowNumber = Number.isInteger(Number(raw.source_row_number))
    ? Number(raw.source_row_number)
    : null;

  return {
    ...normalized,
    empresa_id: normalized.empresa_id,
    empresa_id_digits: empresaIdDigits,
    empresa_cnpj_digits: empresaCnpjDigits,
    source_row_number: sourceRowNumber,
  };
}

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function parseServiceAccountCredentials() {
  const spreadsheetId = (process.env.GOOGLE_SHEETS_SPREADSHEET_ID || '').trim();
  const explicitTabName = (process.env.GOOGLE_SHEETS_TAB_NAME || '').trim();

  let clientEmail = (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '').trim();
  let privateKey = (process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || '').trim();

  const rawJson = (process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson && (!clientEmail || !privateKey)) {
    try {
      const decoded = rawJson.startsWith('{')
        ? rawJson
        : Buffer.from(rawJson, 'base64').toString('utf8');
      const parsed = JSON.parse(decoded);
      if (!clientEmail && typeof parsed.client_email === 'string') {
        clientEmail = parsed.client_email.trim();
      }
      if (!privateKey && typeof parsed.private_key === 'string') {
        privateKey = parsed.private_key.trim();
      }
    } catch {
      return { error: 'GOOGLE_SERVICE_ACCOUNT_JSON inválido.' };
    }
  }

  if (privateKey) {
    privateKey = privateKey.replace(/\\n/g, '\n');
  }

  if (!spreadsheetId || !clientEmail || !privateKey) {
    return {
      error:
        'Integração com o Google Sheets não configurada (GOOGLE_SHEETS_SPREADSHEET_ID e credenciais da Service Account).',
    };
  }

  return {
    spreadsheetId,
    explicitTabName,
    clientEmail,
    privateKey,
  };
}

async function getGoogleAccessToken({ clientEmail, privateKey }) {
  const now = Date.now();
  if (tokenCache.accessToken && tokenCache.expiresAt > now + 60_000) {
    return tokenCache.accessToken;
  }

  const iat = Math.floor(now / 1000);
  const exp = iat + 3600;
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: clientEmail,
      scope: SHEETS_SCOPE,
      aud: TOKEN_URL,
      iat,
      exp,
    })
  );

  const unsignedJwt = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsignedJwt);
  signer.end();
  const signature = base64UrlEncode(signer.sign(privateKey));
  const assertion = `${unsignedJwt}.${signature}`;

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    throw new Error(`google_token_error_${res.status}`);
  }

  const payload = await res.json();
  if (!payload?.access_token) {
    throw new Error('google_token_missing');
  }

  const expiresInMs = Number(payload.expires_in || 3600) * 1000;
  tokenCache = {
    accessToken: payload.access_token,
    expiresAt: now + expiresInMs,
  };

  return tokenCache.accessToken;
}

function escapeSheetTitle(title) {
  return `'${String(title).replace(/'/g, "''")}'`;
}

async function resolveTabName(spreadsheetId, explicitTabName, accessToken) {
  if (explicitTabName) return explicitTabName;

  const now = Date.now();
  if (
    sheetMetaCache.spreadsheetId === spreadsheetId &&
    sheetMetaCache.tabName &&
    sheetMetaCache.expiresAt > now
  ) {
    return sheetMetaCache.tabName;
  }

  const res = await fetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    }
  );

  if (!res.ok) {
    throw new Error(`sheets_meta_error_${res.status}`);
  }

  const data = await res.json();
  const firstTitle = data?.sheets?.[0]?.properties?.title;
  if (!firstTitle) {
    throw new Error('sheets_tab_not_found');
  }

  sheetMetaCache = {
    spreadsheetId,
    tabName: firstTitle,
    expiresAt: now + 30 * 60 * 1000,
  };
  return firstTitle;
}

async function getLookupIndex(spreadsheetId, tabName, accessToken) {
  const now = Date.now();
  if (
    indexCache.spreadsheetId === spreadsheetId &&
    indexCache.tabName === tabName &&
    indexCache.byId &&
    indexCache.byCnpj &&
    indexCache.expiresAt > now
  ) {
    return indexCache;
  }

  const range = encodeURIComponent(`${escapeSheetTitle(tabName)}!A2:B`);
  const res = await fetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${range}?valueRenderOption=FORMATTED_VALUE`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(25_000),
    }
  );

  if (!res.ok) {
    throw new Error(`sheets_index_error_${res.status}`);
  }

  const data = await res.json();
  const rows = Array.isArray(data?.values) ? data.values : [];

  const byId = new Map();
  const byCnpj = new Map();

  for (let i = 0; i < rows.length; i++) {
    const rowNum = i + 2;
    const row = rows[i];
    if (!Array.isArray(row)) continue;

    const idDigits = onlyDigits(row[0]);
    if (idDigits) {
      const list = byId.get(idDigits);
      if (list) list.push(rowNum);
      else byId.set(idDigits, [rowNum]);
    }

    const cnpjDigits = normalizeCnpjDigits(row[1]);
    if (cnpjDigits) {
      const list = byCnpj.get(cnpjDigits);
      if (list) list.push(rowNum);
      else byCnpj.set(cnpjDigits, [rowNum]);
    }
  }

  indexCache = {
    spreadsheetId,
    tabName,
    byId,
    byCnpj,
    expiresAt: now + INDEX_TTL_MS,
  };

  return indexCache;
}

async function fetchRowsByNumbers(spreadsheetId, tabName, rowNumbers, accessToken) {
  if (rowNumbers.length === 0) return [];

  const escapedTitle = escapeSheetTitle(tabName);
  const params = new URLSearchParams();
  params.set('valueRenderOption', 'FORMATTED_VALUE');
  for (const rowNum of rowNumbers) {
    params.append('ranges', `${escapedTitle}!A${rowNum}:L${rowNum}`);
  }

  const res = await fetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchGet?${params.toString()}`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    }
  );

  if (!res.ok) {
    throw new Error(`sheets_rows_error_${res.status}`);
  }

  const data = await res.json();
  const valueRanges = Array.isArray(data?.valueRanges) ? data.valueRanges : [];
  const results = [];

  for (let i = 0; i < valueRanges.length; i++) {
    const values = valueRanges[i]?.values?.[0];
    if (!Array.isArray(values)) continue;

    const raw = { source_row_number: rowNumbers[i] };
    for (let c = 0; c < SHEET_COLUMNS.length; c++) {
      raw[SHEET_COLUMNS[c]] = values[c] ?? '';
    }

    const normalized = normalizeSheetCompany(raw);
    if (normalized) results.push(normalized);
  }

  return results;
}

export async function lookupCompaniesInSheets({ mode, query }) {
  const creds = parseServiceAccountCredentials();
  if (creds.error) {
    return {
      ok: false,
      status: 503,
      outcome: 'misconfigured',
      error: creds.error,
    };
  }

  const normalizedMode = mode === 'cnpj' ? 'cnpj' : 'id';
  const digits = onlyDigits(query);
  if (!digits || (normalizedMode === 'cnpj' && digits.length !== 14)) {
    return {
      ok: false,
      status: 400,
      outcome: 'validation_error',
      error:
        normalizedMode === 'cnpj'
          ? 'Informe um CNPJ válido com 14 dígitos.'
          : 'Informe um ID de empresa válido.',
    };
  }

  try {
    const accessToken = await getGoogleAccessToken(creds);
    const tabName = await resolveTabName(creds.spreadsheetId, creds.explicitTabName, accessToken);
    const index = await getLookupIndex(creds.spreadsheetId, tabName, accessToken);

    const matchedRows = (
      normalizedMode === 'cnpj' ? index.byCnpj.get(digits) : index.byId.get(digits)
    ) || [];

    if (matchedRows.length === 0) {
      return { ok: true, mode: normalizedMode, query: digits, results: [] };
    }

    const limitedRows = matchedRows.slice(0, MAX_RESULTS);
    const rows = await fetchRowsByNumbers(creds.spreadsheetId, tabName, limitedRows, accessToken);

    const results = rows.filter((item) => {
      if (normalizedMode === 'id') return item.empresa_id_digits === digits;
      return item.empresa_cnpj_digits === digits;
    });

    return {
      ok: true,
      mode: normalizedMode,
      query: digits,
      results,
    };
  } catch (err) {
    const msg = String(err?.message || '');
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';

    if (msg.includes('_403') || msg.includes('_401') || msg.startsWith('google_token_error_')) {
      return {
        ok: false,
        status: 502,
        outcome: 'upstream_unauthorized',
        error:
          'Sem permissão para consultar a base de empresas. Confirme as credenciais de acesso da integração.',
      };
    }

    return {
      ok: false,
      status: 502,
      outcome: isTimeout ? 'upstream_timeout' : 'upstream_error',
      error: isTimeout
        ? 'A consulta na base de empresas demorou demais. Tente novamente.'
        : 'Não foi possível consultar a base de empresas no momento.',
    };
  }
}
