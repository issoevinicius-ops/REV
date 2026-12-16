import crypto from 'node:crypto';

const GOTO_TOKEN_URL = 'https://authentication.logmeininc.com/oauth/token';
const GOTO_LINES_URL = 'https://api.goto.com/users/v1/lines';
const GOTO_CALLS_URL = 'https://api.goto.com/calls/v2/calls';
const GOTO_NOTIFICATION_CHANNELS_URL = 'https://api.goto.com/notification-channel/v1/channels';
const GOTO_WEBRTC_DEVICES_URL = 'https://webrtc.jive.com/web-calls/v1/devices';
const GOTO_WEBRTC_CALLS_URL = 'https://webrtc.jive.com/web-calls/v1/calls';

let tokenCache = null; // { accessToken, expiresAt }
let lineCache = null; // { lineId, number, name, organizationId }
let tokenPromise = null;
let linePromise = null;

function getGoToConfig() {
  const clientId = (process.env.GOTO_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOTO_CLIENT_SECRET || '').trim();
  const pat = (process.env.GOTO_PAT || '').trim();

  if (!clientId || !clientSecret || !pat) {
    const err = new Error('Credenciais do GoTo Connect não configuradas no servidor.');
    err.status = 500;
    err.code = 'goto_misconfigured';
    err.isSafeMessage = true;
    throw err;
  }

  return { clientId, clientSecret, pat };
}

async function fetchGoTo(url, options, timeoutMessage) {
  try {
    return await fetch(url, options);
  } catch (err) {
    if (err?.name === 'TimeoutError') {
      const timeoutErr = new Error(
        timeoutMessage || 'Tempo limite excedido ao comunicar com o GoTo Connect.'
      );
      timeoutErr.status = 504;
      timeoutErr.code = 'goto_timeout';
      timeoutErr.isSafeMessage = true;
      throw timeoutErr;
    }
    throw err;
  }
}

export function clearGoToCache() {
  tokenCache = null;
  lineCache = null;
  tokenPromise = null;
  linePromise = null;
}

export function normalizeDialString(rawPhone) {
  if (typeof rawPhone !== 'string') return null;
  const trimmed = rawPhone.trim();
  if (!trimmed || trimmed.length > 64) return null;

  const hasPlus = trimmed.startsWith('+');
  const withoutExtension = trimmed.replace(/\b(?:ramal|ext\.?|r\.?|x)\s*\d+.*$/i, '').trim();
  const digits = withoutExtension.replace(/\D/g, '');

  if (hasPlus) {
    if (digits.length < 8 || digits.length > 15 || /^0/.test(digits)) {
      return null;
    }
    return `+${digits}`;
  }

  let normalizedDigits = digits;
  if (
    (normalizedDigits.length === 11 || normalizedDigits.length === 12) &&
    normalizedDigits.startsWith('0')
  ) {
    normalizedDigits = normalizedDigits.slice(1);
  }

  if (normalizedDigits.length < 8 || normalizedDigits.length > 15) {
    return null;
  }

  if (
    normalizedDigits.startsWith('55') &&
    (normalizedDigits.length === 12 || normalizedDigits.length === 13)
  ) {
    return `+${normalizedDigits}`;
  }

  if (normalizedDigits.length === 10 || normalizedDigits.length === 11) {
    return `+55${normalizedDigits}`;
  }

  return null;
}

export async function exchangeGoToToken() {
  const now = Date.now();
  if (tokenCache && tokenCache.accessToken && now < tokenCache.expiresAt) {
    return tokenCache.accessToken;
  }

  if (tokenPromise) {
    return tokenPromise;
  }

  const pending = (async () => {
    try {
      const { clientId, clientSecret, pat } = getGoToConfig();
      const basicAuth = Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64');
      const body = new URLSearchParams({
        grant_type: 'personal_access_token',
        pat,
      });

      const res = await fetchGoTo(
        GOTO_TOKEN_URL,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${basicAuth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
          },
          body: body.toString(),
          signal: AbortSignal.timeout(10_000),
        },
        'Tempo limite excedido ao autenticar no GoTo Connect.'
      );

      if (!res.ok) {
        const err = new Error('Falha na autenticação com o GoTo Connect.');
        err.status = 502;
        err.code = 'goto_auth_failed';
        err.isSafeMessage = true;
        throw err;
      }

      const data = await res.json().catch(() => null);
      const accessToken = typeof data?.access_token === 'string' ? data.access_token : '';
      if (!accessToken) {
        const err = new Error('Token de acesso inválido retornado pelo GoTo Connect.');
        err.status = 502;
        err.code = 'goto_auth_invalid';
        err.isSafeMessage = true;
        throw err;
      }

      const expiresInSec = Number(data?.expires_in);
      const ttlSec = Number.isFinite(expiresInSec) && expiresInSec > 60 ? expiresInSec - 60 : 300;
      tokenCache = {
        accessToken,
        expiresAt: Date.now() + ttlSec * 1000,
      };

      return accessToken;
    } finally {
      if (tokenPromise === pending) {
        tokenPromise = null;
      }
    }
  })();

  tokenPromise = pending;
  return pending;
}

