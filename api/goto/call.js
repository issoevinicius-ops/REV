import { metric } from '@vercel/functions';
import { authenticateRequest, buildUserHeaders, hasModuleAccess } from '../_lib/auth.js';
import { initiateGoToCall, normalizeDialString } from '../_lib/goto.js';
import {
  attachInteractionUsers,
  buildUsersMap,
  INTERACTION_SELECT,
  NO_STORE,
  parsePositiveId,
} from '../_lib/prospects.js';

export default {
  async fetch(request) {
    const startedAt = performance.now();
    let outcome = 'error';

    try {
      if (request.method.toUpperCase() !== 'POST') {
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

      const body = await request.json().catch(() => null);
      const rawPhone = typeof body?.phone === 'string' ? body.phone.trim() : '';
      const contactName =
        typeof body?.contactName === 'string' ? body.contactName.trim().slice(0, 120) : '';
      const prospectId = parsePositiveId(body?.prospectId);

      if (!rawPhone || !normalizeDialString(rawPhone)) {
        outcome = 'validation_error';
        return Response.json(
          { error: 'Informe um número de telefone válido para discagem.' },
          { status: 400, headers: NO_STORE }
        );
      }

      const result = await initiateGoToCall({
        userId: auth.currentUser.id,
        phone: rawPhone,
      });

      let interaction = null;
      if (prospectId) {
        try {
          const { supabaseUrl, supabaseKey, accessToken, currentUser, users } = auth;
          const usersMap = buildUsersMap(users);
          const description = contactName
            ? `Ligação GoTo Connect iniciada para ${contactName} (${result.dialString}).`
            : `Ligação GoTo Connect iniciada para ${result.dialString}.`;

          const insertPayload = {
            prospect_id: prospectId,
            actor_user_id: currentUser.id,
            source: 'manual',
            event_type: 'call',
            description: description.slice(0, 4000),
            metadata: {
              provider: 'goto',
              dial_string: result.dialString,
              line_number: result.lineNumber || null,
              call_id: result.call?.id || result.call?.callId || null,
              contact_name: contactName || null,
            },
          };

          const insertRes = await fetch(
            `${supabaseUrl}/rest/v1/prospect_interactions?select=${INTERACTION_SELECT}`,
            {
              method: 'POST',
              headers: buildUserHeaders(supabaseKey, accessToken, {
                'Content-Type': 'application/json',
                Prefer: 'return=representation',
              }),
              body: JSON.stringify(insertPayload),
              signal: AbortSignal.timeout(8_000),
            }
          );

          if (insertRes.ok) {
            const rows = await insertRes.json().catch(() => []);
            if (rows[0]) {
              interaction = attachInteractionUsers(rows[0], usersMap);
            }
          }
        } catch {
          interaction = null;
        }
      }

      outcome = 'success';
      return Response.json(
        {
          ok: true,
          dialString: result.dialString,
          lineNumber: result.lineNumber,
          call: result.call,
          interaction,
        },
        { status: 200, headers: NO_STORE }
      );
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
            : 'Erro interno ao iniciar a ligação.'
          : err?.message || 'Não foi possível iniciar a ligação.';

      return Response.json(
        { error: message, code: err?.code || null },
        { status, headers: NO_STORE }
      );
    } finally {
      metric('goto.call', 1, { outcome });
      metric('goto.call_duration_ms', performance.now() - startedAt);
    }
  },
};
