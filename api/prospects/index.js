import { metric } from '@vercel/functions';
import { authenticateRequest, buildUserHeaders, hasModuleAccess } from '../_lib/auth.js';
import { lookupCompaniesInCatalog, onlyDigits } from '../_lib/catalog.js';
import {
  attachUsers,
  buildUsersMap,
  NO_STORE,
  parseNotes,
  parseOwnerId,
  PHONE_VERIFICATION_LIST_SELECT,
  PROSPECT_SELECT,
  TICKET_LIST_SELECT,
} from '../_lib/prospects.js';

export default {
  async fetch(request) {
    const startedAt = performance.now();
    const method = request.method.toUpperCase();
    const operationMap = {
      GET: 'list',
      POST: 'create',
      PATCH: 'update',
    };
    const operation = operationMap[method] || 'other';

    try {
      const auth = await authenticateRequest(request);
      if (!auth.ok) {
        metric('prospects.operations', 1, { operation, outcome: auth.outcome });
        return Response.json(
          { error: auth.error },
          { status: auth.status, headers: NO_STORE }
        );
      }

      if (!hasModuleAccess(auth.currentUser, 'prospects')) {
        metric('prospects.operations', 1, { operation, outcome: 'forbidden' });
        return Response.json(
          { error: 'Você não tem permissão para acessar o módulo Prospecção.' },
          { status: 403, headers: NO_STORE }
        );
      }

      const { supabaseUrl, supabaseKey, accessToken, currentUser, users } = auth;
      const usersMap = buildUsersMap(users);

      if (method === 'GET') {
        const listSelect = `${PROSPECT_SELECT},tickets:prospect_tickets(${TICKET_LIST_SELECT}),phone_verifications:prospect_phone_verifications(${PHONE_VERIFICATION_LIST_SELECT})`;
        const res = await fetch(
          `${supabaseUrl}/rest/v1/prospects?select=${listSelect}&order=created_at.desc,id.desc&phone_verifications.order=verified_at.desc,id.desc`,
          {
            method: 'GET',
            headers: buildUserHeaders(supabaseKey, accessToken),
            signal: AbortSignal.timeout(10_000),
          }
        );

        if (!res.ok) {
          metric('prospects.operations', 1, { operation, outcome: 'error' });
          return Response.json(
            { error: 'Não foi possível carregar as prospecções.' },
            { status: res.status, headers: NO_STORE }
          );
        }

        const rows = await res.json().catch(() => []);
        const prospects = Array.isArray(rows)
          ? rows.map((row) => attachUsers(row, usersMap))
          : [];

        metric('prospects.operations', 1, { operation, outcome: 'success' });
        return Response.json(
          { prospects, users },
          { status: 200, headers: NO_STORE }
        );
      }

      if (method === 'POST') {
        const body = await request.json().catch(() => null);
        const empresaIdDigits = onlyDigits(body?.empresa_id);

        if (!empresaIdDigits || empresaIdDigits.length < 1 || empresaIdDigits.length > 20) {
          metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: 'Informe um ID de empresa válido.' },
            { status: 400, headers: NO_STORE }
          );
        }

        const notesCheck = parseNotes(body?.notes);
        if (notesCheck.error) {
          metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: notesCheck.error },
            { status: 400, headers: NO_STORE }
          );
        }

        const ownerCheck = parseOwnerId(body?.owner_user_id, usersMap, { allowNull: true });
        if (ownerCheck.error) {
          metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: ownerCheck.error },
            { status: 400, headers: NO_STORE }
          );
        }

        // Server-side authoritative re-lookup from Supabase company_catalog
        const lookup = await lookupCompaniesInCatalog({
          supabaseUrl,
          mode: 'id',
          query: empresaIdDigits,
        });
        if (!lookup.ok) {
          metric('prospects.operations', 1, { operation, outcome: lookup.outcome });
          return Response.json(
            { error: lookup.error },
            { status: lookup.status, headers: NO_STORE }
          );
        }

        const matchedCompany = lookup.results.find(
          (item) => item.empresa_id_digits === empresaIdDigits
        );

        if (!matchedCompany) {
          metric('prospects.operations', 1, { operation, outcome: 'not_found' });
          return Response.json(
            { error: 'Empresa não encontrada na base de origem.' },
            { status: 404, headers: NO_STORE }
          );
        }

        const insertPayload = {
          empresa_id: matchedCompany.empresa_id,
          empresa_id_digits: matchedCompany.empresa_id_digits,
          empresa_cnpj: matchedCompany.empresa_cnpj,
          empresa_cnpj_digits: matchedCompany.empresa_cnpj_digits,
          empresa_nome: matchedCompany.empresa_nome,
          empresa_cidade: matchedCompany.empresa_cidade,
          empresa_email: matchedCompany.empresa_email,
          email_usuario_admin: matchedCompany.email_usuario_admin,
          empresa_fone: matchedCompany.empresa_fone,
          empresa_celular: matchedCompany.empresa_celular,
          empresa_celular_inscricao: matchedCompany.empresa_celular_inscricao,
          empresa_plano: matchedCompany.empresa_plano,
          lojas_utilizadas: matchedCompany.lojas_utilizadas,
          plataformas_logisticas_utilizadas: matchedCompany.plataformas_logisticas_utilizadas,
          source_row_number: matchedCompany.source_row_number,
          origin: 'catalog',
          notes: notesCheck.provided ? notesCheck.value : '',
          owner_user_id: ownerCheck.provided ? ownerCheck.value : currentUser.id,
          created_by_user_id: currentUser.id,
        };

        const insertRes = await fetch(
          `${supabaseUrl}/rest/v1/prospects?select=${PROSPECT_SELECT}`,
          {
            method: 'POST',
            headers: buildUserHeaders(supabaseKey, accessToken, {
              'Content-Type': 'application/json',
              Prefer: 'return=representation',
            }),
            body: JSON.stringify(insertPayload),
            signal: AbortSignal.timeout(10_000),
          }
        );

        if (!insertRes.ok) {
          const errBody = await insertRes.json().catch(() => ({}));
          if (insertRes.status === 409 || errBody?.code === '23505') {
            let existing = null;
            const existingRes = await fetch(
              `${supabaseUrl}/rest/v1/prospects?select=${PROSPECT_SELECT}&empresa_id_digits=eq.${encodeURIComponent(empresaIdDigits)}&limit=1`,
              {
                method: 'GET',
                headers: buildUserHeaders(supabaseKey, accessToken),
                signal: AbortSignal.timeout(10_000),
              }
            );
            if (existingRes.ok) {
              const existingRows = await existingRes.json().catch(() => []);
              existing = Array.isArray(existingRows) && existingRows[0]
                ? attachUsers(existingRows[0], usersMap)
                : null;
            }

            metric('prospects.operations', 1, { operation, outcome: 'conflict' });
            return Response.json(
              {
                error: 'Esta empresa já foi puxada para Prospecção.',
                prospect_id: existing?.id || null,
                prospect: existing,
              },
              { status: 409, headers: NO_STORE }
            );
          }

          metric('prospects.operations', 1, { operation, outcome: 'error' });
          return Response.json(
            { error: 'Não foi possível salvar a prospecção.' },
            { status: insertRes.status, headers: NO_STORE }
          );
        }

        const insertedRows = await insertRes.json().catch(() => []);
        const created = attachUsers(insertedRows[0] || insertPayload, usersMap);

        metric('prospects.operations', 1, { operation, outcome: 'success' });
        return Response.json({ prospect: created }, { status: 201, headers: NO_STORE });
      }

      if (method === 'PATCH') {
        const body = await request.json().catch(() => null);
        const id = Number(body?.id);
        if (!Number.isInteger(id) || id <= 0) {
          metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: 'ID de prospecção inválido.' },
            { status: 400, headers: NO_STORE }
          );
        }

        const notesCheck = parseNotes(body?.notes);
        if (notesCheck.error) {
          metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: notesCheck.error },
            { status: 400, headers: NO_STORE }
          );
        }

        const ownerCheck = parseOwnerId(body?.owner_user_id, usersMap, { allowNull: true });
        if (ownerCheck.error) {
          metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: ownerCheck.error },
            { status: 400, headers: NO_STORE }
          );
        }

        const patchData = {};
        if (notesCheck.provided) patchData.notes = notesCheck.value;
        if (ownerCheck.provided) patchData.owner_user_id = ownerCheck.value;

        if (Object.keys(patchData).length === 0) {
          metric('prospects.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: 'Nenhuma alteração válida enviada.' },
            { status: 400, headers: NO_STORE }
          );
        }

        const patchRes = await fetch(
          `${supabaseUrl}/rest/v1/prospects?id=eq.${id}&select=${PROSPECT_SELECT}`,
          {
            method: 'PATCH',
            headers: buildUserHeaders(supabaseKey, accessToken, {
              'Content-Type': 'application/json',
              Prefer: 'return=representation',
            }),
            body: JSON.stringify(patchData),
            signal: AbortSignal.timeout(10_000),
          }
        );

        if (!patchRes.ok) {
          metric('prospects.operations', 1, { operation, outcome: 'error' });
          return Response.json(
            { error: 'Não foi possível atualizar a prospecção.' },
            { status: patchRes.status, headers: NO_STORE }
          );
        }

        const updatedRows = await patchRes.json().catch(() => []);
        if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
          metric('prospects.operations', 1, { operation, outcome: 'not_found' });
          return Response.json(
            { error: 'Prospecção não encontrada.' },
            { status: 404, headers: NO_STORE }
          );
        }

        const updated = attachUsers(updatedRows[0], usersMap);
        metric('prospects.operations', 1, { operation, outcome: 'success' });
        return Response.json({ prospect: updated }, { status: 200, headers: NO_STORE });
      }

      return Response.json(
        { error: 'Método não permitido.' },
        { status: 405, headers: NO_STORE }
      );
    } catch {
      metric('prospects.operations', 1, { operation, outcome: 'error' });
      return Response.json(
        { error: 'Erro interno ao processar prospecções.' },
        { status: 500, headers: NO_STORE }
      );
    } finally {
      metric('prospects.duration_ms', performance.now() - startedAt, { operation });
    }
  },
};