export async function resolvePrimaryLine(accessToken) {
  if (lineCache && lineCache.lineId) {
    return lineCache;
  }

  if (linePromise) {
    return linePromise;
  }

  const pending = (async () => {
    try {
      const res = await fetchGoTo(
        GOTO_LINES_URL,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(10_000),
        },
        'Tempo limite excedido ao consultar as linhas do GoTo Connect.'
      );

      if (!res.ok) {
        if (res.status === 401) {
          clearGoToCache();
          const err = new Error('Sessão do GoTo Connect expirada.');
          err.status = 401;
          err.code = 'goto_unauthorized';
          err.isSafeMessage = true;
          throw err;
        }
        const err = new Error('Não foi possível consultar as linhas do GoTo Connect.');
        err.status = res.status >= 500 ? 502 : res.status;
        err.code = 'goto_lines_failed';
        err.isSafeMessage = true;
        throw err;
      }

      const data = await res.json().catch(() => null);
      const items = Array.isArray(data?.items) ? data.items : [];
      const selected = items.find((l) => l?.primary) || items[0];
      const lineId = selected?.id || selected?.lineId || '';

      if (!lineId) {
        const err = new Error('Nenhuma linha ativa encontrada no GoTo Connect.');
        err.status = 422;
        err.code = 'goto_no_line';
        err.isSafeMessage = true;
        throw err;
      }

      lineCache = {
        lineId: String(lineId),
        number: typeof selected?.number === 'string' ? selected.number : '',
        name: typeof selected?.name === 'string' ? selected.name : '',
        organizationId: selected?.organization?.id || null,
      };

      return lineCache;
    } finally {
      if (linePromise === pending) {
        linePromise = null;
      }
    }
  })();

  linePromise = pending;
  return pending;
}

async function postGoToCall(accessToken, lineId, dialString) {
  return fetchGoTo(
    GOTO_CALLS_URL,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        dialString,
        from: { lineId },
        autoAnswer: false,
      }),
      signal: AbortSignal.timeout(15_000),
    },
    'Tempo limite excedido ao iniciar a chamada no GoTo Connect.'
  );
}

export async function initiateGoToCall({ phone }) {
  const dialString = normalizeDialString(phone);
  if (!dialString) {
    const err = new Error('Número de telefone inválido para discagem.');
    err.status = 400;
    err.code = 'invalid_phone';
    err.isSafeMessage = true;
    throw err;
  }

  let accessToken = await exchangeGoToToken();
  let line;
  let res;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      line = await resolvePrimaryLine(accessToken);
      res = await postGoToCall(accessToken, line.lineId, dialString);
    } catch (err) {
      if (err?.status === 401) {
        clearGoToCache();
        if (attempt === 0) {
          accessToken = await exchangeGoToToken();
          continue;
        }
        const authErr = new Error('Falha de autenticação na GoTo Connect. Verifique as credenciais.');
        authErr.status = 502;
        authErr.code = 'goto_unauthorized';
        authErr.isSafeMessage = true;
        throw authErr;
      }
      throw err;
    }

    if (res.status === 401) {
      clearGoToCache();
      if (attempt === 0) {
        accessToken = await exchangeGoToToken();
        continue;
      }
      const authErr = new Error('Falha de autenticação na GoTo Connect. Verifique as credenciais.');
      authErr.status = 502;
      authErr.code = 'goto_unauthorized';
      authErr.isSafeMessage = true;
      throw authErr;
    }

    break;
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    const detail =
      res.status < 500 && typeof errBody?.message === 'string' && errBody.message.trim()
        ? errBody.message.trim()
        : 'Não foi possível iniciar a chamada no GoTo Connect.';
    const err = new Error(detail);
    err.status = res.status >= 500 ? 502 : res.status;
    err.code = 'goto_call_failed';
    err.isSafeMessage = true;
    throw err;
  }

  const call = await res.json().catch(() => ({}));

  return {
    dialString,
    lineNumber: line.number,
    lineName: line.name,
    lineId: line.lineId,
    call,
  };
}

