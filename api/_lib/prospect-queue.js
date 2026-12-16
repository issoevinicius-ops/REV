import {
  buildServiceHeaders,
  getSupabaseSecretKey,
  normalizeCatalogCompany,
} from './catalog.js';
import { attachUsers } from './prospects.js';

function parseExactCountFromContentRange(headerValue) {
  if (!headerValue) return 0;
  const parts = String(headerValue).split('/');
  const total = Number(parts[1]);
  return Number.isFinite(total) && total >= 0 ? total : 0;
}

async function getPendingQueueCount({ supabaseUrl, secretKey }) {
  const res = await fetch(
    `${supabaseUrl}/rest/v1/prospect_queue?select=id&status=eq.pending`,
    {
      method: 'HEAD',
      headers: buildServiceHeaders(secretKey, { Prefer: 'count=exact' }),
      signal: AbortSignal.timeout(10_000),
    }
  );
  if (!res.ok) return null;
  return parseExactCountFromContentRange(res.headers.get('content-range'));
}

export async function getProspectQueueStats({ supabaseUrl }) {
  const secretKey = getSupabaseSecretKey();
  if (!supabaseUrl || !secretKey) {
    return {
      ok: false,
      status: 500,
      outcome: 'misconfigured',
      error: 'Serviço da lista de prospecção não configurado.',
    };
  }

  const [pendingRes, pulledRes, latestRes] = await Promise.all([
    fetch(`${supabaseUrl}/rest/v1/prospect_queue?select=id&status=eq.pending`, {
      method: 'HEAD',
      headers: buildServiceHeaders(secretKey, { Prefer: 'count=exact' }),
      signal: AbortSignal.timeout(10_000),
    }),
    fetch(`${supabaseUrl}/rest/v1/prospect_queue?select=id&status=eq.pulled`, {
      method: 'HEAD',
      headers: buildServiceHeaders(secretKey, { Prefer: 'count=exact' }),
      signal: AbortSignal.timeout(10_000),
    }),
    fetch(
      `${supabaseUrl}/rest/v1/prospect_queue?select=created_at&order=created_at.desc&limit=1`,
      {
        method: 'GET',
        headers: buildServiceHeaders(secretKey),
        signal: AbortSignal.timeout(10_000),
      }
    ),
  ]);

  if (!pendingRes.ok || !pulledRes.ok || !latestRes.ok) {
    return {
      ok: false,
      status: 502,
      outcome: 'upstream_error',
      error: 'Não foi possível consultar o status da lista de prospecção.',
    };
  }

  const pendingCount = parseExactCountFromContentRange(
    pendingRes.headers.get('content-range')
  );
  const pulledCount = parseExactCountFromContentRange(
    pulledRes.headers.get('content-range')
  );
  const latestRows = await latestRes.json().catch(() => []);
  const lastImportedAt =
    Array.isArray(latestRows) && latestRows[0]?.created_at
      ? latestRows[0].created_at
      : null;

  return {
    ok: true,
    pending_count: pendingCount,
    pulled_count: pulledCount,
    last_imported_at: lastImportedAt,
  };
}

export async function importProspectQueueBatch({
  supabaseUrl,
  rows,
  importedByUserId,
  replacePending = false,
}) {
  const secretKey = getSupabaseSecretKey();
  if (!supabaseUrl || !secretKey) {
    return {
      ok: false,
      status: 500,
      outcome: 'misconfigured',
      error: 'Serviço da lista de prospecção não configurado.',
    };
  }

  // First-write-wins deduplication within batch to preserve CSV FIFO priority order
  const deduped = new Map();
  let skipped = 0;

  for (const raw of rows) {
    const normalized = normalizeCatalogCompany(raw);
    if (!normalized) {
      skipped += 1;
      continue;
    }
    if (!deduped.has(normalized.empresa_id_digits)) {
      deduped.set(normalized.empresa_id_digits, normalized);
    }
  }

  const payload = Array.from(deduped.values());
  const deduplicated = rows.length - skipped - payload.length;

  // Validate before replacing: never wipe pending queue if batch has zero valid rows
  if (payload.length === 0) {
    return {
      ok: true,
      received: rows.length,
      valid: 0,
      deduplicated,
      skipped,
      inserted: 0,
    };
  }

  const rpcRes = await fetch(
    `${supabaseUrl}/rest/v1/rpc/import_prospect_queue_batch`,
    {
      method: 'POST',
      headers: buildServiceHeaders(secretKey, {
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({
        p_rows: payload,
        p_imported_by_user_id: importedByUserId || null,
        p_replace_pending: Boolean(replacePending),
      }),
      signal: AbortSignal.timeout(20_000),
    }
  );

  if (!rpcRes.ok) {
    return {
      ok: false,
      status: 502,
      outcome: 'upstream_error',
      error: 'Não foi possível gravar o lote na lista de prospecção.',
    };
  }

  const insertedCount = await rpcRes.json().catch(() => payload.length);

  return {
    ok: true,
    received: rows.length,
    valid: payload.length,
    deduplicated,
    skipped,
    inserted: Number.isFinite(Number(insertedCount))
      ? Number(insertedCount)
      : payload.length,
  };
}

export async function claimNextProspectFromQueue({
  supabaseUrl,
  userId,
  usersMap,
}) {
  const secretKey = getSupabaseSecretKey();
  if (!supabaseUrl || !secretKey) {
    return {
      ok: false,
      status: 500,
      outcome: 'misconfigured',
      error: 'Serviço da lista de prospecção não configurado.',
    };
  }

  const rpcRes = await fetch(
    `${supabaseUrl}/rest/v1/rpc/claim_next_prospect`,
    {
      method: 'POST',
      headers: buildServiceHeaders(secretKey, {
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({ p_user_id: userId }),
      signal: AbortSignal.timeout(15_000),
    }
  );

  if (!rpcRes.ok) {
    return {
      ok: false,
      status: 502,
      outcome: 'upstream_error',
      error: 'Não foi possível buscar o próximo prospect na fila.',
    };
  }

  const claimedRows = await rpcRes.json().catch(() => []);
  if (!Array.isArray(claimedRows) || claimedRows.length === 0) {
    return {
      ok: true,
      empty: true,
      prospect: null,
      pending_count: 0,
    };
  }

  const prospect = attachUsers(claimedRows[0], usersMap);
  const pendingCount = await getPendingQueueCount({ supabaseUrl, secretKey });

  return {
    ok: true,
    empty: false,
    prospect,
    pending_count: pendingCount,
  };
}
