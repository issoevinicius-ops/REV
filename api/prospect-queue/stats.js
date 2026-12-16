import { metric } from '@vercel/functions';
import { authenticateRequest, hasModuleAccess } from '../_lib/auth.js';
import { getProspectQueueStats } from '../_lib/prospect-queue.js';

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
        metric('prospect_queue.stats', 1, { outcome: auth.outcome });
        return Response.json(
          { error: auth.error },
          { status: auth.status, headers: NO_STORE }
        );
      }

      const canRead =
        hasModuleAccess(auth.currentUser, 'settings') ||
        hasModuleAccess(auth.currentUser, 'prospects');

      if (!canRead) {
        metric('prospect_queue.stats', 1, { outcome: 'forbidden' });
        return Response.json(
          { error: 'Você não tem permissão para consultar a lista de prospecção.' },
          { status: 403, headers: NO_STORE }
        );
      }

      const result = await getProspectQueueStats({ supabaseUrl: auth.supabaseUrl });
      if (!result.ok) {
        metric('prospect_queue.stats', 1, { outcome: result.outcome });
        return Response.json(
          { error: result.error },
          { status: result.status, headers: NO_STORE }
        );
      }

      metric('prospect_queue.stats', 1, { outcome: 'success' });
      return Response.json(
        {
          pending_count: result.pending_count,
          pulled_count: result.pulled_count,
          last_imported_at: result.last_imported_at,
        },
        { status: 200, headers: NO_STORE }
      );
    } catch {
      metric('prospect_queue.stats', 1, { outcome: 'error' });
      return Response.json(
        { error: 'Erro interno ao consultar status da lista de prospecção.' },
        { status: 500, headers: NO_STORE }
      );
    } finally {
      metric('prospect_queue.stats_duration_ms', performance.now() - startedAt);
    }
  },
};