function createGoToError(message, status, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  err.isSafeMessage = true;
  return err;
}

async function withGoToAuthRetry(operation) {
  let accessToken = await exchangeGoToToken();

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const result = await operation(accessToken);
      if (result && typeof result === 'object' && 'status' in result && result.status === 401) {
        clearGoToCache();
        if (attempt === 0) {
          accessToken = await exchangeGoToToken();
          continue;
        }
        throw createGoToError(
          'Falha de autenticação na GoTo Connect. Verifique as credenciais.',
          502,
          'goto_unauthorized'
        );
      }
      return result;
    } catch (err) {
      if (err?.status === 401) {
        clearGoToCache();
        if (attempt === 0) {
          accessToken = await exchangeGoToToken();
          continue;
        }
        throw createGoToError(
          'Falha de autenticação na GoTo Connect. Verifique as credenciais.',
          502,
          'goto_unauthorized'
        );
      }
      throw err;
    }
  }

  throw createGoToError(
    'Falha de autenticação na GoTo Connect. Verifique as credenciais.',
    502,
    'goto_unauthorized'
  );
}

async function parseGoToFailure(res, fallbackMessage, code) {
  const errBody = await res.json().catch(() => null);
  const detail =
    res.status < 500 && typeof errBody?.message === 'string' && errBody.message.trim()
      ? errBody.message.trim()
      : fallbackMessage;
  return createGoToError(detail, res.status >= 500 ? 502 : res.status, code);
}

export async function createWebRtcSession({ clientDeviceId } = {}) {
  const deviceId =
    typeof clientDeviceId === 'string' && clientDeviceId.trim()
      ? clientDeviceId.trim().slice(0, 128)
      : crypto.randomUUID();
  const nickname = `rev-webrtc-${deviceId}`;

  return withGoToAuthRetry(async (accessToken) => {
    const line = await resolvePrimaryLine(accessToken);
    if (!line.number || !line.organizationId) {
      throw createGoToError(
        'Linha primária do GoTo Connect sem número ou organização configurada.',
        422,
        'goto_line_incomplete'
      );
    }

    const channelRes = await fetchGoTo(
      `${GOTO_NOTIFICATION_CHANNELS_URL}/${encodeURIComponent(nickname)}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ channelType: 'WebSockets' }),
        signal: AbortSignal.timeout(15_000),
      },
      'Tempo limite excedido ao criar canal WebSocket no GoTo Connect.'
    );

    if (channelRes.status === 401) return channelRes;
    if (!channelRes.ok) {
      throw await parseGoToFailure(
        channelRes,
        'Não foi possível criar o canal de notificações WebRTC.',
        'goto_webrtc_channel_failed'
      );
    }

    const channelData = await channelRes.json().catch(() => null);
    const channelId = typeof channelData?.channelId === 'string' ? channelData.channelId : '';
    const channelUrl =
      typeof channelData?.channelData?.channelURL === 'string'
        ? channelData.channelData.channelURL
        : typeof channelData?.channelData?.channelUrl === 'string'
          ? channelData.channelData.channelUrl
          : '';

    if (!channelId || !channelUrl) {
      throw createGoToError(
        'Resposta inválida ao criar canal WebSocket do GoTo Connect.',
        502,
        'goto_webrtc_channel_invalid'
      );
    }

    const deviceRes = await fetchGoTo(
      GOTO_WEBRTC_DEVICES_URL,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          clientInformation: {
            deviceId,
            appId: 'REV',
            appVersion: '1.0.0',
            platform: 'INTEGRATOR',
          },
          callbackReference: {
            incomingCallChannelId: channelId,
            sessionManagementChannelId: channelId,
          },
        }),
        signal: AbortSignal.timeout(15_000),
      },
      'Tempo limite excedido ao registrar dispositivo WebRTC no GoTo Connect.'
    );

    if (deviceRes.status === 401) return deviceRes;
    if (!deviceRes.ok) {
      throw await parseGoToFailure(
        deviceRes,
        'Não foi possível registrar o dispositivo WebRTC no GoTo Connect.',
        'goto_webrtc_device_failed'
      );
    }

    const extRes = await fetchGoTo(
      `${GOTO_WEBRTC_DEVICES_URL}/${encodeURIComponent(deviceId)}/extensions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          organizationId: line.organizationId,
          extensions: [{ number: line.number }],
        }),
        signal: AbortSignal.timeout(15_000),
      },
      'Tempo limite excedido ao registrar extensão WebRTC no GoTo Connect.'
    );

    if (extRes.status === 401) return extRes;
    if (!extRes.ok) {
      throw await parseGoToFailure(
        extRes,
        'Não foi possível registrar a extensão WebRTC no GoTo Connect.',
        'goto_webrtc_extension_failed'
      );
    }

    return {
      channelId,
      channelUrl,
      deviceId,
      organizationId: line.organizationId,
      extensionNumber: line.number,
    };
  });
}

