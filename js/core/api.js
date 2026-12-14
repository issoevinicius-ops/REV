export function createApiClient({ getAccessToken, onUnauthorized }) {
  return async function apiFetch(url, options = {}) {
    const token = getAccessToken();
    if (!token) {
      throw new Error('Sessão expirada.');
    }

    const headers = new Headers(options.headers || {});
    headers.set('Authorization', `Bearer ${token}`);

    const res = await fetch(url, { ...options, headers });
    if (res.status === 401) {
      await onUnauthorized();
      throw new Error('Sessão expirada. Entre novamente.');
    }

    return res;
  };
}
