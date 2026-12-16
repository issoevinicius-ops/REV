import { metric } from '@vercel/functions';
import { authenticateRequest, hasModuleAccess } from '../_lib/auth.js';
import {
  buildGoToAuthUrl,
  disconnectUserGoTo,
  getUserGoToStatus,
} from '../_lib/goto.js';
import { NO_STORE } from '../_lib/prospects.js';

export default {
  async fetch(request) {
    const startedAt = performance.now();
    const method = request.method.toUpperCase();
    let outcome = 'error';

    try {
      if (method !== 'GET' && method !== 'POST' && method !== 'DELETE') {
        outcome = 'method_not_allowed';
        return Response.json(
          { error: 'Método não permitido.' },
          { status: 405, headers: NO_STORE }
        );
      }

      const auth = await authenticateRequest(request);
      if (!auth.ok) {
        outcome = auth.outcome;
        return Response.json(
          { error: auth.error },
          { status: auth.status, headers: NO_STORE }
        );
      }

      if (!hasModuleAccess(auth.currentUser, 'prospects')) {
        outcome = 'forbidden';
        return Response.json(
          { error: 'Você não tem permissão para acessar o módulo Prospecção.' },
          { status: 403, headers: NO_STORE }
        );
      }

      const userId = auth.currentUser.id;

      if (method === 'GET') {
        const status = await getUserGoToStatus(userId);
        outcome = 'success';
        return Response.json(status, { status: 200, headers: NO_STORE });
      }

      if (method === 'POST') {
        const { authUrl } = buildGoToAuthUrl({ request, userId });
        outcome = 'success';
        return Response.json({ authUrl }, { status: 200, headers: NO_STORE });
      }

      // DELETE
      const result = await disconnectUserGoTo(userId);
      outcome = 'success';
      return Response.json(result, { status: 200, headers: NO_STORE });
    } catch (err) {
      outcome = err?.code || 'error';
      const status =
        typeof err?.status === 'number' && err.status >= 400 && err.status < 600
          ? err.status
          : 500;
      const message =
        status >= 500
          ? err?.isSafeMessage && err?.message
            ? err.message
            : 'Erro interno na integração GoTo Connect.'
          : err?.message || 'Não foi possível processar a solicitação GoTo Connect.';

      return Response.json(
        { error: message, code: err?.code || null },
        { status, headers: NO_STORE }
      );
    } finally {
      metric('goto.oauth', 1, { method, outcome });
      metric('goto.oauth_duration_ms', performance.now() - startedAt, { method });
    }
  },
};
