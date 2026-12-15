import { metric } from '@vercel/functions';
import { authenticateRequest, buildUserHeaders, hasModuleAccess } from '../_lib/auth.js';
import {
  attachContactUsers,
  attachInteractionUsers,
  attachUsers,
  buildUsersMap,
  CONTACT_SELECT,
  INTERACTION_SELECT,
  NO_STORE,
  OPPORTUNITY_SELECT,
  parseNotes,
  parseOpportunityIdFromRequest,
  parseOwnerId,
} from '../_lib/opportunities.js';

export default {
  async fetch(request) {
    const startedAt = performance.now();
    const method = request.method.toUpperCase();
    const operation = method === 'GET' ? 'detail' : method === 'PATCH' ? 'update' : 'other';

    try {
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

      const id = parseOpportunityIdFromRequest(request);
      if (!id) {
        metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
        return Response.json(
          { error: 'ID de oportunidade inválido.' },
          { status: 400, headers: NO_STORE }
        );
      }

      const { supabaseUrl, supabaseKey, accessToken, users } = auth;
      const usersMap = buildUsersMap(users);

      if (method === 'GET') {
        const selectExpr = [
          OPPORTUNITY_SELECT,
          `contacts:opportunity_contacts(${CONTACT_SELECT})`,
          `interactions:opportunity_interactions(${INTERACTION_SELECT})`,
        ].join(',');

        const queryUrl =
          `${supabaseUrl}/rest/v1/opportunities?id=eq.${id}` +
          `&select=${selectExpr}` +
          `&contacts.order=created_at.desc,id.desc` +
          `&interactions.order=created_at.desc,id.desc` +
          `&limit=1`;

        const res = await fetch(queryUrl, {
          method: 'GET',
          headers: buildUserHeaders(supabaseKey, accessToken),
        });

        if (!res.ok) {
          metric('opportunities.operations', 1, { operation, outcome: 'error' });
          return Response.json(
            { error: 'Não foi possível carregar os detalhes da oportunidade.' },
            { status: res.status, headers: NO_STORE }
          );
        }

        const rows = await res.json().catch(() => []);
        if (!Array.isArray(rows) || rows.length === 0) {
          metric('opportunities.operations', 1, { operation, outcome: 'not_found' });
          return Response.json(
            { error: 'Oportunidade não encontrada.' },
            { status: 404, headers: NO_STORE }
          );
        }

        const raw = rows[0];
        const rawContacts = Array.isArray(raw.contacts) ? raw.contacts : [];
        const rawInteractions = Array.isArray(raw.interactions) ? raw.interactions : [];
        const { contacts: _c, interactions: _i, ...oppRow } = raw;

        const opportunity = attachUsers(oppRow, usersMap);
        const contacts = rawContacts.map((c) => attachContactUsers(c, usersMap));
        const interactions = rawInteractions.map((item) => attachInteractionUsers(item, usersMap));

        metric('opportunities.operations', 1, { operation, outcome: 'success' });
        return Response.json(
          { opportunity, contacts, interactions },
          { status: 200, headers: NO_STORE }
        );
      }

      if (method === 'PATCH') {
        const body = await request.json().catch(() => null);

        const notesCheck = parseNotes(body?.notes);
        if (notesCheck.error) {
          metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: notesCheck.error },
            { status: 400, headers: NO_STORE }
          );
        }

        const ownerCheck = parseOwnerId(body?.owner_user_id, usersMap, { allowNull: true });
        if (ownerCheck.error) {
          metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: ownerCheck.error },
            { status: 400, headers: NO_STORE }
          );
        }

        const patchData = {};
        if (notesCheck.provided) patchData.notes = notesCheck.value;
        if (ownerCheck.provided) patchData.owner_user_id = ownerCheck.value;

        if (Object.keys(patchData).length === 0) {
          metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: 'Nenhuma alteração válida enviada.' },
            { status: 400, headers: NO_STORE }
          );
        }

        const patchRes = await fetch(
          `${supabaseUrl}/rest/v1/opportunities?id=eq.${id}&select=${OPPORTUNITY_SELECT}`,
          {
            method: 'PATCH',
            headers: buildUserHeaders(supabaseKey, accessToken, {
              'Content-Type': 'application/json',
              Prefer: 'return=representation',
            }),
            body: JSON.stringify(patchData),
          }
        );

        if (!patchRes.ok) {
          metric('opportunities.operations', 1, { operation, outcome: 'error' });
          return Response.json(
            { error: 'Não foi possível atualizar a oportunidade.' },
            { status: patchRes.status, headers: NO_STORE }
          );
        }

        const updatedRows = await patchRes.json().catch(() => []);
        if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
          metric('opportunities.operations', 1, { operation, outcome: 'not_found' });
          return Response.json(
            { error: 'Oportunidade não encontrada.' },
            { status: 404, headers: NO_STORE }
          );
        }

        const updated = attachUsers(updatedRows[0], usersMap);
        metric('opportunities.operations', 1, { operation, outcome: 'success' });
        return Response.json({ opportunity: updated }, { status: 200, headers: NO_STORE });
      }

      return Response.json(
        { error: 'Método não permitido.' },
        { status: 405, headers: NO_STORE }
      );
    } catch {
      metric('opportunities.operations', 1, { operation, outcome: 'error' });
      return Response.json(
        { error: 'Erro interno ao processar oportunidade.' },
        { status: 500, headers: NO_STORE }
      );
    } finally {
      metric('opportunities.duration_ms', performance.now() - startedAt, { operation });
    }
  },
};