export async function createWebRtcCall({
  deviceId,
  organizationId,
  extensionNumber,
  channelId,
  phone,
  sdp,
}) {
  const dialString = normalizeDialString(phone);
  if (!dialString) {
    throw createGoToError('Número de telefone inválido para discagem.', 400, 'invalid_phone');
  }
  if (typeof sdp !== 'string' || !sdp.trim()) {
    throw createGoToError('Oferta SDP inválida para chamada WebRTC.', 400, 'invalid_sdp');
  }
  if (
    typeof deviceId !== 'string' ||
    !deviceId.trim() ||
    typeof organizationId !== 'string' ||
    !organizationId.trim() ||
    typeof extensionNumber !== 'string' ||
    !extensionNumber.trim() ||
    typeof channelId !== 'string' ||
    !channelId.trim()
  ) {
    throw createGoToError(
      'Parâmetros de sessão WebRTC incompletos.',
      400,
      'invalid_webrtc_session'
    );
  }

  return withGoToAuthRetry(async (accessToken) => {
    const res = await fetchGoTo(
      GOTO_WEBRTC_CALLS_URL,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          deviceId: deviceId.trim(),
          organizationId: organizationId.trim(),
          extensionNumber: extensionNumber.trim(),
          dialString,
          inCallChannelId: channelId.trim(),
          sdp,
        }),
        signal: AbortSignal.timeout(15_000),
      },
      'Tempo limite excedido ao iniciar a chamada WebRTC no GoTo Connect.'
    );

    if (res.status === 401) return res;
    if (!res.ok) {
      throw await parseGoToFailure(
        res,
        'Não foi possível iniciar a chamada WebRTC no GoTo Connect.',
        'goto_webrtc_call_failed'
      );
    }

    const data = await res.json().catch(() => null);
    if (!data?.id || !data?.sdp) {
      throw createGoToError(
        'Resposta inválida da GoTo Connect ao iniciar a chamada WebRTC.',
        502,
        'goto_webrtc_call_invalid',
        true
      );
    }

    return {
      callId: data.id,
      answerSdp: data.sdp,
      status: data?.status || 'CONNECTING',
      dialString,
    };
  });
}

export async function hangupWebRtcCall({ callId }) {
  if (typeof callId !== 'string' || !callId.trim()) {
    throw createGoToError('Identificador da chamada WebRTC inválido.', 400, 'invalid_call_id');
  }

  const trimmedCallId = callId.trim();

  return withGoToAuthRetry(async (accessToken) => {
    const res = await fetchGoTo(
      `${GOTO_WEBRTC_CALLS_URL}/${encodeURIComponent(trimmedCallId)}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10_000),
      },
      'Tempo limite excedido ao encerrar a chamada WebRTC no GoTo Connect.'
    );

    if (res.status === 401) return res;
    if (res.status === 404) {
      return { ok: true };
    }
    if (!res.ok) {
      throw await parseGoToFailure(
        res,
        'Não foi possível encerrar a chamada WebRTC no GoTo Connect.',
        'goto_webrtc_hangup_failed'
      );
    }

    return { ok: true };
  });
}
