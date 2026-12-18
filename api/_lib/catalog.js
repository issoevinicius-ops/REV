const CATALOG_COLUMNS = [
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

const LONG_TEXT_COLUMNS = new Set([
  'lojas_utilizadas',
  'plataformas_logisticas_utilizadas',
]);

const CATALOG_SELECT = [
  ...CATALOG_COLUMNS,
  'empresa_id_digits',
  'empresa_cnpj_digits',
  'source_row_number',
].join(',');

const MAX_RESULTS = 25;

export function onlyDigits(value) {
  return String(value ?? '').replace(/\D/g, '');
}

export function normalizeCnpjDigits(value) {
  const digits = onlyDigits(value);
  if (!digits || digits.length > 14) return null;
  if (digits.length === 14) return digits;
  if (digits.length >= 11 && digits.length < 14) {
    return digits.padStart(14, '0');
  }
  return null;
}

export function getSupabaseSecretKey() {
  return (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  );
}

export function buildServiceHeaders(secretKey, extra = {}) {
  return {
    apikey: secretKey,
    Authorization: `Bearer ${secretKey}`,
    Accept: 'application/json',
    ...extra,
  };
}

function sanitizeField(col, rawValue) {
  if (rawValue === null || rawValue === undefined || typeof rawValue === 'object') {
    return null;
  }
  const str = (typeof rawValue === 'string' ? rawValue : String(rawValue))
    .replace(/\u0000/g, '')
    .trim();
  if (!str) return null;
  const maxLen = LONG_TEXT_COLUMNS.has(col) ? 2000 : 500;
  return str.length > maxLen ? str.slice(0, maxLen) : str;
}

export function normalizeCatalogCompany(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const normalized = {};
  for (const col of CATALOG_COLUMNS) {
    normalized[col] = sanitizeField(col, raw[col]);
  }

  const empresaIdDigits = onlyDigits(normalized.empresa_id);
  if (!empresaIdDigits || empresaIdDigits.length > 20 || !normalized.empresa_nome) {
    return null;
  }

  const empresaCnpjDigits = normalizeCnpjDigits(normalized.empresa_cnpj);
  const rawRowNum = Number(raw.source_row_number);
  const sourceRowNumber =
    Number.isInteger(rawRowNum) && rawRowNum > 0 && rawRowNum <= 2_147_483_647
      ? rawRowNum
      : null;

  return {
    ...normalized,
    empresa_id: normalized.empresa_id,
    empresa_id_digits: empresaIdDigits,
    empresa_cnpj_digits: empresaCnpjDigits,
    source_row_number: sourceRowNumber,
  };
}

export async function lookupCompaniesInCatalog({ supabaseUrl, mode, query }) {
  const secretKey = getSupabaseSecretKey();
  if (!supabaseUrl || !secretKey) {
    return {
      ok: false,
      status: 500,
      outcome: 'misconfigured',
      error: 'Serviço de consulta à base de empresas não configurado.',
    };
  }

  const normalizedMode = mode === 'cnpj' ? 'cnpj' : 'id';
  const digits = onlyDigits(query);
  if (!digits || digits.length > 20 || (normalizedMode === 'cnpj' && digits.length !== 14)) {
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

  const filter =
    normalizedMode === 'cnpj'
      ? `empresa_cnpj_digits=eq.${encodeURIComponent(digits)}&order=empresa_id_digits.asc`
      : `empresa_id_digits=eq.${encodeURIComponent(digits)}`;

  const res = await fetch(
    `${supabaseUrl}/rest/v1/company_catalog?select=${CATALOG_SELECT}&${filter}&limit=${MAX_RESULTS}`,
    {
      method: 'GET',
      headers: buildServiceHeaders(secretKey),
      signal: AbortSignal.timeout(10_000),
    }
  );

  if (!res.ok) {
    return {
      ok: false,
      status: 502,
      outcome: 'upstream_error',
      error: 'Não foi possível consultar a base de empresas no momento.',
    };
  }

  const rows = await res.json().catch(() => []);
  const results = Array.isArray(rows)
    ? rows.map(normalizeCatalogCompany).filter(Boolean)
    : [];

  return {
    ok: true,
    mode: normalizedMode,
    query: digits,
    results,
  };
}

function parseExactCountFromContentRange(headerValue) {
  if (!headerValue) return 0;
  const parts = String(headerValue).split('/');
  const total = Number(parts[1]);
  return Number.isFinite(total) && total >= 0 ? total : 0;
}

export async function getCatalogStats({ supabaseUrl }) {
  const secretKey = getSupabaseSecretKey();
  if (!supabaseUrl || !secretKey) {
    return {
      ok: false,
      status: 500,
      outcome: 'misconfigured',
      error: 'Serviço da base de empresas não configurado.',
    };
  }

  const [countRes, latestRes] = await Promise.all([
    fetch(`${supabaseUrl}/rest/v1/company_catalog?select=id`, {
      method: 'HEAD',
      headers: buildServiceHeaders(secretKey, { Prefer: 'count=exact' }),
      signal: AbortSignal.timeout(10_000),
    }),
    fetch(
      `${supabaseUrl}/rest/v1/company_catalog?select=updated_at&order=updated_at.desc&limit=1`,
      {
        method: 'GET',
        headers: buildServiceHeaders(secretKey),
        signal: AbortSignal.timeout(10_000),
      }
    ),
  ]);

  if (!countRes.ok || !latestRes.ok) {
    return {
      ok: false,
      status: 502,
      outcome: 'upstream_error',
      error: 'Não foi possível consultar o status da base de empresas.',
    };
  }

  const totalCompanies = parseExactCountFromContentRange(
    countRes.headers.get('content-range')
  );
  const latestRows = await latestRes.json().catch(() => []);
  const lastUpdatedAt =
    Array.isArray(latestRows) && latestRows[0]?.updated_at
      ? latestRows[0].updated_at
      : null;

  return {
    ok: true,
    total_companies: totalCompanies,
    last_updated_at: lastUpdatedAt,
  };
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export async function stageCatalogBatch({
  supabaseUrl,
  sessionId,
  rows,
  importedByUserId,
}) {
  const secretKey = getSupabaseSecretKey();
  if (!supabaseUrl || !secretKey) {
    return {
      ok: false,
      status: 500,
      outcome: 'misconfigured',
      error: 'Serviço da base de empresas não configurado.',
    };
  }

  if (!isValidUuid(sessionId)) {
    return {
      ok: false,
      status: 400,
      outcome: 'validation_error',
      error: 'Sessão de importação inválida.',
    };
  }

  const normalizedSessionId = sessionId.trim().toLowerCase();
  const deduped = new Map();
  let skipped = 0;

  for (const raw of rows) {
    const normalized = normalizeCatalogCompany(raw);
    if (!normalized) {
      skipped += 1;
      continue;
    }
    deduped.set(normalized.empresa_id_digits, {
      import_session_id: normalizedSessionId,
      ...normalized,
      imported_by_user_id: importedByUserId || null,
    });
  }

  const payload = Array.from(deduped.values());
  const deduplicated = rows.length - skipped - payload.length;

  if (payload.length === 0) {
    return {
      ok: true,
      received: rows.length,
      valid: 0,
      deduplicated,
      skipped,
      staged: 0,
    };
  }

  const res = await fetch(
    `${supabaseUrl}/rest/v1/company_catalog_staging?on_conflict=import_session_id,empresa_id_digits`,
    {
      method: 'POST',
      headers: buildServiceHeaders(secretKey, {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      }),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    }
  );

  if (!res.ok) {
    return {
      ok: false,
      status: 502,
      outcome: 'upstream_error',
      error: 'Não foi possível gravar o lote temporário da base de empresas.',
    };
  }

  return {
    ok: true,
    received: rows.length,
    valid: payload.length,
    deduplicated,
    skipped,
    staged: payload.length,
  };
}

export async function finalizeCatalogImport({ supabaseUrl, sessionId }) {
  const secretKey = getSupabaseSecretKey();
  if (!supabaseUrl || !secretKey) {
    return {
      ok: false,
      status: 500,
      outcome: 'misconfigured',
      error: 'Serviço da base de empresas não configurado.',
    };
  }

  if (!isValidUuid(sessionId)) {
    return {
      ok: false,
      status: 400,
      outcome: 'validation_error',
      error: 'Sessão de importação inválida.',
    };
  }

  try {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/rpc/finalize_company_catalog_import`,
      {
        method: 'POST',
        headers: buildServiceHeaders(secretKey, {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({ p_session_id: sessionId.trim().toLowerCase() }),
        signal: AbortSignal.timeout(45_000),
      }
    );

    if (!res.ok) {
      return {
        ok: false,
        status: 502,
        outcome: 'upstream_error',
        error: 'Não foi possível concluir a substituição da base de empresas.',
      };
    }

    const totalReplaced = await res.json().catch(() => 0);
    return {
      ok: true,
      replaced: Number(totalReplaced || 0),
    };
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      return {
        ok: false,
        status: 504,
        outcome: 'timeout',
        error: 'A substituição da base excedeu o tempo limite. Verifique a contagem antes de tentar novamente.',
      };
    }
    return {
      ok: false,
      status: 502,
      outcome: 'upstream_error',
      error: 'Não foi possível concluir a substituição da base de empresas.',
    };
  }
}

export async function cancelCatalogImport({ supabaseUrl, sessionId }) {
  const secretKey = getSupabaseSecretKey();
  if (!supabaseUrl || !secretKey) {
    return {
      ok: false,
      status: 500,
      outcome: 'misconfigured',
      error: 'Serviço da base de empresas não configurado.',
    };
  }

  if (!isValidUuid(sessionId)) {
    return {
      ok: false,
      status: 400,
      outcome: 'validation_error',
      error: 'Sessão de importação inválida.',
    };
  }

  const res = await fetch(
    `${supabaseUrl}/rest/v1/rpc/cancel_company_catalog_import`,
    {
      method: 'POST',
      headers: buildServiceHeaders(secretKey, {
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({ p_session_id: sessionId.trim().toLowerCase() }),
      signal: AbortSignal.timeout(10_000),
    }
  );

  if (!res.ok) {
    return {
      ok: false,
      status: 502,
      outcome: 'upstream_error',
      error: 'Não foi possível limpar a sessão de importação.',
    };
  }

  const deleted = await res.json().catch(() => 0);
  return {
    ok: true,
    deleted: Number(deleted || 0),
  };
}

export async function upsertCatalogBatch({ supabaseUrl, rows, importedByUserId }) {
  const secretKey = getSupabaseSecretKey();
  if (!supabaseUrl || !secretKey) {
    return {
      ok: false,
      status: 500,
      outcome: 'misconfigured',
      error: 'Serviço da base de empresas não configurado.',
    };
  }

  const deduped = new Map();
  let skipped = 0;

  for (const raw of rows) {
    const normalized = normalizeCatalogCompany(raw);
    if (!normalized) {
      skipped += 1;
      continue;
    }
    deduped.set(normalized.empresa_id_digits, {
      ...normalized,
      imported_by_user_id: importedByUserId || null,
    });
  }

  const payload = Array.from(deduped.values());
  const deduplicated = rows.length - skipped - payload.length;

  if (payload.length === 0) {
    return {
      ok: true,
      received: rows.length,
      valid: 0,
      deduplicated,
      skipped,
      upserted: 0,
    };
  }

  const res = await fetch(
    `${supabaseUrl}/rest/v1/company_catalog?on_conflict=empresa_id_digits`,
    {
      method: 'POST',
      headers: buildServiceHeaders(secretKey, {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      }),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    }
  );

  if (!res.ok) {
    return {
      ok: false,
      status: 502,
      outcome: 'upstream_error',
      error: 'Não foi possível gravar o lote na base de empresas.',
    };
  }

  return {
    ok: true,
    received: rows.length,
    valid: payload.length,
    deduplicated,
    skipped,
    upserted: payload.length,
  };
}
