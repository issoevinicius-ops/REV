import { metric } from '@vercel/functions';
import { authenticateRequest, buildUserHeaders, hasModuleAccess } from '../../_lib/auth.js';
import {
  attachTicketUsers,
  buildUsersMap,
  NO_STORE,
  parsePositiveId,
  parseProspectIdFromRequest,
  TICKET_SELECT,
} from '../../_lib/prospects.js';

const VALID_STATUSES = new Set(['monitoring', 'closed']);

function parseTicketUrl(raw) {
  if (typeof raw !== 'string') return { error: 'Informe um link válido do ticket (https://...).' };
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500 || /\s/.test(trimmed)) {
    return { error: 'Informe um link válido do ticket (até 500 caracteres, sem espaços).' };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { error: 'Link do ticket inválido. Cole a URL completa começando com https://.' };
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname) {
    return { error: 'O link do ticket deve começar com https://.' };
  }

  const normalizedUrl = parsed.href;
  const targetSegment = (parsed.hash || parsed.pathname || '')
    .split('/')
    .filter(Boolean)
    .pop();
  const numericMatch = targetSegment ? targetSegment.match(/([0-9]{1,30})$/) : null;
  const derivedNumber = numericMatch ? numericMatch[1] : null;

  return { url: normalizedUrl, derivedNumber };
}

function normalizeOptionalNote(value) {
  if (value === undefined) return { provided: false, value: null };
  if (value === null) return { provided: true, value: null };
  if (typeof value !== 'string') {
    return { error: 'Formato inválido para observação do ticket.' };
  }
  const trimmed = value.trim();
  if (!trimmed) return { provided: true, value: null };
  if (trimmed.length > 280) {
    return { error: 'A observação do ticket deve ter no máximo 280 caracteres.' };
  }
  return { provided: true, value: trimmed };
}

