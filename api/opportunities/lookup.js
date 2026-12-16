import { metric } from '@vercel/functions';
import { authenticateRequest, buildUserHeaders, hasModuleAccess } from '../_lib/auth.js';
import { lookupCompaniesInCatalog, onlyDigits } from '../_lib/catalog.js';

const NO_STORE = { 'Cache-Control': 'no-store' };

export default {
  async fetch(request) {
    const startedAt = performance.now();
    const method = request.method.toUpperCase();

    if (method !== 'GET') {
      return Response.json(
        { error: 'Método não permitido.' },
        { status: 405, headers: NO_STORE }
      );
    }

    try {
      const auth = await authenticateRequest(request);
      if (!auth.ok) {
        metric('opportunities.lookup', 1, { outcome: auth.outcome });
        return Response.json(
          { error: auth.error },
          { status: auth.status, headers: NO_STORE }
        );
      }

      if (!hasModuleAccess(auth.currentUser, 'opportunities')) {
        metric('opportunities.lookup', 1, { outcome: 'forbidden' });
        return Response.json(
          { error: 'Você não tem permissão para acessar o módulo Oportunidades.' },
          { status: 403, headers: NO_STORE }
        );
      }

      const url = new URL(request.url);
      const rawQuery = (url.searchParams.get('q') || '').trim();
      const explicitMode = (url.searchParams.get('by') || '').trim().toLowerCase();
      const digits = onlyDigits(rawQuery);

      if (!digits || digits.length < 1 || digits.length > 20) {
        metric('opportunities.lookup', 1, { outcome: 'validation_error' });
        return Response.json(
          { error: 'Informe um ID de empresa ou CNPJ válido para buscar.' },
          { status: 400, headers: NO_STORE }
        );
      }

      const mode =
        explicitMode === 'id' || explicitMode === 'cnpj'
          ? explicitMode
          : digits.length === 14
            ? 'cnpj'
            : 'id';

      const lookup = await lookupCompaniesInCatalog({
        supabaseUrl: auth.supabaseUrl,
        mode,
        query: digits,
      });
      if (!lookup.ok) {
        metric('opportunities.lookup', 1, { outcome: lookup.outcome });
        return Response.json(
          { error: lookup.error },
          { status: lookup.status, headers: NO_STORE }
        );
      }

      const results = lookup.results;
      if (results.length === 0) {
        metric('opportunities.lookup', 1, { outcome: 'not_found', mode });
        return Response.json(
          { query: digits, mode, results: [] },
          { status: 200, headers: NO_STORE }
        );
      }

      // Check in a single lightweight PostgREST query which empresa_id_digits are already imported
      const idList = [...new Set(results.map((r) => r.empresa_id_digits))];
      const existingByEmpresaId = new Map();

      if (idList.length > 0) {
        const filter = encodeURIComponent(`(${idList.join(',')})`);
        const checkRes = await fetch(
          `${auth.supabaseUrl}/rest/v1/opportunities?select=id,empresa_id_digits,owner_user_id,created_at&empresa_id_digits=in.${filter}`,
          {
            method: 'GET',
            headers: buildUserHeaders(auth.supabaseKey, auth.accessToken),
            signal: AbortSignal.timeout(10_000),
          }
        );

        if (checkRes.ok) {
          const existingRows = await checkRes.json().catch(() => []);
          if (Array.isArray(existingRows)) {
            for (const row of existingRows) {
              existingByEmpresaId.set(row.empresa_id_digits, row);
            }
          }
        }
      }

      const enriched = results.map((company) => {
        const existing = existingByEmpresaId.get(company.empresa_id_digits) || null;
        return {
          ...company,
          already_imported: Boolean(existing),
          opportunity_id: existing ? existing.id : null,
        };
      });

      metric('opportunities.lookup', 1, { outcome: 'hit', mode });
      return Response.json(
        { query: digits, mode, results: enriched },
        { status: 200, headers: NO_STORE }
      );
    } catch {
      metric('opportunities.lookup', 1, { outcome: 'error' });
      return Response.json(
        { error: 'Erro interno ao consultar a base de empresas.' },
        { status: 500, headers: NO_STORE }
      );
    } finally {
      metric('opportunities.lookup_duration_ms', performance.now() - startedAt);
    }
  },
};
