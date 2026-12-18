import { metric } from '@vercel/functions';
import { authenticateRequest, buildUserHeaders, hasModuleAccess } from '../../_lib/auth.js';
import {
  attachPhoneVerificationUsers,
  buildUsersMap,
  NO_STORE,
  normalizePhoneDigits,
  parsePositiveId,
  parseProspectIdFromRequest,
  PHONE_VERIFICATION_SELECT,
} from '../../_lib/prospects.js';

const PHONE_DIGITS_REGEX = /^[0-9]{8,15}$/;
const VALID_STATUSES = new Set(['valid', 'invalid']);

export default {
  async fetch(request) {
    const startedAt = performance.now();
    const method = request.method.toUpperCase();
    const operation =
      method === 'PATCH' ? 'phone_status_upsert' : method === 'DELETE' ? 'phone_status_clear' : 'other';

    try {
      if (method !== 'PATCH' && method !== 'DELETE') {
        return Response.json(
          { error: 'Método não permitido.' },
          { status: 405, headers: NO_STORE }
        );
      }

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

      const url = new URL(request.url);
      const body = await request.json().catch(() => null);
      const rawPhone =
        method === 'DELETE'
          ? url.searchParams.get('phone') || body?.phone
          : body?.phone;
      const phoneDigits = normalizePhoneDigits(rawPhone);

      if (!PHONE_DIGITS_REGEX.test(phoneDigits)) {
        metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
        return Response.json(
          { error: 'Número de telefone inválido para verificação.' },
          { status: 400, headers: NO_STORE }
        );
      }

      const clearStatus = method === 'DELETE' || body?.status === null;

      if (clearStatus) {
        const delRes = await fetch(
          `${supabaseUrl}/rest/v1/prospect_phone_verifications?prospect_id=eq.${prospectId}&phone_digits=eq.${encodeURIComponent(phoneDigits)}`,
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
            { error: 'Não foi possível limpar a verificação do telefone.' },
            { status: delRes.status, headers: NO_STORE }
          );
        }

        metric('prospects.operations', 1, { operation, outcome: 'success' });
        return Response.json(
          { ok: true, prospect_id: prospectId, phone_digits: phoneDigits, status: null },
          { status: 200, headers: NO_STORE }
        );
      }

      const nextStatus = typeof body?.status === 'string' ? body.status.trim() : '';
      if (!VALID_STATUSES.has(nextStatus)) {
        metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
        return Response.json(
          { error: 'Status inválido. Use "valid" ou "invalid".' },
          { status: 400, headers: NO_STORE }
        );
      }

      const contactId =
        body?.contact_id !== undefined && body?.contact_id !== null
          ? parsePositiveId(body.contact_id)
          : null;
      if (body?.contact_id !== undefined && body?.contact_id !== null && !contactId) {
        metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
        return Response.json(
          { error: 'ID de contato inválido.' },
          { status: 400, headers: NO_STORE }
        );
      }

      // Verify prospect exists and phone belongs to the prospect or its contacts
      const checkRes = await fetch(
        `${supabaseUrl}/rest/v1/prospects?id=eq.${prospectId}&select=id,empresa_fone,empresa_celular,empresa_celular_inscricao,contacts:prospect_contacts(id,phone)&limit=1`,
        {
          method: 'GET',
          headers: buildUserHeaders(supabaseKey, accessToken),
          signal: AbortSignal.timeout(10_000),
        }
      );

      if (!checkRes.ok) {
        metric('prospects.operations', 1, { operation, outcome: 'error' });
        return Response.json(
          { error: 'Não foi possível validar o telefone na prospecção.' },
          { status: checkRes.status, headers: NO_STORE }
        );
      }

      const checkRows = await checkRes.json().catch(() => []);
      if (!Array.isArray(checkRows) || checkRows.length === 0) {
        metric('prospects.operations', 1, { operation, outcome: 'not_found' });
        return Response.json(
          { error: 'Prospecção não encontrada.' },
          { status: 404, headers: NO_STORE }
        );
      }

      const pRow = checkRows[0];
      const contacts = Array.isArray(pRow.contacts) ? pRow.contacts : [];
      const matchingContact = contacts.find(
        (c) => normalizePhoneDigits(c.phone) === phoneDigits
      );

      const importedPhones = [
        pRow.empresa_fone,
        pRow.empresa_celular,
        pRow.empresa_celular_inscricao,
      ].map(normalizePhoneDigits);

      if (!importedPhones.includes(phoneDigits) && !matchingContact) {
        metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
        return Response.json(
          { error: 'Este telefone não pertence a esta prospecção.' },
          { status: 400, headers: NO_STORE }
        );
      }

      const resolvedContactId = contactId
        ? contacts.some((c) => c.id === contactId)
          ? contactId
          : null
        : matchingContact?.id || null;

      if (contactId && !resolvedContactId) {
        metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
        return Response.json(
          { error: 'Contato não pertence a esta prospecção.' },
          { status: 400, headers: NO_STORE }
        );
      }

      const upsertPayload = {
        prospect_id: prospectId,
        phone_digits: phoneDigits,
        status: nextStatus,
        contact_id: resolvedContactId,
        verified_by_user_id: currentUser.id,
        verified_at: new Date().toISOString(),
      };

      const upsertRes = await fetch(
        `${supabaseUrl}/rest/v1/prospect_phone_verifications?on_conflict=prospect_id,phone_digits&select=${PHONE_VERIFICATION_SELECT}`,
        {
          method: 'POST',
          headers: buildUserHeaders(supabaseKey, accessToken, {
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates,return=representation',
          }),
          body: JSON.stringify(upsertPayload),
          signal: AbortSignal.timeout(10_000),
        }
      );

      if (!upsertRes.ok) {
        metric('prospects.operations', 1, { operation, outcome: 'error' });
        return Response.json(
          { error: 'Não foi possível salvar a verificação do telefone.' },
          { status: upsertRes.status, headers: NO_STORE }
        );
      }

      const rows = await upsertRes.json().catch(() => []);
      const verification = attachPhoneVerificationUsers(rows[0] || upsertPayload, usersMap);

      metric('prospects.operations', 1, { operation, outcome: 'success' });
      return Response.json({ verification }, { status: 200, headers: NO_STORE });
    } catch {
      metric('prospects.operations', 1, { operation, outcome: 'error' });
      return Response.json(
        { error: 'Erro interno ao verificar telefone.' },
        { status: 500, headers: NO_STORE }
      );
    } finally {
      metric('prospects.duration_ms', Math.round(performance.now() - startedAt), {
        operation,
      });
    }
  },
};
