(() => {
  const resultEl = document.getElementById('goto-oauth-result');
  if (!resultEl) return;

  const payload = {
    type: 'rev:goto-oauth',
    ok: resultEl.dataset.ok === 'true',
    lineNumber: resultEl.dataset.lineNumber || null,
    lineName: resultEl.dataset.lineName || null,
    principal: resultEl.dataset.principal || null,
    error: resultEl.dataset.error || null,
  };

  if (window.opener && !window.opener.closed) {
    try {
      window.opener.postMessage(payload, window.location.origin);
    } catch {
      // ignore cross-origin postMessage errors
    }

    if (payload.ok) {
      setTimeout(() => {
        window.close();
      }, 650);
    }
  }
})();
