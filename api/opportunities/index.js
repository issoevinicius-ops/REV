import { metric } from '@vercel/functions';
import { authenticateRequest, buildUserHeaders, hasModuleAccess } from '../_lib/auth.js';
import { lookupCompaniesInCatalog, onlyDigits } from '../_lib/catalog.js';
import {
  attachUsers,
  buildUsersMap,
  NO_STORE,
  OPPORTUNITY_SELECT,
  parseNotes,
  parseOwnerId,
} from '../_lib/opportunities.js';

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
        metric('opportunities.operations', 1, { operation, outcome: auth.outcome });
        return Response.json(
          { error: auth.error },
          { status: auth.status, headers: NO_STORE }
        );
      }

      if (!hasModuleAccess(auth.currentUser, 'opportunities')) {
        metric('opportunities.operations', 1, { operation, outcome: 'forbidden' });
        return Response.json(
          { error: 'Você não tem permissão para acessar o módulo Oportunidades.' },
          { status: 403, headers: NO_STORE }
        );
      }

      const { supabaseUrl, supabaseKey, accessToken, currentUser, users } = auth;
      const usersMap = buildUsersMap(users);

      if (method === 'GET') {
        const res = await fetch(
          `${supabaseUrl}/rest/v1/opportunities?select=${OPPORTUNITY_SELECT}&order=created_at.desc,id.desc`,
          {
            method: 'GET',
            headers: buildUserHeaders(supabaseKey, accessToken),
          }
        );

        if (!res.ok) {
          metric('opportunities.operations', 1, { operation, outcome: 'error' });
          return Response.json(
            { error: 'Não foi possível carregar as oportunidades.' },
            { status: res.status, headers: NO_STORE }
          );
        }

        const rows = await res.json().catch(() => []);
        const opportunities = Array.isArray(rows)
          ? rows.map((row) => attachUsers(row, usersMap))
          : [];

        metric('opportunities.operations', 1, { operation, outcome: 'success' });
        return Response.json(
          { opportunities, users },
          { status: 200, headers: NO_STORE }
        );
      }

      if (method === 'POST') {
        const body = await request.json().catch(() => null);
        const empresaIdDigits = onlyDigits(body?.empresa_id);

        if (!empresaIdDigits || empresaIdDigits.length < 2 || empresaIdDigits.length > 20) {
          metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: 'Informe um ID de empresa válido.' },
            { status: 400, headers: NO_STORE }
          );
        }

        const notesCheck = parseNotes(body?.notes);
        if (notesCheck.error) {
          metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: notesCheck.error },
            { status: 400, headers: NO_STORE }
          );
        }

        const ownerCheck = parseOwnerId(body?.owner_user_id, usersMap, { allowNull: true });
        if (ownerCheck.error) {
          metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: ownerCheck.error },
            { status: 400, headers: NO_STORE }
          );
        }

        // Server-side authoritative re-lookup from Supabase company_catalog (never trust client-submitted company fields)
        const lookup = await lookupCompaniesInCatalog({
          supabaseUrl,
          mode: 'id',
          query: empresaIdDigits,
        });
        if (!lookup.ok) {
          metric('opportunities.operations', 1, { operation, outcome: lookup.outcome });
          return Response.json(
            { error: lookup.error },
            { status: lookup.status, headers: NO_STORE }
          );
        }

        const matchedCompany = lookup.results.find(
          (item) => item.empresa_id_digits === empresaIdDigits
        );

        if (!matchedCompany) {
          metric('opportunities.operations', 1, { operation, outcome: 'not_found' });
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
          notes: notesCheck.provided ? notesCheck.value : '',
          owner_user_id: ownerCheck.provided ? ownerCheck.value : currentUser.id,
          created_by_user_id: currentUser.id,
        };

        const insertRes = await fetch(
          `${supabaseUrl}/rest/v1/opportunities?select=${OPPORTUNITY_SELECT}`,
          {
            method: 'POST',
            headers: buildUserHeaders(supabaseKey, accessToken, {
              'Content-Type': 'application/json',
              Prefer: 'return=representation',
            }),
            body: JSON.stringify(insertPayload),
          }
        );

        if (!insertRes.ok) {
          const errBody = await insertRes.json().catch(() => ({}));
          if (insertRes.status === 409 || errBody?.code === '23505') {
            // Return existing opportunity ID so the UI can jump straight to it
            let existing = null;
            const existingRes = await fetch(
              `${supabaseUrl}/rest/v1/opportunities?select=${OPPORTUNITY_SELECT}&empresa_id_digits=eq.${encodeURIComponent(empresaIdDigits)}&limit=1`,
              {
                method: 'GET',
                headers: buildUserHeaders(supabaseKey, accessToken),
              }
            );
            if (existingRes.ok) {
              const existingRows = await existingRes.json().catch(() => []);
              existing = Array.isArray(existingRows) && existingRows[0]
                ? attachUsers(existingRows[0], usersMap)
                : null;
            }

            metric('opportunities.operations', 1, { operation, outcome: 'conflict' });
            return Response.json(
              {
                error: 'Esta empresa já foi puxada para Oportunidades.',
                opportunity_id: existing?.id || null,
                opportunity: existing,
              },
              { status: 409, headers: NO_STORE }
            );
          }

          metric('opportunities.operations', 1, { operation, outcome: 'error' });
          return Response.json(
            { error: 'Não foi possível salvar a oportunidade.' },
            { status: insertRes.status, headers: NO_STORE }
          );
        }

        const insertedRows = await insertRes.json().catch(() => []);
        const created = attachUsers(insertedRows[0] || insertPayload, usersMap);

        metric('opportunities.operations', 1, { operation, outcome: 'success' });
        return Response.json({ opportunity: created }, { status: 201, headers: NO_STORE });
      }

      if (method === 'PATCH') {
        const body = await request.json().catch(() => null);
        const id = Number(body?.id);
        if (!Number.isInteger(id) || id <= 0) {
          metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: 'ID de oportunidade inválido.' },
            { status: 400, headers: NO_STORE }
          );
        }

        const notesCheck = parseNotes(body?.notes);
        if (notesCheck.error) {
          metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: notesCheck.error },
            { status: 400, headers: NO_STORE }
          );
        }

        const ownerCheck = parseOwnerId(body?.owner_user_id, usersMap, { allowNull: true });
        if (ownerCheck.error) {
          metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: ownerCheck.error },
            { status: 400, headers: NO_STORE }
          );
        }

        const patchData = {};
        if (notesCheck.provided) patchData.notes = notesCheck.value;
        if (ownerCheck.provided) patchData.owner_user_id = ownerCheck.value;

        if (Object.keys(patchData).length === 0) {
          metric('opportunities.operations', 1, { operation, outcome: 'validation_error' });
          return Response.json(
            { error: 'Nenhuma alteração válida enviada.' },
            { status: 400, headers: NO_STORE }
          );
        }

        const patchRes = await fetch(
          `${supabaseUrl}/rest/v1/opportunities?id=eq.${id}&select=${OPPORTUNITY_SELECT}`,
          {
            method: 'PATCH',
            headers: buildUserHeaders(supabaseKey, accessToken, {
              'Content-Type': 'application/json',
              Prefer: 'return=representation',
            }),
            body: JSON.stringify(patchData),
          }
        );

        if (!patchRes.ok) {
          metric('opportunities.operations', 1, { operation, outcome: 'error' });
          return Response.json(
            { error: 'Não foi possível atualizar a oportunidade.' },
            { status: patchRes.status, headers: NO_STORE }
          );
        }

        const updatedRows = await patchRes.json().catch(() => []);
        if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
          metric('opportunities.operations', 1, { operation, outcome: 'not_found' });
          return Response.json(
            { error: 'Oportunidade não encontrada.' },
            { status: 404, headers: NO_STORE }
          );
        }

        const updated = attachUsers(updatedRows[0], usersMap);
        metric('opportunities.operations', 1, { operation, outcome: 'success' });
        return Response.json({ opportunity: updated }, { status: 200, headers: NO_STORE });
      }

      return Response.json(
        { error: 'Método não permitido.' },
        { status: 405, headers: NO_STORE }
      );
    } catch {
      metric('opportunities.operations', 1, { operation, outcome: 'error' });
      return Response.json(
        { error: 'Erro interno ao processar oportunidades.' },
        { status: 500, headers: NO_STORE }
      );
    } finally {
      metric('opportunities.duration_ms', performance.now() - startedAt, { operation });
    }
  },
};
