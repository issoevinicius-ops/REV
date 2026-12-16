import { metric } from '@vercel/functions';
import { completeUserGoToOAuth } from '../../_lib/goto.js';
import { NO_STORE } from '../../_lib/prospects.js';

function escapeHtmlAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderCallbackHtml({ ok, lineNumber = '', lineName = '', principal = '', error = '' }) {
  const title = ok ? 'GoTo Connect conectado' : 'Falha na conexão GoTo';
  const heading = ok ? 'Conta GoTo conectada com sucesso' : 'Não foi possível conectar ao GoTo';
  const detail = ok
    ? lineNumber
      ? `Linha ativa: ${escapeHtmlAttr(lineNumber)}${lineName ? ` (${escapeHtmlAttr(lineName)})` : ''}. Esta janela será fechada automaticamente.`
      : 'Sua conta foi vinculada ao Rev. Esta janela será fechada automaticamente.'
    : escapeHtmlAttr(error || 'Tente novamente a partir do módulo Prospecção.');

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtmlAttr(title)} — Rev</title>
  <style>
    :root { color-scheme: light; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: #F2F4F7;
      color: #111827;
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif;
      padding: 24px;
    }
    .card {
      width: 100%;
      max-width: 400px;
      background: #FFFFFF;
      border: 1px solid #E5E7EB;
      border-radius: 14px;
      padding: 24px;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.06);
      text-align: center;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 40px;
      height: 40px;
      border-radius: 999px;
      margin-bottom: 12px;
      font-size: 18px;
      font-weight: 600;
      background: ${ok ? '#E8F5E9' : '#FEE2E2'};
      color: ${ok ? '#137333' : '#B91C1C'};
    }
    h1 {
      margin: 0 0 8px;
      font-size: 16px;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    p {
      margin: 0 0 18px;
      font-size: 13.5px;
      line-height: 1.5;
      color: #4B5563;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 36px;
      padding: 0 16px;
      border-radius: 9px;
      border: 1px solid #D1D5DB;
      background: #FFFFFF;
      color: #111827;
      font-size: 13px;
      font-weight: 500;
      text-decoration: none;
      cursor: pointer;
    }
    .btn:hover { background: #F9FAFB; }
  </style>
  <script src="/js/goto-callback.js" defer></script>
</head>
<body>
  <main
    id="goto-oauth-result"
    class="card"
    data-ok="${ok ? 'true' : 'false'}"
    data-line-number="${escapeHtmlAttr(lineNumber)}"
    data-line-name="${escapeHtmlAttr(lineName)}"
    data-principal="${escapeHtmlAttr(principal)}"
    data-error="${escapeHtmlAttr(error)}"
  >
    <div class="badge" aria-hidden="true">${ok ? '✓' : '!'}</div>
    <h1>${escapeHtmlAttr(heading)}</h1>
    <p>${detail}</p>
    <a id="goto-back-link" class="btn" href="/#prospeccao">Voltar para o Rev</a>
  </main>
</body>
</html>`;
}

export default {
  async fetch(request) {
    const startedAt = performance.now();
    let outcome = 'error';

    try {
      if (request.method.toUpperCase() !== 'GET') {
        outcome = 'method_not_allowed';
        return new Response('Método não permitido.', {
          status: 405,
          headers: { ...NO_STORE, 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }

      const url = new URL(request.url);
      const oauthError = url.searchParams.get('error');
      const oauthErrorDesc = url.searchParams.get('error_description');

      if (oauthError) {
        outcome = 'oauth_denied';
        const message =
          oauthError === 'access_denied'
            ? 'Autorização cancelada no GoTo Connect.'
            : oauthErrorDesc || 'O GoTo Connect recusou a autorização.';

        return new Response(renderCallbackHtml({ ok: false, error: message }), {
          status: 400,
          headers: { ...NO_STORE, 'Content-Type': 'text/html; charset=utf-8' },
        });
      }

      const code = url.searchParams.get('code') || '';
      const state = url.searchParams.get('state') || '';

      const result = await completeUserGoToOAuth({ code, state });
      outcome = 'success';

      return new Response(
        renderCallbackHtml({
          ok: true,
          lineNumber: result.lineNumber || '',
          lineName: result.lineName || '',
          principal: result.principal || '',
        }),
        {
          status: 200,
          headers: { ...NO_STORE, 'Content-Type': 'text/html; charset=utf-8' },
        }
      );
    } catch (err) {
      outcome = err?.code || 'error';
      const message =
        err?.isSafeMessage && err?.message
          ? err.message
          : 'Não foi possível concluir a autenticação com o GoTo Connect.';

      return new Response(renderCallbackHtml({ ok: false, error: message }), {
        status: typeof err?.status === 'number' ? err.status : 500,
        headers: { ...NO_STORE, 'Content-Type': 'text/html; charset=utf-8' },
      });
    } finally {
      metric('goto.oauth_callback', 1, { outcome });
      metric('goto.oauth_callback_duration_ms', performance.now() - startedAt);
    }
  },
};
