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

  if (replacePending) {
    const deleteRes = await fetch(
      `${supabaseUrl}/rest/v1/prospect_queue?status=eq.pending`,
      {
        method: 'DELETE',
        headers: buildServiceHeaders(secretKey, { Prefer: 'return=minimal' }),
        signal: AbortSignal.timeout(15_000),
      }
    );

    if (!deleteRes.ok) {
      return {
        ok: false,
        status: 502,
        outcome: 'upstream_error',
        error: 'Não foi possível limpar a fila pendente anterior.',
      };
    }
  }

  const deduped = new Map();
  let skipped = 0;

  for (const raw of rows) {
    const normalized = normalizeCatalogCompany(raw);
    if (!normalized) {
      skipped += 1;
      continue;
    }
    if (!deduped.has(normalized.empresa_id_digits)) {
      deduped.set(normalized.empresa_id_digits, {
        ...normalized,
        status: 'pending',
        imported_by_user_id: importedByUserId || null,
      });
    }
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
      inserted: 0,
    };
  }

  const insertRes = await fetch(`${supabaseUrl}/rest/v1/prospect_queue`, {
    method: 'POST',
    headers: buildServiceHeaders(secretKey, {
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    }),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20_000),
  });

  if (!insertRes.ok) {
    return {
      ok: false,
      status: 502,
      outcome: 'upstream_error',
      error: 'Não foi possível gravar o lote na lista de prospecção.',
    };
  }

  return {
    ok: true,
    received: rows.length,
    valid: payload.length,
    deduplicated,
    skipped,
    inserted: payload.length,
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
  const stats = await getProspectQueueStats({ supabaseUrl });

  return {
    ok: true,
    empty: false,
    prospect,
    pending_count: stats.ok ? stats.pending_count : null,
  };
}
