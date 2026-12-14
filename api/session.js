import { metric } from '@vercel/functions';
import { authenticateRequest } from './_lib/auth.js';

export default {
  async fetch(request) {
    const startedAt = performance.now();
    const method = request.method.toUpperCase();

    if (method !== 'GET') {
      return Response.json(
        { error: 'Método não permitido.' },
        { status: 405, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    try {
      const auth = await authenticateRequest(request);
      if (!auth.ok) {
        metric('auth.session', 1, { outcome: auth.outcome });
        return Response.json(
          { error: auth.error },
          { status: auth.status, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      metric('auth.session', 1, { outcome: 'success' });
      return Response.json(
        { user: auth.currentUser },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    } catch {
      metric('auth.session', 1, { outcome: 'error' });
      return Response.json(
        { error: 'Erro ao validar sessão.' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    } finally {
      metric('auth.session_duration_ms', performance.now() - startedAt);
    }
  },
};
