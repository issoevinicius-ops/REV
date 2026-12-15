import { metric } from '@vercel/functions';
import { authenticateRequest, buildUserHeaders, hasModuleAccess } from '../../_lib/auth.js';
import {
  attachContactUsers,
  buildUsersMap,
  CONTACT_SELECT,
  NO_STORE,
  parseOpportunityIdFromRequest,
  parsePositiveId,
} from '../../_lib/opportunities.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeOptionalText(value, maxLen, fieldLabel) {
  if (value === undefined || value === null) return { value: null };
  if (typeof value !== 'string') {
    return { error: `Formato inválido para ${fieldLabel}.` };
  }
  const trimmed = value.trim();
  if (!trimmed) return { value: null };
  if (trimmed.length > maxLen) {
    return { error: `${fieldLabel} deve ter no máximo ${maxLen} caracteres.` };
  }
  return { value: trimmed };
}

export default {
  async fetch(request) {
    const startedAt = performance.now();
    const method = request.method.toUpperCase();
    const operation =
      method === 'POST' ? 'contact_create' : method === 'DELETE' ? 'contact_delete' : 'other';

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

      const opportunityId = parseOpportunityIdFromRequest(request);
      if (!opportunityId) {
        metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
        return Response.json(
          { error: 'ID de oportunidade inválido.' },
          { status: 400, headers: NO_STORE }
        );
      }

      const { supabaseUrl, supabaseKey, accessToken, currentUser, users } = auth;
      const usersMap = buildUsersMap(users);

      if (method === 'POST') {
        const body = await request.json().catch(() => null);
        const rawName = typeof body?.name === 'string' ? body.name.trim() : '';

        if (!rawName || rawName.length > 160) {
          metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: 'Informe o nome do contato (até 160 caracteres).' },
            { status: 400, headers: NO_STORE }
          );
        }

        const roleCheck = normalizeOptionalText(body?.role, 120, 'Cargo');
        if (roleCheck.error) {
          metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json({ error: roleCheck.error }, { status: 400, headers: NO_STORE });
        }

        const phoneCheck = normalizeOptionalText(body?.phone, 40, 'Telefone');
        if (phoneCheck.error) {
          metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json({ error: phoneCheck.error }, { status: 400, headers: NO_STORE });
        }

        const emailCheck = normalizeOptionalText(body?.email, 254, 'E-mail');
        if (emailCheck.error) {
          metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json({ error: emailCheck.error }, { status: 400, headers: NO_STORE });
        }
        if (emailCheck.value && !EMAIL_REGEX.test(emailCheck.value)) {
          metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json({ error: 'E-mail inválido.' }, { status: 400, headers: NO_STORE });
        }

        if (!phoneCheck.value && !emailCheck.value && !roleCheck.value) {
          // Still valid if user only knows name, or let's allow name + at least one info? Allowing name-only is fine.
        }

        const insertPayload = {
          opportunity_id: opportunityId,
          name: rawName,
          role: roleCheck.value,
          phone: phoneCheck.value,
          email: emailCheck.value ? emailCheck.value.toLowerCase() : null,
          created_by_user_id: currentUser.id,
        };

        const insertRes = await fetch(
          `${supabaseUrl}/rest/v1/opportunity_contacts?select=${CONTACT_SELECT}`,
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
            { error: 'Não foi possível salvar o contato.' },
            { status: insertRes.status, headers: NO_STORE }
          );
        }

        const rows = await insertRes.json().catch(() => []);
        const contact = attachContactUsers(rows[0] || insertPayload, usersMap);

        metric('opportunities.operations', 1, { operation, outcome: 'success' });
        return Response.json({ contact }, { status: 201, headers: NO_STORE });
      }

      if (method === 'DELETE') {
        const url = new URL(request.url);
        const body = await request.json().catch(() => null);
        const contactId = parsePositiveId(url.searchParams.get('contactId') || body?.contact_id);

        if (!contactId) {
          metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: 'ID do contato inválido.' },
            { status: 400, headers: NO_STORE }
          );
        }

        const delRes = await fetch(
          `${supabaseUrl}/rest/v1/opportunity_contacts?id=eq.${contactId}&opportunity_id=eq.${opportunityId}`,
          {
            method: 'DELETE',
            headers: buildUserHeaders(supabaseKey, accessToken, {
              Prefer: 'return=representation',
            }),
          }
        );

        if (!delRes.ok) {
          metric('opportunities.operations', 1, { operation, outcome: 'error' });
          return Response.json(
            { error: 'Não foi possível remover o contato.' },
            { status: delRes.status, headers: NO_STORE }
          );
        }

        const deletedRows = await delRes.json().catch(() => []);
        if (!Array.isArray(deletedRows) || deletedRows.length === 0) {
          metric('opportunities.operations', 1, { operation, outcome: 'not_found' });
          return Response.json(
            { error: 'Contato não encontrado.' },
            { status: 404, headers: NO_STORE }
          );
        }

        metric('opportunities.operations', 1, { operation, outcome: 'success' });
        return Response.json({ ok: true, id: contactId }, { status: 200, headers: NO_STORE });
      }

      return Response.json(
        { error: 'Método não permitido.' },
        { status: 405, headers: NO_STORE }
      );
    } catch {
      metric('opportunities.operations', 1, { operation, outcome: 'error' });
      return Response.json(
        { error: 'Erro interno ao processar contatos.' },
        { status: 500, headers: NO_STORE }
      );
    } finally {
      metric('opportunities.duration_ms', performance.now() - startedAt, { operation });
    }
  },
};
