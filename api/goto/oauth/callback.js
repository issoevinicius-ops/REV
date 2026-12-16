import { metric } from '@vercel/functions';
import { completeUserGoToOAuth } from '../../_lib/goto.js';
import { NO_STORE } from '../../_lib/prospects.js';

const OAUTH_ERROR_MESSAGES = {
  access_denied: 'Autorização cancelada no GoTo Connect.',
  invalid_request: 'Solicitação OAuth inválida no GoTo Connect.',
  unauthorized_client: 'Aplicativo GoTo Connect não autorizado para esta operação.',
  invalid_scope: 'Permissões solicitadas no GoTo Connect são inválidas.',
  server_error: 'Erro temporário no servidor do GoTo Connect. Tente novamente.',
  temporarily_unavailable: 'GoTo Connect temporariamente indisponível. Tente novamente.',
};

function escapeHtmlAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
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
  <link rel="stylesheet" href="/css/goto-callback.css" />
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
    <div class="badge ${ok ? 'is-ok' : 'is-error'}" aria-hidden="true">${ok ? '✓' : '!'}</div>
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
      const oauthError = (url.searchParams.get('error') || '').trim();

      if (oauthError) {
        outcome = 'oauth_denied';
        const message =
          OAUTH_ERROR_MESSAGES[oauthError] || 'O GoTo Connect não concluiu a autorização.';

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
