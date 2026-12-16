export async function openGoToOAuthPopup(api) {
  const { authUrl } = await api.gotoStartOAuth();
  if (!authUrl) {
    throw new Error('Não foi possível iniciar a autorização com o GoTo Connect.');
  }

  const width = 540;
  const height = 680;
  const left = Math.max(0, Math.round((window.screenX || 0) + (window.outerWidth - width) / 2));
  const top = Math.max(0, Math.round((window.screenY || 0) + (window.outerHeight - height) / 2));
  const features = `width=${width},height=${height},left=${left},top=${top},menubar=no,toolbar=no,location=yes,resizable=yes,scrollbars=yes`;

  const popup = window.open(authUrl, 'rev_goto_oauth', features);
  if (!popup) {
    throw new Error('O navegador bloqueou a janela de autorização do GoTo. Libere pop-ups para este site.');
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let pollTimer = null;

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const finishOk = (payload) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(payload);
    };

    const finishErr = (message) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(message));
    };

    const onMessage = (event) => {
      if (event.origin !== window.location.origin || event.source !== popup) return;
      const data = event.data;
      if (!data || data.type !== 'rev:goto-oauth') return;

      if (data.ok) {
        finishOk({
          connected: true,
          lineNumber: data.lineNumber || null,
          lineName: data.lineName || null,
          principal: data.principal || null,
        });
      } else {
        finishErr(data.error || 'Não foi possível conectar sua conta GoTo Connect.');
      }
    };

    window.addEventListener('message', onMessage);

    pollTimer = setInterval(() => {
      if (popup.closed) {
        cleanup();
        if (!settled) {
          settled = true;
          api
            .gotoStatus()
            .then((status) => {
              if (status?.connected) {
                resolve(status);
              } else {
                resolve({ connected: false, cancelled: true });
              }
            })
            .catch(() => {
              resolve({ connected: false, cancelled: true });
            });
        }
      }
    }, 500);
  });
}
