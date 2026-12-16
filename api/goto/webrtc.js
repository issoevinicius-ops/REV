import { metric } from '@vercel/functions';
import { authenticateRequest, buildUserHeaders, hasModuleAccess } from '../_lib/auth.js';
import {
  createWebRtcCall,
  createWebRtcSession,
  hangupWebRtcCall,
  normalizeDialString,
} from '../_lib/goto.js';
import {
  attachInteractionUsers,
  buildUsersMap,
  INTERACTION_SELECT,
  NO_STORE,
  parsePositiveId,
} from '../_lib/prospects.js';

const ALLOWED_ACTIONS = new Set(['session', 'call', 'hangup', 'log']);

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  if (mins > 0) {
    return `${mins}m ${secs}s`;
  }
  return `${secs}s`;
}

export default {
  async fetch(request) {
    const startedAt = performance.now();
    let outcome = 'error';
    let metricAction = 'unknown';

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
      const rawAction = typeof body?.action === 'string' ? body.action.trim() : '';
      if (!ALLOWED_ACTIONS.has(rawAction)) {
        outcome = 'validation_error';
        return Response.json(
          { error: 'Ação WebRTC inválida.' },
          { status: 400, headers: NO_STORE }
        );
      }

      metricAction = rawAction;

      if (rawAction === 'session') {
        const session = await createWebRtcSession({
          userId: auth.currentUser.id,
          clientDeviceId: body?.deviceId,
        });
        outcome = 'success';
        return Response.json(session, { status: 200, headers: NO_STORE });
      }

      if (rawAction === 'call') {
        const callResult = await createWebRtcCall({
          userId: auth.currentUser.id,
          deviceId: body?.deviceId,
          organizationId: body?.organizationId,
          extensionNumber: body?.extensionNumber,
          channelId: body?.channelId,
          phone: body?.phone,
          sdp: body?.sdp,
        });
        outcome = 'success';
        return Response.json(callResult, { status: 201, headers: NO_STORE });
      }

      if (rawAction === 'hangup') {
        const hangupResult = await hangupWebRtcCall({
          userId: auth.currentUser.id,
          callId: body?.callId,
        });
        outcome = 'success';
        return Response.json(hangupResult, { status: 200, headers: NO_STORE });
      }

      // action === 'log'
      const prospectId = parsePositiveId(body?.prospectId);
      if (
        body?.prospectId !== undefined &&
        body?.prospectId !== null &&
        body?.prospectId !== '' &&
        !prospectId
      ) {
        outcome = 'validation_error';
        return Response.json(
          { error: 'ID de prospect inválido.' },
          { status: 400, headers: NO_STORE }
        );
      }

      let interaction = null;

      if (prospectId) {
        const rawPhone = typeof body?.phone === 'string' ? body.phone.trim().slice(0, 64) : '';
        const dialString =
          (typeof body?.dialString === 'string' && body.dialString.trim().slice(0, 64)) ||
          normalizeDialString(rawPhone) ||
          null;
        const callId =
          typeof body?.callId === 'string' ? body.callId.trim().slice(0, 200) || null : null;
        const rawDuration = Number(body?.durationSeconds);
        const durationSeconds =
          Number.isFinite(rawDuration) && rawDuration > 0 ? Math.floor(rawDuration) : 0;
        const callOutcome =
          typeof body?.outcome === 'string' ? body.outcome.trim().slice(0, 40) || null : null;
        const contactName =
          typeof body?.contactName === 'string' ? body.contactName.trim().slice(0, 120) : '';

        const targetLabel = dialString || rawPhone;
        const parts = ['Ligação WebRTC GoTo Connect'];
        if (contactName) parts.push(`para ${contactName}`);
        if (targetLabel) parts.push(`(${targetLabel})`);
        if (durationSeconds > 0) parts.push(`— duração ${formatDuration(durationSeconds)}`);
        const description = `${parts.join(' ')}.`.slice(0, 4000);

        const { supabaseUrl, supabaseKey, accessToken, currentUser, users } = auth;
        const usersMap = buildUsersMap(users);

        const insertPayload = {
          prospect_id: prospectId,
          actor_user_id: currentUser.id,
          source: 'manual',
          event_type: 'call',
          description,
          metadata: {
            provider: 'goto_webrtc',
            phone: rawPhone || null,
            dial_string: dialString,
            call_id: callId,
            duration_seconds: durationSeconds,
            outcome: callOutcome,
          },
        };

        let insertRes;
        try {
          insertRes = await fetch(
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
        } catch (fetchErr) {
          if (fetchErr?.name === 'TimeoutError') {
            const timeoutErr = new Error(
              'Tempo limite excedido ao registrar a ligação no histórico.'
            );
            timeoutErr.status = 504;
            timeoutErr.code = 'supabase_timeout';
            timeoutErr.isSafeMessage = true;
            throw timeoutErr;
          }
          throw fetchErr;
        }

        if (!insertRes.ok) {
          outcome = 'insert_failed';
          return Response.json(
            { error: 'Não foi possível registrar a ligação no histórico.' },
            { status: insertRes.status >= 500 ? 502 : insertRes.status, headers: NO_STORE }
          );
        }

        const rows = await insertRes.json().catch(() => []);
        if (rows[0]) {
          interaction = attachInteractionUsers(rows[0], usersMap);
        }
      }

      outcome = 'success';
      return Response.json({ ok: true, interaction }, { status: 200, headers: NO_STORE });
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
            : 'Erro interno na sinalização WebRTC.'
          : err?.message || 'Não foi possível concluir a operação WebRTC.';

      return Response.json(
        { error: message, code: err?.code || null },
        { status, headers: NO_STORE }
      );
    } finally {
      metric('goto.webrtc', 1, { action: metricAction, outcome });
      metric('goto.webrtc_duration_ms', performance.now() - startedAt, { action: metricAction });
    }
  },
};
