export function createProspectsApi(apiFetch) {
  return {
    async list() {
      const res = await apiFetch('/api/prospects');
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível carregar as prospecções.');
      }
      return {
        prospects: Array.isArray(payload.prospects) ? payload.prospects : [],
        users: Array.isArray(payload.users) ? payload.users : null,
      };
    },

    async lookup(query) {
      const res = await apiFetch(`/api/prospects/lookup?q=${encodeURIComponent(query)}`);
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível consultar a base de empresas.');
      }
      return payload;
    },

    async queueStats() {
      const res = await apiFetch('/api/prospect-queue');
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível consultar a fila de prospecção.');
      }
      return payload;
    },

    async claimNext() {
      const res = await apiFetch('/api/prospects/next', {
        method: 'POST',
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível buscar o próximo prospect.');
      }
      return payload;
    },

    async create({ empresa_id, owner_user_id, notes }) {
      const body = { empresa_id };
      if (owner_user_id !== undefined) body.owner_user_id = owner_user_id;
      if (notes !== undefined) body.notes = notes;

      const res = await apiFetch('/api/prospects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = await res.json().catch(() => ({}));

      if (res.status === 409) {
        const err = new Error(payload.error || 'Esta empresa já foi puxada para Prospecção.');
        err.status = 409;
        err.prospect = payload.prospect || null;
        err.prospect_id = payload.prospect_id || null;
        throw err;
      }

      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível adicionar a prospecção.');
      }

      return payload.prospect;
    },

    async update({ id, notes, owner_user_id }) {
      const res = await apiFetch(`/api/prospects/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes, owner_user_id }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível salvar as alterações.');
      }
      return payload.prospect;
    },

    async getDetails(id) {
      const res = await apiFetch(`/api/prospects/${id}`);
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível carregar os detalhes.');
      }
      return {
        prospect: payload.prospect || null,
        contacts: Array.isArray(payload.contacts) ? payload.contacts : [],
        interactions: Array.isArray(payload.interactions) ? payload.interactions : [],
        tickets: Array.isArray(payload.tickets) ? payload.tickets : [],
        phone_verifications: Array.isArray(payload.phone_verifications)
          ? payload.phone_verifications
          : [],
      };
    },

    async setPhoneStatus(prospectId, { phone, status, contact_id = null }) {
      const res = await apiFetch(`/api/prospects/${prospectId}/phone-status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, status, contact_id }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível salvar a verificação do telefone.');
      }
      return payload;
    },

    async createContact(prospectId, { name, role, phone, email }) {
      const res = await apiFetch(`/api/prospects/${prospectId}/contacts`, {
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

    async deleteContact(prospectId, contactId) {
      const res = await apiFetch(
        `/api/prospects/${prospectId}/contacts?contactId=${encodeURIComponent(contactId)}`,
        { method: 'DELETE' }
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível remover o contato.');
      }
      return payload;
    },

    async createTicket(prospectId, { ticket_number, note }) {
      const res = await apiFetch(`/api/prospects/${prospectId}/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket_number, note }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível adicionar o ticket.');
      }
      return payload.ticket;
    },

    async updateTicket(prospectId, { ticket_id, status, note }) {
      const res = await apiFetch(`/api/prospects/${prospectId}/tickets`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket_id, status, note }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível atualizar o ticket.');
      }
      return payload.ticket;
    },

    async deleteTicket(prospectId, ticketId) {
      const res = await apiFetch(
        `/api/prospects/${prospectId}/tickets?ticketId=${encodeURIComponent(ticketId)}`,
        { method: 'DELETE' }
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível remover o ticket.');
      }
      return payload;
    },

    async createInteraction(prospectId, { event_type, description }) {
      const res = await apiFetch(`/api/prospects/${prospectId}/interactions`, {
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

    async gotoStatus() {
      const res = await apiFetch('/api/goto/oauth');
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(payload.error || 'Não foi possível consultar o status do GoTo Connect.');
        err.status = res.status;
        err.code = payload.code || null;
        throw err;
      }
      return payload;
    },

    async gotoStartOAuth() {
      const res = await apiFetch('/api/goto/oauth', { method: 'POST' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(payload.error || 'Não foi possível iniciar a conexão com o GoTo Connect.');
        err.status = res.status;
        err.code = payload.code || null;
        throw err;
      }
      return payload;
    },

    async gotoDisconnect() {
      const res = await apiFetch('/api/goto/oauth', { method: 'DELETE' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(payload.error || 'Não foi possível desconectar a conta GoTo Connect.');
        err.status = res.status;
        err.code = payload.code || null;
        throw err;
      }
      return payload;
    },

    async callViaGoTo({ prospectId, phone, contactName }) {
      const res = await apiFetch('/api/goto/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prospectId, phone, contactName }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(payload.error || 'Não foi possível iniciar a ligação via GoTo.');
        err.status = res.status;
        err.code = payload.code || null;
        throw err;
      }
      return payload;
    },

    async webrtcSession(deviceId) {
      const res = await apiFetch('/api/goto/webrtc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'session', deviceId }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(payload.error || 'Não foi possível iniciar a sessão WebRTC.');
        err.status = res.status;
        err.code = payload.code || null;
        throw err;
      }
      return payload;
    },

    async webrtcCall(payload) {
      const res = await apiFetch('/api/goto/webrtc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'call', ...payload }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.error || 'Não foi possível discar a ligação WebRTC.');
        err.status = res.status;
        err.code = data.code || null;
        throw err;
      }
      return data;
    },

    async webrtcHangup(callId) {
      const res = await apiFetch('/api/goto/webrtc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'hangup', callId }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(payload.error || 'Não foi possível encerrar a ligação.');
        err.status = res.status;
        err.code = payload.code || null;
        throw err;
      }
      return payload;
    },

    async webrtcLog(payload) {
      const res = await apiFetch('/api/goto/webrtc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'log', ...payload }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Não foi possível registrar a ligação na timeline.');
      }
      return data;
    },
  };
}
