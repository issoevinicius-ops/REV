export const NO_STORE = { 'Cache-Control': 'no-store' };

export const PROSPECT_SELECT = [
  'id',
  'empresa_id',
  'empresa_id_digits',
  'empresa_cnpj',
  'empresa_cnpj_digits',
  'empresa_nome',
  'empresa_cidade',
  'empresa_email',
  'email_usuario_admin',
  'empresa_fone',
  'empresa_celular',
  'empresa_celular_inscricao',
  'empresa_plano',
  'lojas_utilizadas',
  'plataformas_logisticas_utilizadas',
  'notes',
  'owner_user_id',
  'created_by_user_id',
  'source_row_number',
  'origin',
  'created_at',
  'updated_at',
].join(',');

export const CONTACT_SELECT = [
  'id',
  'prospect_id',
  'name',
  'role',
  'phone',
  'email',
  'created_by_user_id',
  'created_at',
  'updated_at',
].join(',');

export const INTERACTION_SELECT = [
  'id',
  'prospect_id',
  'actor_user_id',
  'source',
  'event_type',
  'description',
  'metadata',
  'created_at',
].join(',');

export const TICKET_SELECT = [
  'id',
  'prospect_id',
  'ticket_number',
  'ticket_url',
  'status',
  'note',
  'created_by_user_id',
  'closed_by_user_id',
  'closed_at',
  'created_at',
  'updated_at',
].join(',');

export const TICKET_LIST_SELECT = 'id,ticket_number,ticket_url,status';

export const PHONE_VERIFICATION_SELECT = [
  'id',
  'prospect_id',
  'phone_digits',
  'status',
  'contact_id',
  'verified_by_user_id',
  'verified_at',
  'created_at',
  'updated_at',
].join(',');

export const PHONE_VERIFICATION_LIST_SELECT = 'id,phone_digits,status,verified_at';

export const MANUAL_EVENT_TYPES = new Set(['call', 'whatsapp', 'email', 'meeting', 'note']);

export function normalizePhoneDigits(raw) {
  let digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length >= 12 && digits.startsWith('55')) {
    digits = digits.slice(2);
  }
  return digits;
}

export function buildUsersMap(users) {
  const map = new Map();
  if (Array.isArray(users)) {
    for (const u of users) {
      map.set(u.id, {
        id: u.id,
        first_name: u.first_name,
        last_name: u.last_name,
        email: u.email,
      });
    }
  }
  return map;
}

export function attachUsers(row, usersMap) {
  if (!row) return row;
  return {
    ...row,
    owner: row.owner_user_id ? usersMap.get(row.owner_user_id) || null : null,
    created_by: row.created_by_user_id ? usersMap.get(row.created_by_user_id) || null : null,
  };
}

export function attachContactUsers(row, usersMap) {
  if (!row) return row;
  return {
    ...row,
    created_by: row.created_by_user_id ? usersMap.get(row.created_by_user_id) || null : null,
  };
}

export function attachInteractionUsers(row, usersMap) {
  if (!row) return row;
  return {
    ...row,
    actor: row.actor_user_id ? usersMap.get(row.actor_user_id) || null : null,
  };
}

export function attachTicketUsers(row, usersMap) {
  if (!row) return row;
  return {
    ...row,
    created_by: row.created_by_user_id ? usersMap.get(row.created_by_user_id) || null : null,
    closed_by: row.closed_by_user_id ? usersMap.get(row.closed_by_user_id) || null : null,
  };
}

export function attachPhoneVerificationUsers(row, usersMap) {
  if (!row) return row;
  return {
    ...row,
    verified_by: row.verified_by_user_id ? usersMap.get(row.verified_by_user_id) || null : null,
  };
}

export function parsePositiveId(raw) {
  if (typeof raw !== 'number' && typeof raw !== 'string') return null;
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

export function parseProspectIdFromRequest(request) {
  const url = new URL(request.url);
  const queryId = url.searchParams.get('id');
  if (queryId) return parsePositiveId(queryId);

  const match = url.pathname.match(/\/api\/prospects\/([^/]+)/);
  return match ? parsePositiveId(match[1]) : null;
}

export function parseNotes(value) {
  if (value === undefined) return { provided: false, value: '' };
  if (typeof value !== 'string') {
    return { error: 'Formato inválido para notas.' };
  }
  if (value.length > 4000) {
    return { error: 'As notas podem ter no máximo 4.000 caracteres.' };
  }
  return { provided: true, value };
}

export function parseOwnerId(value, usersMap, { allowNull = true } = {}) {
  if (value === undefined) return { provided: false, value: undefined };
  if (value === null || value === '') {
    return allowNull
      ? { provided: true, value: null }
      : { error: 'Responsável obrigatório.' };
  }
  const ownerId = Number(value);
  if (!Number.isInteger(ownerId) || ownerId <= 0 || !usersMap.has(ownerId)) {
    return { error: 'Responsável inválido.' };
  }
  return { provided: true, value: ownerId };
}
