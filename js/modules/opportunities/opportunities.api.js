export function createOpportunitiesApi(apiFetch) {
  return {
    async list() {
      const res = await apiFetch('/api/opportunities');
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível carregar as oportunidades.');
      }
      return {
        opportunities: Array.isArray(payload.opportunities) ? payload.opportunities : [],
        users: Array.isArray(payload.users) ? payload.users : null,
      };
    },

    async lookup(query) {
      const res = await apiFetch(`/api/opportunities/lookup?q=${encodeURIComponent(query)}`);
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível consultar a base de empresas.');
      }
      return payload;
    },

    async create({ empresa_id, owner_user_id, notes }) {
      const body = { empresa_id };
      if (owner_user_id !== undefined) body.owner_user_id = owner_user_id;
      if (notes !== undefined) body.notes = notes;

      const res = await apiFetch('/api/opportunities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = await res.json().catch(() => ({}));

      if (res.status === 409) {
        const err = new Error(payload.error || 'Esta empresa já foi puxada para Oportunidades.');
        err.status = 409;
        err.opportunity = payload.opportunity || null;
        err.opportunity_id = payload.opportunity_id || null;
        throw err;
      }

      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível adicionar a oportunidade.');
      }

      return payload.opportunity;
    },

    async update({ id, notes, owner_user_id }) {
      const res = await apiFetch(`/api/opportunities/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes, owner_user_id }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível salvar as alterações.');
      }
      return payload.opportunity;
    },

    async getDetails(id) {
      const res = await apiFetch(`/api/opportunities/${id}`);
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível carregar os detalhes.');
      }
      return {
        opportunity: payload.opportunity || null,
        contacts: Array.isArray(payload.contacts) ? payload.contacts : [],
        interactions: Array.isArray(payload.interactions) ? payload.interactions : [],
      };
    },

    async createContact(opportunityId, { name, role, phone, email }) {
      const res = await apiFetch(`/api/opportunities/${opportunityId}/contacts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, role, phone, email }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível adicionar o contato.');
      }
      return payload.contact;
    },

    async deleteContact(opportunityId, contactId) {
      const res = await apiFetch(
        `/api/opportunities/${opportunityId}/contacts?contactId=${encodeURIComponent(contactId)}`,
        { method: 'DELETE' }
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível remover o contato.');
      }
      return payload;
    },

    async createInteraction(opportunityId, { event_type, description }) {
      const res = await apiFetch(`/api/opportunities/${opportunityId}/interactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event_type, description }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível registrar a interação.');
      }
      return payload.interaction;
    },
  };
}
