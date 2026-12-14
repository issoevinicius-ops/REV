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

export function getSheetsLookupConfig() {
  const url = (process.env.SHEETS_LOOKUP_URL || '').trim();
  const secret = (process.env.SHEETS_LOOKUP_SECRET || '').trim();
  return { url, secret };
}

export async function lookupCompaniesInSheets({ mode, query }) {
  const { url, secret } = getSheetsLookupConfig();
  if (!url || !secret) {
    return {
      ok: false,
      status: 503,
      outcome: 'misconfigured',
      error:
        'Integração com a planilha ainda não configurada (SHEETS_LOOKUP_URL / SHEETS_LOOKUP_SECRET).',
    };
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(url);
    if (parsedUrl.protocol !== 'https:') {
      throw new Error('non-https');
    }
  } catch {
    return {
      ok: false,
      status: 500,
      outcome: 'misconfigured',
      error: 'URL de integração com a planilha inválida.',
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
    const res = await fetch(parsedUrl.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        token: secret,
        mode: normalizedMode,
        query: digits,
      }),
      redirect: 'follow',
      signal: AbortSignal.timeout(12000),
    });

    if (!res.ok) {
      return {
        ok: false,
        status: 502,
        outcome: 'upstream_error',
        error: 'Não foi possível consultar a planilha no momento.',
      };
    }

    const payload = await res.json().catch(() => null);
    if (!payload || payload.ok !== true || !Array.isArray(payload.results)) {
      const upstreamCode = payload?.error || 'invalid_payload';
      if (upstreamCode === 'unauthorized') {
        return {
          ok: false,
          status: 502,
          outcome: 'upstream_unauthorized',
          error: 'Falha de autenticação com a ponte da planilha.',
        };
      }
      return {
        ok: false,
        status: 502,
        outcome: 'upstream_error',
        error: 'Resposta inesperada ao consultar a planilha.',
      };
    }

    const results = payload.results
      .map(normalizeSheetCompany)
      .filter((item) => {
        if (!item) return false;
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
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return {
      ok: false,
      status: 502,
      outcome: isTimeout ? 'upstream_timeout' : 'upstream_error',
      error: isTimeout
        ? 'A consulta na planilha demorou demais. Tente novamente.'
        : 'Erro de conexão ao consultar a planilha.',
    };
  }
}
