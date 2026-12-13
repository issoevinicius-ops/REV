import { metric } from '@vercel/functions';

function getSupabaseConfig() {
  const url =
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL;

  const key =
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY;

  return { url: url ? url.replace(/\/+$/, '') : '', key: key || '' };
}

function buildHeaders(apiKey, extra = {}) {
  const headers = {
    apikey: apiKey,
    Accept: 'application/json',
    ...extra,
  };
  if (apiKey.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

function validateUserPayload(payload) {
  const firstName = typeof payload?.first_name === 'string' ? payload.first_name.trim() : '';
  const lastName = typeof payload?.last_name === 'string' ? payload.last_name.trim() : '';
  const email = typeof payload?.email === 'string' ? payload.email.trim().toLowerCase() : '';

  if (!firstName) {
    return { error: 'Informe o nome.' };
  }
  if (!lastName) {
    return { error: 'Informe o sobrenome.' };
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: 'Informe um e-mail válido.' };
  }

  return {
    data: {
      first_name: firstName,
      last_name: lastName,
      email,
    },
  };
}

export default {
  async fetch(request) {
    const startedAt = performance.now();
    const method = request.method.toUpperCase();
    const operationMap = {
      GET: 'list',
      POST: 'create',
      PATCH: 'update',
      DELETE: 'delete',
    };
    const operation = operationMap[method] || 'other';

    const { url: supabaseUrl, key: supabaseKey } = getSupabaseConfig();
    if (!supabaseUrl || !supabaseKey) {
      metric('users.operations', 1, { operation, outcome: 'misconfigured' });
      return Response.json(
        { error: 'Variáveis de integração do Supabase não configuradas.' },
        { status: 500 }
      );
    }

    try {
      if (method === 'GET') {
        const res = await fetch(
          `${supabaseUrl}/rest/v1/users?select=id,first_name,last_name,email&order=id.asc`,
          {
            method: 'GET',
            headers: buildHeaders(supabaseKey),
          }
        );

        if (!res.ok) {
          metric('users.operations', 1, { operation, outcome: 'error' });
          return Response.json({ error: 'Falha ao carregar usuários.' }, { status: res.status });
        }

        const users = await res.json();
        metric('users.operations', 1, { operation, outcome: 'success' });
        return Response.json({ users });
      }

      if (method === 'POST') {
        const body = await request.json().catch(() => null);
        const parsed = validateUserPayload(body);
        if (parsed.error) {
          metric('users.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json({ error: parsed.error }, { status: 400 });
        }

        const res = await fetch(
          `${supabaseUrl}/rest/v1/users?select=id,first_name,last_name,email`,
          {
            method: 'POST',
            headers: buildHeaders(supabaseKey, {
              'Content-Type': 'application/json',
              Prefer: 'return=representation',
            }),
            body: JSON.stringify(parsed.data),
          }
        );

        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          if (res.status === 409 || errBody?.code === '23505') {
            metric('users.operations', 1, { operation, outcome: 'conflict' });
            return Response.json(
              { error: 'Já existe um usuário cadastrado com este e-mail.' },
              { status: 409 }
            );
          }
          metric('users.operations', 1, { operation, outcome: 'error' });
          return Response.json({ error: 'Não foi possível salvar o usuário.' }, { status: res.status });
        }

        const rows = await res.json();
        metric('users.operations', 1, { operation, outcome: 'success' });
        return Response.json({ user: rows[0] || parsed.data }, { status: 201 });
      }

      if (method === 'PATCH') {
        const body = await request.json().catch(() => null);
        const id = Number(body?.id);
        if (!Number.isInteger(id) || id <= 0) {
          metric('users.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json({ error: 'ID de usuário inválido.' }, { status: 400 });
        }

        const parsed = validateUserPayload(body);
        if (parsed.error) {
          metric('users.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json({ error: parsed.error }, { status: 400 });
        }

        const res = await fetch(
          `${supabaseUrl}/rest/v1/users?id=eq.${id}&select=id,first_name,last_name,email`,
          {
            method: 'PATCH',
            headers: buildHeaders(supabaseKey, {
              'Content-Type': 'application/json',
              Prefer: 'return=representation',
            }),
            body: JSON.stringify(parsed.data),
          }
        );

        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          if (res.status === 409 || errBody?.code === '23505') {
            metric('users.operations', 1, { operation, outcome: 'conflict' });
            return Response.json(
              { error: 'Já existe um usuário cadastrado com este e-mail.' },
              { status: 409 }
            );
          }
          metric('users.operations', 1, { operation, outcome: 'error' });
          return Response.json({ error: 'Não foi possível atualizar o usuário.' }, { status: res.status });
        }

        const rows = await res.json();
        metric('users.operations', 1, { operation, outcome: 'success' });
        return Response.json({ user: rows[0] || { id, ...parsed.data } });
      }

      if (method === 'DELETE') {
        const reqUrl = new URL(request.url);
        const id = Number(reqUrl.searchParams.get('id'));
        if (!Number.isInteger(id) || id <= 0) {
          metric('users.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json({ error: 'ID de usuário inválido.' }, { status: 400 });
        }

        const res = await fetch(`${supabaseUrl}/rest/v1/users?id=eq.${id}`, {
          method: 'DELETE',
          headers: buildHeaders(supabaseKey),
        });

        if (!res.ok) {
          metric('users.operations', 1, { operation, outcome: 'error' });
          return Response.json({ error: 'Não foi possível remover o usuário.' }, { status: res.status });
        }

        metric('users.operations', 1, { operation, outcome: 'success' });
        return Response.json({ ok: true });
      }

      return Response.json({ error: 'Método não permitido.' }, { status: 405 });
    } catch {
      metric('users.operations', 1, { operation, outcome: 'error' });
      return Response.json({ error: 'Erro interno ao comunicar com o banco.' }, { status: 500 });
    } finally {
      metric('users.duration_ms', performance.now() - startedAt, { operation });
    }
  },
};
