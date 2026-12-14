import { metric } from '@vercel/functions';
import { authenticateRequest } from './_lib/auth.js';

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
        metric('auth.session', 1, { outcome: auth.outcome });
        return Response.json(
          { error: auth.error },
          { status: auth.status, headers: NO_STORE }
        );
      }

      const includeUsers =
        new URL(request.url).searchParams.get('include') === 'users';

      metric('auth.session', 1, { outcome: 'success' });
      return Response.json(
        includeUsers
          ? { user: auth.currentUser, users: auth.users }
          : { user: auth.currentUser },
        { status: 200, headers: NO_STORE }
      );
    } catch {
      metric('auth.session', 1, { outcome: 'error' });
      return Response.json(
        { error: 'Erro ao validar sessão.' },
        { status: 500, headers: NO_STORE }
      );
    } finally {
      metric('auth.session_duration_ms', performance.now() - startedAt);
    }
  },
};
