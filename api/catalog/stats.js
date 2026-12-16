import { metric } from '@vercel/functions';
import { authenticateRequest, hasModuleAccess } from '../_lib/auth.js';
import { getCatalogStats } from '../_lib/catalog.js';

const NO_STORE = { 'Cache-Control': 'no-store' };

export default {
  async fetch(request) {
    const startedAt = performance.now();

    if (request.method.toUpperCase() !== 'GET') {
      return Response.json(
        { error: 'Método não permitido.' },
        { status: 405, headers: NO_STORE }
      );
    }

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

      const stats = await getCatalogStats({ supabaseUrl: auth.supabaseUrl });
      if (!stats.ok) {
        metric('catalog.stats', 1, { outcome: stats.outcome });
        return Response.json(
          { error: stats.error },
          { status: stats.status, headers: NO_STORE }
        );
      }

      metric('catalog.stats', 1, { outcome: 'success' });
      return Response.json(
        {
          total_companies: stats.total_companies,
          last_updated_at: stats.last_updated_at,
        },
        { status: 200, headers: NO_STORE }
      );
    } catch {
      metric('catalog.stats', 1, { outcome: 'error' });
      return Response.json(
        { error: 'Erro interno ao consultar o status da base de empresas.' },
        { status: 500, headers: NO_STORE }
      );
    } finally {
      metric('catalog.stats_duration_ms', performance.now() - startedAt);
    }
  },
};
