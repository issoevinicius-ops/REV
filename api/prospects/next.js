import { metric } from '@vercel/functions';
import { authenticateRequest, hasModuleAccess } from '../_lib/auth.js';
import { buildUsersMap, NO_STORE } from '../_lib/prospects.js';
import { claimNextProspectFromQueue } from '../_lib/prospect-queue.js';

export default {
  async fetch(request) {
    const startedAt = performance.now();

    if (request.method.toUpperCase() !== 'POST') {
      return Response.json(
        { error: 'Método não permitido.' },
        { status: 405, headers: NO_STORE }
      );
    }

    try {
      const auth = await authenticateRequest(request);
      if (!auth.ok) {
        metric('prospects.claim_next', 1, { outcome: auth.outcome });
        return Response.json(
          { error: auth.error },
          { status: auth.status, headers: NO_STORE }
        );
      }

      if (!hasModuleAccess(auth.currentUser, 'prospects')) {
        metric('prospects.claim_next', 1, { outcome: 'forbidden' });
        return Response.json(
          { error: 'Você não tem permissão para acessar o módulo Prospecção.' },
          { status: 403, headers: NO_STORE }
        );
      }

      const usersMap = buildUsersMap(auth.users);
      const result = await claimNextProspectFromQueue({
        supabaseUrl: auth.supabaseUrl,
        userId: auth.currentUser.id,
        usersMap,
      });

      if (!result.ok) {
        metric('prospects.claim_next', 1, { outcome: result.outcome });
        return Response.json(
          { error: result.error },
          { status: result.status, headers: NO_STORE }
        );
      }

      if (result.empty) {
        metric('prospects.claim_next', 1, { outcome: 'empty' });
        return Response.json(
          { empty: true, prospect: null, pending_count: 0 },
          { status: 200, headers: NO_STORE }
        );
      }

      metric('prospects.claim_next', 1, { outcome: 'success' });
      return Response.json(
        {
          empty: false,
          prospect: result.prospect,
          pending_count: result.pending_count,
        },
        { status: 201, headers: NO_STORE }
      );
    } catch {
      metric('prospects.claim_next', 1, { outcome: 'error' });
      return Response.json(
        { error: 'Erro interno ao buscar próximo prospect.' },
        { status: 500, headers: NO_STORE }
      );
    } finally {
      metric('prospects.claim_next_duration_ms', performance.now() - startedAt);
    }
  },
};