export default {
  async fetch(request) {
    const startedAt = performance.now();
    const method = request.method.toUpperCase();
    const operationMap = {
      POST: 'ticket_create',
      PATCH: 'ticket_update',
      DELETE: 'ticket_delete',
    };
    const operation = operationMap[method] || 'other';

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

      const prospectId = parseProspectIdFromRequest(request);
      if (!prospectId) {
        metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
        return Response.json(
          { error: 'ID de prospecção inválido.' },
          { status: 400, headers: NO_STORE }
        );
      }

      const { supabaseUrl, supabaseKey, accessToken, currentUser, users } = auth;
      const usersMap = buildUsersMap(users);

      if (method === 'POST') {
        const body = await request.json().catch(() => null);
        const urlCheck = parseTicketUrl(body?.ticket_url);

        if (urlCheck.error) {
          metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: urlCheck.error },
            { status: 400, headers: NO_STORE }
          );
        }

        const noteCheck = normalizeOptionalNote(body?.note);
        if (noteCheck.error) {
          metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: noteCheck.error },
            { status: 400, headers: NO_STORE }
          );
        }

        const insertPayload = {
          prospect_id: prospectId,
          ticket_url: urlCheck.url,
          ticket_number: urlCheck.derivedNumber,
          status: 'monitoring',
          note: noteCheck.value,
          created_by_user_id: currentUser.id,
        };

        const insertRes = await fetch(
          `${supabaseUrl}/rest/v1/prospect_tickets?select=${TICKET_SELECT}`,
          {
            method: 'POST',
            headers: buildUserHeaders(supabaseKey, accessToken, {
              'Content-Type': 'application/json',
              Prefer: 'return=representation',
            }),
            body: JSON.stringify(insertPayload),
            signal: AbortSignal.timeout(10_000),
          }
        );

        if (!insertRes.ok) {
          const errBody = await insertRes.json().catch(() => ({}));
          if (errBody?.code === '23505') {
            metric('prospects.operations', 1, { operation, outcome: 'conflict' });
            return Response.json(
              { error: 'Este link de ticket já está vinculado a esta prospecção.' },
              { status: 409, headers: NO_STORE }
            );
          }
          if (errBody?.code === '23503') {
            metric('prospects.operations', 1, { operation, outcome: 'not_found' });
            return Response.json(
              { error: 'Prospecção não encontrada.' },
              { status: 404, headers: NO_STORE }
            );
          }

          metric('prospects.operations', 1, { operation, outcome: 'error' });
          return Response.json(
            { error: 'Não foi possível adicionar o ticket.' },
            { status: insertRes.status, headers: NO_STORE }
          );
        }

        const rows = await insertRes.json().catch(() => []);
        const ticket = attachTicketUsers(rows[0] || insertPayload, usersMap);

        metric('prospects.operations', 1, { operation, outcome: 'success' });
        return Response.json({ ticket }, { status: 201, headers: NO_STORE });
      }

      if (method === 'PATCH') {
        const body = await request.json().catch(() => null);
        const ticketId = parsePositiveId(body?.ticket_id);
        if (!ticketId) {
          metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: 'ID do ticket inválido.' },
            { status: 400, headers: NO_STORE }
          );
        }

        const patch = {};
        if (body?.status !== undefined) {
          const nextStatus = typeof body.status === 'string' ? body.status.trim() : '';
          if (!VALID_STATUSES.has(nextStatus)) {
            metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
            return Response.json(
              { error: 'Status inválido. Use "monitoring" ou "closed".' },
              { status: 400, headers: NO_STORE }
            );
          }
          patch.status = nextStatus;
          if (nextStatus === 'closed') {
            patch.closed_at = new Date().toISOString();
            patch.closed_by_user_id = currentUser.id;
          } else {
            patch.closed_at = null;
            patch.closed_by_user_id = null;
          }
        }

        const noteCheck = normalizeOptionalNote(body?.note);
        if (noteCheck.error) {
          metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: noteCheck.error },
            { status: 400, headers: NO_STORE }
          );
        }
        if (noteCheck.provided) {
          patch.note = noteCheck.value;
        }

        if (Object.keys(patch).length === 0) {
          metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: 'Nenhuma alteração enviada.' },
            { status: 400, headers: NO_STORE }
          );
        }

        const updateRes = await fetch(
          `${supabaseUrl}/rest/v1/prospect_tickets?id=eq.${ticketId}&prospect_id=eq.${prospectId}&select=${TICKET_SELECT}`,
          {
            method: 'PATCH',
            headers: buildUserHeaders(supabaseKey, accessToken, {
              'Content-Type': 'application/json',
              Prefer: 'return=representation',
            }),
            body: JSON.stringify(patch),
            signal: AbortSignal.timeout(10_000),
          }
        );

        if (!updateRes.ok) {
          metric('prospects.operations', 1, { operation, outcome: 'error' });
          return Response.json(
            { error: 'Não foi possível atualizar o ticket.' },
            { status: updateRes.status, headers: NO_STORE }
          );
        }

        const rows = await updateRes.json().catch(() => []);
        if (!Array.isArray(rows) || rows.length === 0) {
          metric('prospects.operations', 1, { operation, outcome: 'not_found' });
          return Response.json(
            { error: 'Ticket não encontrado.' },
            { status: 404, headers: NO_STORE }
          );
        }

        const ticket = attachTicketUsers(rows[0], usersMap);
        metric('prospects.operations', 1, { operation, outcome: 'success' });
        return Response.json({ ticket }, { status: 200, headers: NO_STORE });
      }

      if (method === 'DELETE') {
        const url = new URL(request.url);
        const body = await request.json().catch(() => null);
        const ticketId = parsePositiveId(url.searchParams.get('ticketId') || body?.ticket_id);

        if (!ticketId) {
          metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: 'ID do ticket inválido.' },
            { status: 400, headers: NO_STORE }
          );
        }

        const delRes = await fetch(
          `${supabaseUrl}/rest/v1/prospect_tickets?id=eq.${ticketId}&prospect_id=eq.${prospectId}`,
          {
            method: 'DELETE',
            headers: buildUserHeaders(supabaseKey, accessToken, {
              Prefer: 'return=representation',
            }),
            signal: AbortSignal.timeout(10_000),
          }
        );

        if (!delRes.ok) {
          metric('prospects.operations', 1, { operation, outcome: 'error' });
          return Response.json(
            { error: 'Não foi possível remover o ticket.' },
            { status: delRes.status, headers: NO_STORE }
          );
        }

        const deleted = await delRes.json().catch(() => []);
        if (!Array.isArray(deleted) || deleted.length === 0) {
          metric('prospects.operations', 1, { operation, outcome: 'not_found' });
          return Response.json(
            { error: 'Ticket não encontrado.' },
            { status: 404, headers: NO_STORE }
          );
        }

        metric('prospects.operations', 1, { operation, outcome: 'success' });
        return Response.json({ ok: true, id: ticketId }, { status: 200, headers: NO_STORE });
      }

      return Response.json(
        { error: 'Método não permitido.' },
        { status: 405, headers: NO_STORE }
      );
    } catch {
      metric('prospects.operations', 1, { operation, outcome: 'error' });
      return Response.json(
        { error: 'Erro interno ao processar o ticket.' },
        { status: 500, headers: NO_STORE }
      );
    } finally {
      metric('prospects.duration_ms', Math.round(performance.now() - startedAt), {
        operation,
      });
    }
  },
};
