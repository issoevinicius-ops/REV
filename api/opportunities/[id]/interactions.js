import { metric } from '@vercel/functions';
import { authenticateRequest, buildUserHeaders, hasModuleAccess } from '../../_lib/auth.js';
import {
  attachInteractionUsers,
  buildUsersMap,
  INTERACTION_SELECT,
  MANUAL_EVENT_TYPES,
  NO_STORE,
  parseOpportunityIdFromRequest,
} from '../../_lib/opportunities.js';

export default {
  async fetch(request) {
    const startedAt = performance.now();
    const method = request.method.toUpperCase();
    const operation = method === 'POST' ? 'interaction_create' : 'other';

    try {
      if (method !== 'POST') {
        return Response.json(
          { error: 'Método não permitido.' },
          { status: 405, headers: NO_STORE }
        );
      }

      const auth = await authenticateRequest(request);
      if (!auth.ok) {
        metric('opportunities.operations', 1, { operation, outcome: auth.outcome });
        return Response.json(
          { error: auth.error },
          { status: auth.status, headers: NO_STORE }
        );
      }

      if (!hasModuleAccess(auth.currentUser, 'opportunities')) {
        metric('opportunities.operations', 1, { operation, outcome: 'forbidden' });
        return Response.json(
          { error: 'Você não tem permissão para acessar o módulo Oportunidades.' },
          { status: 403, headers: NO_STORE }
        );
      }

      const opportunityId = parseOpportunityIdFromRequest(request);
      if (!opportunityId) {
        metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
        return Response.json(
          { error: 'ID de oportunidade inválido.' },
          { status: 400, headers: NO_STORE }
        );
      }

      const body = await request.json().catch(() => null);
      const eventType = typeof body?.event_type === 'string' ? body.event_type.trim() : '';
      const description = typeof body?.description === 'string' ? body.description.trim() : '';

      if (!MANUAL_EVENT_TYPES.has(eventType)) {
        metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
        return Response.json(
          { error: 'Tipo de interação inválido.' },
          { status: 400, headers: NO_STORE }
        );
      }

      if (!description || description.length > 4000) {
        metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
        return Response.json(
          { error: 'Descreva a interação (até 4.000 caracteres).' },
          { status: 400, headers: NO_STORE }
        );
      }

      const { supabaseUrl, supabaseKey, accessToken, currentUser, users } = auth;
      const usersMap = buildUsersMap(users);

      const insertPayload = {
        opportunity_id: opportunityId,
        actor_user_id: currentUser.id,
        source: 'manual',
        event_type: eventType,
        description,
        metadata: {},
      };

      const insertRes = await fetch(
        `${supabaseUrl}/rest/v1/opportunity_interactions?select=${INTERACTION_SELECT}`,
        {
          method: 'POST',
          headers: buildUserHeaders(supabaseKey, accessToken, {
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
          }),
          body: JSON.stringify(insertPayload),
        }
      );

      if (!insertRes.ok) {
        const errBody = await insertRes.json().catch(() => ({}));
        if (errBody?.code === '23503') {
          metric('opportunities.operations', 1, { operation, outcome: 'not_found' });
          return Response.json(
            { error: 'Oportunidade não encontrada.' },
            { status: 404, headers: NO_STORE }
          );
        }

        metric('opportunities.operations', 1, { operation, outcome: 'error' });
        return Response.json(
          { error: 'Não foi possível registrar a interação.' },
          { status: insertRes.status, headers: NO_STORE }
        );
      }

      const rows = await insertRes.json().catch(() => []);
      const interaction = attachInteractionUsers(rows[0] || insertPayload, usersMap);

      metric('opportunities.operations', 1, { operation, outcome: 'success' });
      return Response.json({ interaction }, { status: 201, headers: NO_STORE });
    } catch {
      metric('opportunities.operations', 1, { operation, outcome: 'error' });
      return Response.json(
        { error: 'Erro interno ao registrar interação.' },
        { status: 500, headers: NO_STORE }
      );
    } finally {
      metric('opportunities.duration_ms', performance.now() - startedAt, { operation });
    }
  },
};
