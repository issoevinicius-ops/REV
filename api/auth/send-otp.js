import { metric } from '@vercel/functions';
import { getSupabaseConfig } from '../_lib/auth.js';

const NO_STORE = { 'Cache-Control': 'no-store' };

function getSupabaseSecretKey() {
  return (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  );
}

function buildServiceHeaders(secretKey, extra = {}) {
  return {
    apikey: secretKey,
    Authorization: `Bearer ${secretKey}`,
    Accept: 'application/json',
    ...extra,
  };
}

export default {
  async fetch(request) {
    const startedAt = performance.now();

    if (request.method.toUpperCase() !== 'POST') {
      return Response.json(
        { error: 'Método não permitido.' },
        { status: 405, headers: NO_STORE }
      );
    }

    const { url: supabaseUrl, key: supabasePublicKey } = getSupabaseConfig();
    const secretKey = getSupabaseSecretKey();

    if (!supabaseUrl || !supabasePublicKey || !secretKey) {
      metric('auth.send_otp', 1, { outcome: 'misconfigured' });
      return Response.json(
        { error: 'Serviço de envio de código não configurado.' },
        { status: 500, headers: NO_STORE }
      );
    }

    try {
      const body = await request.json().catch(() => null);
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

      if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        metric('auth.send_otp', 1, { outcome: 'validation_error' });
        return Response.json(
          { error: 'Informe um e-mail válido.' },
          { status: 400, headers: NO_STORE }
        );
      }

      // 1. Check allowlist in public.users server-side (prevents SMTP quota waste & orphan auth users)
      const lookupRes = await fetch(
        `${supabaseUrl}/rest/v1/users?select=id,email&email=eq.${encodeURIComponent(email)}&limit=1`,
        {
          method: 'GET',
          headers: buildServiceHeaders(secretKey),
        }
      );

      if (!lookupRes.ok) {
        metric('auth.send_otp', 1, { outcome: 'error' });
        return Response.json(
          { error: 'Não foi possível processar sua solicitação.' },
          { status: 500, headers: NO_STORE }
        );
      }

      const rows = await lookupRes.json().catch(() => []);
      const isRegistered =
        Array.isArray(rows) &&
        rows.some((row) => (row?.email || '').trim().toLowerCase() === email);

      // 2. Anti-enumeration: if not registered, do NOT send email, but return neutral 200
      if (!isRegistered) {
        metric('auth.send_otp', 1, { outcome: 'skipped_unregistered' });
        return Response.json({ ok: true }, { status: 200, headers: NO_STORE });
      }

      // 3. Dispatch 6-digit OTP via Supabase Auth GoTrue
      const otpRes = await fetch(`${supabaseUrl}/auth/v1/otp`, {
        method: 'POST',
        headers: {
          apikey: supabasePublicKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          email,
          create_user: true,
        }),
      });

      if (!otpRes.ok) {
        if (otpRes.status === 429) {
          metric('auth.send_otp', 1, { outcome: 'rate_limited' });
          return Response.json(
            { error: 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.' },
            { status: 429, headers: NO_STORE }
          );
        }
        metric('auth.send_otp', 1, { outcome: 'error' });
        return Response.json(
          { error: 'Não foi possível enviar o código. Tente novamente.' },
          { status: 502, headers: NO_STORE }
        );
      }

      metric('auth.send_otp', 1, { outcome: 'sent' });
      return Response.json({ ok: true }, { status: 200, headers: NO_STORE });
    } catch {
      metric('auth.send_otp', 1, { outcome: 'error' });
      return Response.json(
        { error: 'Erro interno ao enviar código.' },
        { status: 500, headers: NO_STORE }
      );
    } finally {
      metric('auth.send_otp_duration_ms', performance.now() - startedAt);
    }
  },
};
