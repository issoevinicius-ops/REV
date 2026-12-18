import { metric } from '@vercel/functions';
import { authenticateRequest, buildUserHeaders, hasModuleAccess } from '../_lib/auth.js';
import {
  attachContactUsers,
  attachInteractionUsers,
  attachPhoneVerificationUsers,
  attachTicketUsers,
  attachUsers,
  buildUsersMap,
  CONTACT_SELECT,
  INTERACTION_SELECT,
  NO_STORE,
  parseNotes,
  parseOwnerId,
  parseProspectIdFromRequest,
  PHONE_VERIFICATION_SELECT,
  PROSPECT_SELECT,
  TICKET_SELECT,
} from '../_lib/prospects.js';

export default {
  async fetch(request) {
    const startedAt = performance.now();
    const method = request.method.toUpperCase();
    const operation = method === 'GET' ? 'detail' : method === 'PATCH' ? 'update' : 'other';

    try {
      const auth = await authenticateRequest(request);
      if (!auth.ok) {
        metric('prospects.operations', 1, { operation, outcome: auth.outcome });
        return Response.json(
          { error: auth.error },
          { status: auth.status, headers: NO_STORE }
        );
      }

      if (!hasModuleAccess(auth.currentUser, 'prospects')) {
        metric('prospects.operations', 1, { operation, outcome: 'forbidden' });
        return Response.json(
          { error: 'Você não tem permissão para acessar o módulo Prospecção.' },
          { status: 403, headers: NO_STORE }
        );
      }

      const id = parseProspectIdFromRequest(request);
      if (!id) {
        metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
        return Response.json(
          { error: 'ID de prospecção inválido.' },
          { status: 400, headers: NO_STORE }
        );
      }

      const { supabaseUrl, supabaseKey, accessToken, users } = auth;
      const usersMap = buildUsersMap(users);

      if (method === 'GET') {
        const selectExpr = [
          PROSPECT_SELECT,
          `contacts:prospect_contacts(${CONTACT_SELECT})`,
          `interactions:prospect_interactions(${INTERACTION_SELECT})`,
          `tickets:prospect_tickets(${TICKET_SELECT})`,
          `phone_verifications:prospect_phone_verifications(${PHONE_VERIFICATION_SELECT})`,
        ].join(',');

        const queryUrl =
          `${supabaseUrl}/rest/v1/prospects?id=eq.${id}` +
          `&select=${selectExpr}` +
          `&contacts.order=created_at.desc,id.desc` +
          `&interactions.order=created_at.desc,id.desc` +
          `&tickets.order=status.desc,created_at.desc,id.desc` +
          `&phone_verifications.order=verified_at.desc,id.desc` +
          `&limit=1`;

        const res = await fetch(queryUrl, {
          method: 'GET',
          headers: buildUserHeaders(supabaseKey, accessToken),
          signal: AbortSignal.timeout(10_000),
        });

        if (!res.ok) {
          metric('prospects.operations', 1, { operation, outcome: 'error' });
          return Response.json(
            { error: 'Não foi possível carregar os detalhes da prospecção.' },
            { status: res.status, headers: NO_STORE }
          );
        }

        const rows = await res.json().catch(() => []);
        if (!Array.isArray(rows) || rows.length === 0) {
          metric('prospects.operations', 1, { operation, outcome: 'not_found' });
          return Response.json(
            { error: 'Prospecção não encontrada.' },
            { status: 404, headers: NO_STORE }
          );
        }

        const raw = rows[0];
        const rawContacts = Array.isArray(raw.contacts) ? raw.contacts : [];
        const rawInteractions = Array.isArray(raw.interactions) ? raw.interactions : [];
        const rawTickets = Array.isArray(raw.tickets) ? raw.tickets : [];
        const rawVerifications = Array.isArray(raw.phone_verifications)
          ? raw.phone_verifications
          : [];
        const {
          contacts: _c,
          interactions: _i,
          tickets: _t,
          phone_verifications: _pv,
          ...prospectRow
        } = raw;

        const prospect = attachUsers(prospectRow, usersMap);
        const contacts = rawContacts.map((c) => attachContactUsers(c, usersMap));
        const interactions = rawInteractions.map((item) => attachInteractionUsers(item, usersMap));
        const tickets = rawTickets.map((t) => attachTicketUsers(t, usersMap));
        const phone_verifications = rawVerifications.map((pv) =>
          attachPhoneVerificationUsers(pv, usersMap)
        );

        metric('prospects.operations', 1, { operation, outcome: 'success' });
        return Response.json(
          { prospect, contacts, interactions, tickets, phone_verifications },
          { status: 200, headers: NO_STORE }
        );
      }

      if (method === 'PATCH') {
        const body = await request.json().catch(() => null);

        const notesCheck = parseNotes(body?.notes);
        if (notesCheck.error) {
          metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: notesCheck.error },
            { status: 400, headers: NO_STORE }
          );
        }

        const ownerCheck = parseOwnerId(body?.owner_user_id, usersMap, { allowNull: true });
        if (ownerCheck.error) {
          metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: ownerCheck.error },
            { status: 400, headers: NO_STORE }
          );
        }

        const patchData = {};
        if (notesCheck.provided) patchData.notes = notesCheck.value;
        if (ownerCheck.provided) patchData.owner_user_id = ownerCheck.value;

        if (Object.keys(patchData).length === 0) {
          metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: 'Nenhuma alteração válida enviada.' },
            { status: 400, headers: NO_STORE }
          );
        }

        const patchRes = await fetch(
          `${supabaseUrl}/rest/v1/prospects?id=eq.${id}&select=${PROSPECT_SELECT}`,
          {
            method: 'PATCH',
            headers: buildUserHeaders(supabaseKey, accessToken, {
              'Content-Type': 'application/json',
              Prefer: 'return=representation',
            }),
            body: JSON.stringify(patchData),
            signal: AbortSignal.timeout(10_000),
          }
        );

        if (!patchRes.ok) {
          metric('prospects.operations', 1, { operation, outcome: 'error' });
          return Response.json(
            { error: 'Não foi possível atualizar a prospecção.' },
            { status: patchRes.status, headers: NO_STORE }
          );
        }

        const updatedRows = await patchRes.json().catch(() => []);
        if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
          metric('prospects.operations', 1, { operation, outcome: 'not_found' });
          return Response.json(
            { error: 'Prospecção não encontrada.' },
            { status: 404, headers: NO_STORE }
          );
        }

        const updated = attachUsers(updatedRows[0], usersMap);
        metric('prospects.operations', 1, { operation, outcome: 'success' });
        return Response.json({ prospect: updated }, { status: 200, headers: NO_STORE });
      }

      return Response.json(
        { error: 'Método não permitido.' },
        { status: 405, headers: NO_STORE }
      );
    } catch {
      metric('prospects.operations', 1, { operation, outcome: 'error' });
      return Response.json(
        { error: 'Erro interno ao processar prospecção.' },
        { status: 500, headers: NO_STORE }
      );
    } finally {
      metric('prospects.duration_ms', performance.now() - startedAt, { operation });
    }
  },
};
