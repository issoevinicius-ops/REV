import { metric } from '@vercel/functions';
import { authenticateRequest, hasModuleAccess } from './_lib/auth.js';
import { getCatalogStats, upsertCatalogBatch } from './_lib/catalog.js';

const NO_STORE = { 'Cache-Control': 'no-store' };
const MAX_BODY_BYTES = 2_500_000;
const MAX_BATCH_ROWS = 1000;

export default {
  async fetch(request) {
    const startedAt = performance.now();
    const method = request.method.toUpperCase();

    if (method === 'GET') {
      try {
        const auth = await authenticateRequest(request);
        if (!auth.ok) {
          metric('catalog.stats', 1, { outcome: auth.outcome });
          return Response.json(
            { error: auth.error },
            { status: auth.status, headers: NO_STORE }
          );
        }

        if (!hasModuleAccess(auth.currentUser, 'settings')) {
          metric('catalog.stats', 1, { outcome: 'forbidden' });
          return Response.json(
            { error: 'Você não tem permissão para consultar a base de empresas.' },
            { status: 403, headers: NO_STORE }
          );
        }

        const result = await getCatalogStats({ supabaseUrl: auth.supabaseUrl });
        if (!result.ok) {
          metric('catalog.stats', 1, { outcome: result.outcome });
          return Response.json(
            { error: result.error },
            { status: result.status, headers: NO_STORE }
          );
        }

        metric('catalog.stats', 1, { outcome: 'success' });
        return Response.json(
          {
            total_companies: result.total_companies,
            last_updated_at: result.last_updated_at,
          },
          { status: 200, headers: NO_STORE }
        );
      } catch {
        metric('catalog.stats', 1, { outcome: 'error' });
        return Response.json(
          { error: 'Erro interno ao consultar status da base de empresas.' },
          { status: 500, headers: NO_STORE }
        );
      } finally {
        metric('catalog.stats_duration_ms', performance.now() - startedAt);
      }
    }

    if (method === 'POST') {
      try {
        const contentLength = Number(request.headers.get('content-length') || 0);
        if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
          metric('catalog.import', 1, { outcome: 'payload_too_large' });
          return Response.json(
            { error: 'Lote excede o limite máximo permitido (2,5 MB).' },
            { status: 413, headers: NO_STORE }
          );
        }

        const auth = await authenticateRequest(request);
        if (!auth.ok) {
          metric('catalog.import', 1, { outcome: auth.outcome });
          return Response.json(
            { error: auth.error },
            { status: auth.status, headers: NO_STORE }
          );
        }

        if (!hasModuleAccess(auth.currentUser, 'settings')) {
          metric('catalog.import', 1, { outcome: 'forbidden' });
          return Response.json(
            { error: 'Você não tem permissão para importar a base de empresas.' },
            { status: 403, headers: NO_STORE }
          );
        }

        const rawBody = await request.text().catch(() => '');
        if (!rawBody || Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
          metric('catalog.import', 1, { outcome: 'payload_too_large' });
          return Response.json(
            { error: 'Lote excede o limite máximo permitido (2,5 MB).' },
            { status: 413, headers: NO_STORE }
          );
        }

        let body = null;
        try {
          body = JSON.parse(rawBody);
        } catch {
          body = null;
        }
        const rows = body?.rows;

        if (!Array.isArray(rows) || rows.length === 0) {
          metric('catalog.import', 1, { outcome: 'validation_error' });
          return Response.json(
            { error: 'Informe um lote válido de empresas para importar.' },
            { status: 400, headers: NO_STORE }
          );
        }

        if (rows.length > MAX_BATCH_ROWS) {
          metric('catalog.import', 1, { outcome: 'batch_too_large' });
          return Response.json(
            { error: `Cada lote pode conter no máximo ${MAX_BATCH_ROWS} linhas.` },
            { status: 413, headers: NO_STORE }
          );
        }

        const result = await upsertCatalogBatch({
          supabaseUrl: auth.supabaseUrl,
          rows,
          importedByUserId: auth.currentUser.id,
        });

        if (!result.ok) {
          metric('catalog.import', 1, { outcome: result.outcome });
          return Response.json(
            { error: result.error },
            { status: result.status, headers: NO_STORE }
          );
        }

        metric('catalog.import', 1, { outcome: 'success' });
        return Response.json(
          {
            ok: true,
            received: result.received,
            valid: result.valid,
            deduplicated: result.deduplicated,
            skipped: result.skipped,
            upserted: result.upserted,
          },
          { status: 200, headers: NO_STORE }
        );
      } catch {
        metric('catalog.import', 1, { outcome: 'error' });
        return Response.json(
          { error: 'Erro interno ao importar lote da base de empresas.' },
          { status: 500, headers: NO_STORE }
        );
      } finally {
        metric('catalog.import_duration_ms', performance.now() - startedAt);
      }
    }

    return Response.json(
      { error: 'Método não permitido.' },
      { status: 405, headers: NO_STORE }
    );
  },
};
