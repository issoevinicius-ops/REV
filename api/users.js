import { metric } from '@vercel/functions';
import {
  authenticateRequest,
  buildUserHeaders,
  hasModuleAccess,
  normalizeAllowedModules,
  VALID_MODULES,
} from './_lib/auth.js';

const NO_STORE = { 'Cache-Control': 'no-store' };
const USER_SELECT = 'id,first_name,last_name,email,allowed_modules';
const VALID_MODULE_SET = new Set(VALID_MODULES);

function validateUserPayload(payload, { isCreate = false } = {}) {
  const firstName = typeof payload?.first_name === 'string' ? payload.first_name.trim() : '';
  const lastName = typeof payload?.last_name === 'string' ? payload.last_name.trim() : '';
  const email = typeof payload?.email === 'string' ? payload.email.trim().toLowerCase() : '';

  if (!firstName || firstName.length > 120) {
    return { error: 'Informe um nome válido (até 120 caracteres).' };
  }
  if (!lastName || lastName.length > 120) {
    return { error: 'Informe um sobrenome válido (até 120 caracteres).' };
  }
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: 'Informe um e-mail válido.' };
  }

  let allowedModules;
  if (payload?.allowed_modules !== undefined) {
    if (!Array.isArray(payload.allowed_modules)) {
      return { error: 'Permissões de módulo inválidas.' };
    }
    for (const item of payload.allowed_modules) {
      if (typeof item !== 'string' || !VALID_MODULE_SET.has(item.trim())) {
        return { error: 'Permissões de módulo inválidas.' };
      }
    }
    allowedModules = normalizeAllowedModules(payload.allowed_modules);
  } else if (isCreate) {
    allowedModules = ['opportunities'];
  }

  const data = {
    first_name: firstName,
    last_name: lastName,
    email,
  };
  if (allowedModules !== undefined) {
    data.allowed_modules = allowedModules;
  }

  return { data };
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

    try {
      const auth = await authenticateRequest(request);
      if (!auth.ok) {
        metric('users.operations', 1, { operation, outcome: auth.outcome });
        return Response.json(
          { error: auth.error },
          { status: auth.status, headers: NO_STORE }
        );
      }

      const { supabaseUrl, supabaseKey, accessToken, currentUser, users } = auth;

      if (method === 'GET') {
        metric('users.operations', 1, { operation, outcome: 'success' });
        return Response.json({ users }, { status: 200, headers: NO_STORE });
      }

      if (!hasModuleAccess(currentUser, 'settings')) {
        metric('users.operations', 1, { operation, outcome: 'forbidden' });
        return Response.json(
          { error: 'Você não tem permissão para gerenciar usuários.' },
          { status: 403, headers: NO_STORE }
        );
      }

      if (method === 'POST') {
        const body = await request.json().catch(() => null);
        const parsed = validateUserPayload(body, { isCreate: true });
        if (parsed.error) {
          metric('users.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json({ error: parsed.error }, { status: 400, headers: NO_STORE });
        }

        const res = await fetch(
          `${supabaseUrl}/rest/v1/users?select=${USER_SELECT}`,
          {
            method: 'POST',
            headers: buildUserHeaders(supabaseKey, accessToken, {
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
              { status: 409, headers: NO_STORE }
            );
          }
          metric('users.operations', 1, { operation, outcome: 'error' });
          return Response.json(
            { error: 'Não foi possível salvar o usuário.' },
            { status: res.status, headers: NO_STORE }
          );
        }

        const rows = await res.json();
        const created = rows[0] || parsed.data;
        created.allowed_modules = normalizeAllowedModules(created.allowed_modules);

        metric('users.operations', 1, { operation, outcome: 'success' });
        return Response.json({ user: created }, { status: 201, headers: NO_STORE });
      }

      if (method === 'PATCH') {
        const body = await request.json().catch(() => null);
        const id = Number(body?.id);
        if (!Number.isInteger(id) || id <= 0) {
          metric('users.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: 'ID de usuário inválido.' },
            { status: 400, headers: NO_STORE }
          );
        }

        const parsed = validateUserPayload(body, { isCreate: false });
        if (parsed.error) {
          metric('users.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json({ error: parsed.error }, { status: 400, headers: NO_STORE });
        }

        if (
          id === currentUser.id &&
          parsed.data.allowed_modules !== undefined &&
          !parsed.data.allowed_modules.includes('settings')
        ) {
          metric('users.operations', 1, { operation, outcome: 'forbidden' });
          return Response.json(
            { error: 'Você não pode remover sua própria permissão de Configurações.' },
            { status: 403, headers: NO_STORE }
          );
        }

        const res = await fetch(
          `${supabaseUrl}/rest/v1/users?id=eq.${id}&select=${USER_SELECT}`,
          {
            method: 'PATCH',
            headers: buildUserHeaders(supabaseKey, accessToken, {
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
              { status: 409, headers: NO_STORE }
            );
          }
          metric('users.operations', 1, { operation, outcome: 'error' });
          return Response.json(
            { error: 'Não foi possível atualizar o usuário.' },
            { status: res.status, headers: NO_STORE }
          );
        }

        const rows = await res.json();
        if (!Array.isArray(rows) || rows.length === 0) {
          metric('users.operations', 1, { operation, outcome: 'not_found' });
          return Response.json(
            { error: 'Usuário não encontrado.' },
            { status: 404, headers: NO_STORE }
          );
        }

        const updated = rows[0];
        updated.allowed_modules = normalizeAllowedModules(updated.allowed_modules);

        metric('users.operations', 1, { operation, outcome: 'success' });
        return Response.json({ user: updated }, { status: 200, headers: NO_STORE });
      }

      if (method === 'DELETE') {
        const reqUrl = new URL(request.url);
        const id = Number(reqUrl.searchParams.get('id'));
        if (!Number.isInteger(id) || id <= 0) {
          metric('users.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: 'ID de usuário inválido.' },
            { status: 400, headers: NO_STORE }
          );
        }

        if (id === currentUser.id) {
          metric('users.operations', 1, { operation, outcome: 'forbidden' });
          return Response.json(
            { error: 'Você não pode excluir o próprio usuário autenticado.' },
            { status: 403, headers: NO_STORE }
          );
        }

        if (users.length <= 1) {
          metric('users.operations', 1, { operation, outcome: 'forbidden' });
          return Response.json(
            { error: 'Não é possível excluir o único usuário cadastrado.' },
            { status: 403, headers: NO_STORE }
          );
        }

        const res = await fetch(`${supabaseUrl}/rest/v1/users?id=eq.${id}&select=id`, {
          method: 'DELETE',
          headers: buildUserHeaders(supabaseKey, accessToken, {
            Prefer: 'return=representation',
          }),
        });

        if (!res.ok) {
          metric('users.operations', 1, { operation, outcome: 'error' });
          return Response.json(
            { error: 'Não foi possível remover o usuário.' },
            { status: res.status, headers: NO_STORE }
          );
        }

        const deleted = await res.json().catch(() => []);
        if (!Array.isArray(deleted) || deleted.length === 0) {
          metric('users.operations', 1, { operation, outcome: 'not_found' });
          return Response.json(
            { error: 'Usuário não encontrado.' },
            { status: 404, headers: NO_STORE }
          );
        }

        metric('users.operations', 1, { operation, outcome: 'success' });
        return Response.json({ ok: true }, { status: 200, headers: NO_STORE });
      }

      return Response.json(
        { error: 'Método não permitido.' },
        { status: 405, headers: NO_STORE }
      );
    } catch {
      metric('users.operations', 1, { operation, outcome: 'error' });
      return Response.json(
        { error: 'Erro interno ao comunicar com o banco.' },
        { status: 500, headers: NO_STORE }
      );
    } finally {
      metric('users.duration_ms', performance.now() - startedAt, { operation });
    }
  },
};
