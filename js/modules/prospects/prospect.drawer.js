import { copyToClipboard, escapeHtml } from '../../core/dom.js';
import {
  deduplicateEmails,
  deduplicatePhones,
  formatCnpj,
  formatCompanyId,
  formatPlan,
  formatShortDate,
  humanizeCompanyName,
  normalizePhoneKey,
  onlyDigits,
  parseLogistics,
  parseStores,
} from './dictionary.js';

const COPY_ICON_SVG = `
  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <rect x="5.25" y="5.25" width="8" height="8" rx="1.6" stroke="currentColor" stroke-width="1.35" />
    <path d="M10.75 5.25V3.75C10.75 3.2 10.3 2.75 9.75 2.75H3.75C3.2 2.75 2.75 3.2 2.75 3.75V9.75C2.75 10.3 3.2 10.75 3.75 10.75H5.25" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" />
  </svg>
`;

const WHATSAPP_ICON_SVG = `
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M8 2.25a5.75 5.75 0 0 0-4.96 8.65l-.79 2.85 2.93-.77A5.75 5.75 0 1 0 8 2.25Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" />
    <path d="M6.2 5.95c.15-.3.32-.3.48-.3h.35c.12 0 .26.05.33.24l.42 1.02c.06.15.03.32-.08.44l-.28.32a.25.25 0 0 0-.03.28c.24.44.62.86 1.12 1.18a.25.25 0 0 0 .28-.02l.36-.34c.12-.11.29-.14.44-.08l.97.46c.18.08.23.22.22.35l-.04.35c-.03.26-.25.56-.62.66-.56.15-1.45.06-2.45-.58-1.02-.65-1.7-1.6-1.88-2.32-.16-.62.08-1.26.38-1.66Z" fill="currentColor" />
  </svg>
`;

const MAIL_ICON_SVG = `
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <rect x="2.25" y="3.5" width="11.5" height="9" rx="1.75" stroke="currentColor" stroke-width="1.35" />
    <path d="M2.75 4.5 8 8.5l5.25-4" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
`;

const CALL_ICON_SVG = `
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M4.3 2.5h2.1l.9 2.5-1.3 1.1a8.2 8.2 0 0 0 3.9 3.9l1.1-1.3 2.5.9v2.1c0 .7-.6 1.3-1.3 1.3A9.7 9.7 0 0 1 3 3.8c0-.7.6-1.3 1.3-1.3Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" />
  </svg>
`;

const TICKET_ICON_SVG = `
  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M2.5 5a1.25 1.25 0 0 1 1.25-1.25h8.5A1.25 1.25 0 0 1 13.5 5v1.6a1.4 1.4 0 0 0 0 2.8V11a1.25 1.25 0 0 1-1.25 1.25h-8.5A1.25 1.25 0 0 1 2.5 11V9.4a1.4 1.4 0 0 0 0-2.8V5Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" />
  </svg>
`;

const EXTERNAL_LINK_ICON_SVG = `
  <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M6.5 3.5H4a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 4 13.5h7a1.5 1.5 0 0 0 1.5-1.5V9.5M9.5 2.5h4v4M13.25 2.75 7.5 8.5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
`;

function getSafeHttpsUrl(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && parsed.hostname ? parsed.href : '';
  } catch {
    return '';
  }
}

function getTicketDisplayLabel(ticket) {
  const num = String(ticket?.ticket_number || '').trim();
  if (num) return `#${num}`;
  const url = String(ticket?.ticket_url || '').trim();
  if (!url) return 'Ticket';
  try {
    const parsed = new URL(url);
    const tail = (parsed.hash || parsed.pathname || '').split('/').filter(Boolean).pop();
    return tail ? `#${tail}` : parsed.hostname;
  } catch {
    return url;
  }
}

const EVENT_TYPE_META = {
  whatsapp: { label: 'WhatsApp', tone: 'whatsapp' },
  call: { label: 'Ligação', tone: 'call' },
  email: { label: 'E-mail', tone: 'email' },
  meeting: { label: 'Reunião', tone: 'meeting' },
  note: { label: 'Nota', tone: 'note' },
  imported: { label: 'Importação', tone: 'system' },
  owner_changed: { label: 'Responsável', tone: 'system' },
  notes_updated: { label: 'Anotações', tone: 'system' },
  contact_added: { label: 'Contato', tone: 'system' },
  ticket_added: { label: 'Ticket', tone: 'system' },
  ticket_closed: { label: 'Ticket encerrado', tone: 'system' },
  ticket_reopened: { label: 'Ticket reaberto', tone: 'system' },
  ticket_removed: { label: 'Ticket removido', tone: 'system' },
  phone_verified: { label: 'Telefone válido', tone: 'system' },
  phone_invalidated: { label: 'Telefone inválido', tone: 'system' },
  phone_verification_cleared: { label: 'Verificação', tone: 'system' },
};

function getTimelineIconSvg(eventType) {
  if (eventType === 'whatsapp') return WHATSAPP_ICON_SVG;
  if (eventType === 'email') return MAIL_ICON_SVG;
  if (
    eventType === 'call' ||
    eventType === 'phone_verified' ||
    eventType === 'phone_invalidated' ||
    eventType === 'phone_verification_cleared'
  ) {
    return CALL_ICON_SVG;
  }
  if (
    eventType === 'ticket_added' ||
    eventType === 'ticket_closed' ||
    eventType === 'ticket_reopened' ||
    eventType === 'ticket_removed'
  ) {
    return TICKET_ICON_SVG;
  }
  if (eventType === 'meeting') {
    return `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="2.25" y="3.25" width="11.5" height="10.5" rx="1.75" stroke="currentColor" stroke-width="1.35"/><path d="M5.25 2v2.25M10.75 2v2.25M2.25 6.5h11.5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>`;
  }
  return `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3.5 3.25h9a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-7.5a1 1 0 0 1 1-1ZM5.25 6.25h5.5M5.25 8.75h5.5M5.25 11.25h3.25" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`;
}

function formatRelativeTime(isoString) {
  if (!isoString) return { short: '', full: '' };
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return { short: '', full: '' };

  const full = new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);

  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return { short: 'agora', full };
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return { short: `há ${diffMin} min`, full };
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return { short: `há ${diffHours} h`, full };
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return { short: 'ontem', full };
  if (diffDays < 7) return { short: `há ${diffDays} d`, full };

  return {
    short: new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(date),
    full,
  };
}

function buildWhatsAppUrl(phone) {
  const digits = onlyDigits(phone);
  if (digits.length < 10) return null;
  const withCountry = digits.startsWith('55') ? digits : `55${digits}`;
  return `https://wa.me/${withCountry}`;
}

export function createOpportunityDrawer({
  api,
  getUsers,
  onUpdated,
  onStartCall,
  onTicketsChanged,
  onPhoneStatusUpdated,
}) {
  const backdrop = document.getElementById('opp-drawer-backdrop');
  const modalEl = backdrop.querySelector('.opp-modal');
  const closeBtn = document.getElementById('close-opp-drawer-btn');
  const planBadge = document.getElementById('opp-drawer-plan');
  const titleEl = document.getElementById('opp-drawer-title');
  const metaRow = document.getElementById('opp-drawer-meta');
  const contactsList = document.getElementById('opp-drawer-contacts');
  const storesWrap = document.getElementById('opp-drawer-stores');
  const logisticsWrap = document.getElementById('opp-drawer-logistics');
  const originEl = document.getElementById('opp-drawer-origin');

  const tabsNav = document.getElementById('opp-modal-tabs');
  const sheetEls = backdrop.querySelectorAll('.opp-sheet');
  const tabBtns = tabsNav.querySelectorAll('.opp-modal-tab');

  const ownerSelect = document.getElementById('opp-drawer-owner');
  const statusEl = document.getElementById('opp-drawer-status');
  const cancelBtn = document.getElementById('opp-drawer-cancel-btn');

  // Extra contacts (Folha 2)
  const toggleContactFormBtn = document.getElementById('opp-toggle-contact-form-btn');
  const extraContactForm = document.getElementById('opp-extra-contact-form');
  const contactNameInput = document.getElementById('opp-contact-name');
  const contactRoleInput = document.getElementById('opp-contact-role');
  const contactPhoneInput = document.getElementById('opp-contact-phone');
  const contactEmailInput = document.getElementById('opp-contact-email');
  const cancelContactBtn = document.getElementById('opp-cancel-contact-btn');
  const saveContactBtn = document.getElementById('opp-save-contact-btn');
  const extraContactsList = document.getElementById('opp-extra-contacts-list');

  // Support tickets (Folha 2)
  const toggleTicketFormBtn = document.getElementById('opp-toggle-ticket-form-btn');
  const ticketForm = document.getElementById('opp-ticket-form');
  const ticketUrlInput = document.getElementById('opp-ticket-url');
  const ticketNoteInput = document.getElementById('opp-ticket-note');
  const cancelTicketBtn = document.getElementById('opp-cancel-ticket-btn');
  const saveTicketBtn = document.getElementById('opp-save-ticket-btn');
  const ticketsList = document.getElementById('opp-tickets-list');

  // Interaction composer (Folha 2)
  const interactionForm = document.getElementById('opp-interaction-form');
  const interactionTypesWrap = document.getElementById('opp-interaction-types');
  const interactionDescInput = document.getElementById('opp-interaction-desc');
  const interactionSubmitBtn = document.getElementById('opp-interaction-submit-btn');

  // Timeline (Folha 3)
  const historyCountEl = document.getElementById('opp-history-count');
  const timelineEl = document.getElementById('opp-timeline');

  let activeOpportunity = null;
  let extraContactsCache = [];
  let ticketsCache = [];
  let phoneVerificationsCache = [];
  let interactionsCache = [];
  let activeEventType = 'whatsapp';
  let activeRequestToken = 0;
  let isSaving = false;
  let isSavingContact = false;
  let isSavingTicket = false;
  let isSavingInteraction = false;
  let drawerSessionId = 0;

  function getPhoneStatusRecord(rawPhone) {
    const key = normalizePhoneKey(rawPhone);
    if (!key) return null;
    return (
      phoneVerificationsCache.find((pv) => normalizePhoneKey(pv.phone_digits) === key) || null
    );
  }

  function renderPhoneValidityBadge(rawPhone, contactId = null) {
    const key = normalizePhoneKey(rawPhone);
    if (!key || key.length < 8) return '';
    const record = getPhoneStatusRecord(key);
    const contactAttr = contactId ? `data-contact-id="${contactId}"` : '';

    if (record?.status === 'valid' || record?.status === 'invalid') {
      const isValid = record.status === 'valid';
      const who = record.verified_by
        ? `${record.verified_by.first_name || ''} ${record.verified_by.last_name || ''}`.trim() ||
          record.verified_by.email
        : '';
      const when = record.verified_at ? formatShortDate(record.verified_at) : '';
      const auditMeta = [who && `por ${who}`, when && `em ${when}`].filter(Boolean).join(' ');
      const titleText = isValid
        ? `Telefone válido${auditMeta ? ` (${auditMeta})` : ''} · Clique para alterar`
        : `Telefone inválido${auditMeta ? ` (${auditMeta})` : ''} · Clique para alterar`;

      return `
        <button
          type="button"
          class="contact-validity-pill ${isValid ? 'is-valid' : 'is-invalid'}"
          data-cycle-phone="${escapeHtml(rawPhone)}"
          data-phone-status="${record.status}"
          ${contactAttr}
          title="${escapeHtml(titleText)}"
          aria-label="${escapeHtml(titleText)}"
        >
          <span aria-hidden="true">${isValid ? '✓' : '✕'}</span>
          <span>${isValid ? 'Válido' : 'Inválido'}</span>
        </button>
      `;
    }

    return `
      <span class="contact-validity-quick" role="group" aria-label="Validar telefone ${escapeHtml(rawPhone)}">
        <button
          type="button"
          class="contact-validity-quick-btn is-valid"
          data-verify-phone="${escapeHtml(rawPhone)}"
          data-verify-status="valid"
          ${contactAttr}
          title="Marcar telefone como válido"
          aria-label="Marcar telefone ${escapeHtml(rawPhone)} como válido"
        >✓</button>
        <button
          type="button"
          class="contact-validity-quick-btn is-invalid"
          data-verify-phone="${escapeHtml(rawPhone)}"
          data-verify-status="invalid"
          ${contactAttr}
          title="Marcar telefone como inválido"
          aria-label="Marcar telefone ${escapeHtml(rawPhone)} como inválido"
        >✕</button>
      </span>
    `;
  }

  function setStatus(text, options = false) {
    const isError = typeof options === 'boolean' ? options : Boolean(options?.error);
    const isSuccess = typeof options === 'object' && options !== null ? Boolean(options.success) : false;
    statusEl.textContent = text || '';
    statusEl.classList.toggle('is-error', isError);
    statusEl.classList.toggle('is-success', isSuccess);
  }

  function setActiveSheet(sheetName) {
    if (modalEl) modalEl.dataset.activeSheet = sheetName;
    tabBtns.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.sheetTab === sheetName);
    });
    sheetEls.forEach((el) => {
      el.classList.toggle('is-sheet-active', el.dataset.sheet === sheetName);
    });
  }

  function setActiveEventType(eventType) {
    activeEventType = eventType;
    interactionTypesWrap.querySelectorAll('.type-pill').forEach((btn) => {
      const isMatch = btn.dataset.eventType === eventType;
      btn.classList.toggle('is-active', isMatch);
      btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    });
  }

  function toggleExtraContactForm(show) {
    extraContactForm.classList.toggle('is-hidden', !show);
    toggleContactFormBtn.textContent = show ? 'Fechar formulário' : '+ Adicionar contato';
    if (show) {
      contactNameInput.focus();
    } else {
      extraContactForm.reset();
    }
  }

  function populateOwnerSelect(selectedOwnerId) {
    const users = getUsers() || [];
    const options = [
      `<option value="">Sem responsável</option>`,
      ...users.map((u) => {
        const fullName = `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.email;
        const selected = Number(selectedOwnerId) === u.id ? 'selected' : '';
        return `<option value="${u.id}" ${selected}>${escapeHtml(fullName)}</option>`;
      }),
    ];
    ownerSelect.innerHTML = options.join('');
  }

  function renderExtraContacts() {
    if (extraContactsCache.length === 0) {
      extraContactsList.innerHTML =
        '<p class="drawer-empty-note">Nenhum contato adicional cadastrado ainda.</p>';
      return;
    }

    extraContactsList.innerHTML = extraContactsCache
      .map((c) => {
        const waUrl = c.phone ? buildWhatsAppUrl(c.phone) : null;
        const phoneRecord = c.phone ? getPhoneStatusRecord(c.phone) : null;
        const isInvalidPhone = phoneRecord?.status === 'invalid';
        const validityBadge = c.phone ? renderPhoneValidityBadge(c.phone, c.id) : '';
        const metaParts = [
          c.phone ? `<span class="contact-phone-text">${escapeHtml(c.phone)}</span>` : '',
          c.email ? `<span>${escapeHtml(c.email)}</span>` : '',
        ]
          .filter(Boolean)
          .join(' · ');

        return `
          <div class="contact-row ${isInvalidPhone ? 'is-invalid-phone' : ''}" data-contact-id="${c.id}">
            <div class="contact-row-stack">
              <div class="contact-person-head">
                <span class="contact-person-name">${escapeHtml(c.name)}</span>
                ${c.role ? `<span class="contact-tag">${escapeHtml(c.role)}</span>` : ''}
                ${validityBadge}
              </div>
              ${metaParts ? `<span class="contact-person-meta">${metaParts}</span>` : ''}
            </div>

            <div class="contact-row-actions">
              ${
                c.phone
                  ? `<button class="contact-action-btn is-call" type="button" data-call-phone="${escapeHtml(c.phone)}" data-call-contact-id="${c.id}" data-call-name="${escapeHtml(c.name || '')}" title="Ligar via GoTo" aria-label="Ligar via GoTo para ${escapeHtml(c.name || c.phone)}">${CALL_ICON_SVG}</button>`
                  : ''
              }
              ${
                waUrl
                  ? `<a class="contact-action-btn is-whatsapp" href="${escapeHtml(waUrl)}" target="_blank" rel="noopener noreferrer" title="Abrir no WhatsApp" aria-label="WhatsApp ${escapeHtml(c.name)}">${WHATSAPP_ICON_SVG}</a>`
                  : ''
              }
              ${
                c.email
                  ? `<a class="contact-action-btn" href="mailto:${encodeURIComponent(c.email)}" title="Enviar e-mail" aria-label="E-mail ${escapeHtml(c.name)}">${MAIL_ICON_SVG}</a>`
                  : ''
              }
              ${
                c.phone || c.email
                  ? `<button class="contact-action-btn" type="button" data-copy="${escapeHtml(c.phone || c.email)}" title="Copiar contato" aria-label="Copiar contato">${COPY_ICON_SVG}</button>`
                  : ''
              }
              <button class="contact-action-btn is-danger" type="button" data-delete-contact-id="${c.id}" title="Remover contato" aria-label="Remover ${escapeHtml(c.name)}">
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M4.25 4.25 11.75 11.75M11.75 4.25 4.25 11.75" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"/>
                </svg>
              </button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function toggleTicketForm(show) {
    if (!ticketForm || !toggleTicketFormBtn) return;
    ticketForm.classList.toggle('is-hidden', !show);
    toggleTicketFormBtn.setAttribute('aria-expanded', show ? 'true' : 'false');
    if (show) {
      ticketUrlInput?.focus();
    } else {
      ticketForm.reset();
    }
  }

  function renderTickets() {
    if (!ticketsList) return;
    if (ticketsCache.length === 0) {
      ticketsList.innerHTML =
        '<p class="drawer-empty-note">Nenhum ticket em monitoramento.</p>';
      return;
    }

    const sorted = [...ticketsCache].sort((a, b) => {
      if (a.status !== b.status) {
        return a.status === 'monitoring' ? -1 : 1;
      }
      return Number(b.id || 0) - Number(a.id || 0);
    });

    ticketsList.innerHTML = sorted
      .map((t) => {
        const displayLabel = getTicketDisplayLabel(t);
        const safeUrl = getSafeHttpsUrl(t.ticket_url);
        const copyValue = safeUrl || displayLabel;
        const isMonitoring = t.status !== 'closed';
        const statusLabel = isMonitoring ? 'Monitorando' : 'Encerrado';
        const nextStatus = isMonitoring ? 'closed' : 'monitoring';
        const toggleTitle = isMonitoring
          ? 'Marcar monitoramento como encerrado'
          : 'Reabrir monitoramento do ticket';

        const linkHtml = safeUrl
          ? `<a
              class="ticket-number-link"
              href="${escapeHtml(safeUrl)}"
              target="_blank"
              rel="noopener noreferrer"
              title="Abrir ticket ${escapeHtml(displayLabel)}"
            >
              <span>${escapeHtml(displayLabel)}</span>
              ${EXTERNAL_LINK_ICON_SVG}
            </a>`
          : `<span class="ticket-number-link">${escapeHtml(displayLabel)}</span>`;

        return `
          <div class="contact-row ticket-row ${isMonitoring ? '' : 'is-closed'}">
            <div class="contact-row-stack">
              <div class="ticket-row-head">
                ${linkHtml}
                <button
                  type="button"
                  class="ticket-status-pill ${isMonitoring ? 'is-monitoring' : 'is-closed'}"
                  data-toggle-ticket-id="${t.id}"
                  data-next-status="${nextStatus}"
                  title="${escapeHtml(toggleTitle)}"
                  aria-label="Ticket ${escapeHtml(displayLabel)}: ${statusLabel}. ${escapeHtml(toggleTitle)}"
                >
                  ${isMonitoring ? '<span class="ticket-status-dot" aria-hidden="true"></span>' : ''}
                  <span>${statusLabel}</span>
                </button>
              </div>
              ${t.note ? `<span class="contact-person-meta">${escapeHtml(t.note)}</span>` : ''}
            </div>

            <div class="contact-row-actions">
              <button
                class="contact-action-btn"
                type="button"
                data-copy="${escapeHtml(copyValue)}"
                title="Copiar link do ticket"
                aria-label="Copiar link do ticket ${escapeHtml(displayLabel)}"
              >
                ${COPY_ICON_SVG}
              </button>
              <button
                class="contact-action-btn is-danger"
                type="button"
                data-delete-ticket-id="${t.id}"
                title="Remover ticket"
                aria-label="Remover ticket ${escapeHtml(displayLabel)}"
              >
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M4.25 4.25 11.75 11.75M11.75 4.25 4.25 11.75" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"/>
                </svg>
              </button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderTimeline({ isLoading = false } = {}) {
    if (isLoading) {
      historyCountEl.textContent = '…';
      timelineEl.classList.remove('has-items');
      timelineEl.innerHTML = `
        <div class="opp-loading-state" aria-live="polite">
          <span class="auth-spinner" aria-hidden="true"></span>
          <span>Carregando histórico…</span>
        </div>
      `;
      return;
    }

    historyCountEl.textContent = String(interactionsCache.length);

    if (interactionsCache.length === 0) {
      timelineEl.classList.remove('has-items');
      timelineEl.innerHTML =
        '<p class="drawer-empty-note">Nenhuma interação registrada ainda.</p>';
      return;
    }

    timelineEl.classList.add('has-items');
    timelineEl.innerHTML = interactionsCache
      .map((item) => {
        const meta = EVENT_TYPE_META[item.event_type] || {
          label: item.event_type || 'Evento',
          tone: 'system',
        };
        const actorName = item.actor
          ? `${item.actor.first_name || ''} ${item.actor.last_name || ''}`.trim() || item.actor.email
          : 'Sistema';
        const time = formatRelativeTime(item.created_at);

        return `
          <article class="timeline-item">
            <div class="timeline-icon tone-${escapeHtml(meta.tone)}" aria-hidden="true">
              ${getTimelineIconSvg(item.event_type)}
            </div>
            <div class="timeline-card">
              <div class="timeline-card-head">
                <div class="timeline-card-who">
                  <span class="timeline-actor">${escapeHtml(actorName)}</span>
                  <span class="timeline-badge">${escapeHtml(meta.label)}</span>
                </div>
                <time class="timeline-time" datetime="${escapeHtml(item.created_at || '')}" title="${escapeHtml(time.full)}">${escapeHtml(time.short)}</time>
              </div>
              <p class="timeline-body">${escapeHtml(item.description || '')}</p>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function renderImportSheet(opp) {
    const plan = formatPlan(opp.empresa_plano);
    if (plan.label) {
      planBadge.textContent = plan.label;
      planBadge.className = `plan-pill tone-${plan.tone}`;
      planBadge.classList.remove('is-hidden');
    } else {
      planBadge.classList.add('is-hidden');
    }

    titleEl.textContent = humanizeCompanyName(opp.empresa_nome);

    const idFormatted = formatCompanyId(opp.empresa_id, opp.empresa_id_digits);
    const cnpjFormatted = formatCnpj(opp.empresa_cnpj, opp.empresa_cnpj_digits);
    const city = (opp.empresa_cidade || '').trim();

    const metaItems = [
      `<button class="copy-chip" type="button" data-copy="${escapeHtml(opp.empresa_id_digits || idFormatted)}" title="Copiar ID">
        <span>ID ${escapeHtml(idFormatted)}</span>
        ${COPY_ICON_SVG}
      </button>`,
    ];

    if (cnpjFormatted) {
      metaItems.push(
        `<button class="copy-chip" type="button" data-copy="${escapeHtml(cnpjFormatted)}" title="Copiar CNPJ">
          <span>${escapeHtml(cnpjFormatted)}</span>
          ${COPY_ICON_SVG}
        </button>`
      );
    }

    if (city) {
      metaItems.push(
        `<span class="meta-city-chip">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M8 14s4.5-3.9 4.5-7.5a4.5 4.5 0 1 0-9 0C3.5 10.1 8 14 8 14Z" stroke="currentColor" stroke-width="1.35" />
            <circle cx="8" cy="6.5" r="1.5" stroke="currentColor" stroke-width="1.35" />
          </svg>
          <span>${escapeHtml(city)}</span>
        </span>`
      );
    }

    metaRow.innerHTML = metaItems.join('');

    const phones = deduplicatePhones({
      mobile: opp.empresa_celular,
      registrationMobile: opp.empresa_celular_inscricao,
      phone: opp.empresa_fone,
    });
    const emails = deduplicateEmails(opp.empresa_email, opp.email_usuario_admin);

    const contactRows = [];

    for (const p of phones) {
      const companyName = humanizeCompanyName(opp.empresa_nome) || '';
      const phoneRecord = getPhoneStatusRecord(p.value);
      const isInvalidPhone = phoneRecord?.status === 'invalid';
      const validityBadge = renderPhoneValidityBadge(p.value, null);
      const waBtn = p.whatsappUrl
        ? `<a class="contact-action-btn is-whatsapp" href="${escapeHtml(p.whatsappUrl)}" target="_blank" rel="noopener noreferrer" title="Abrir no WhatsApp" aria-label="Abrir WhatsApp para ${escapeHtml(p.value)}">${WHATSAPP_ICON_SVG}</a>`
        : '';

      contactRows.push(`
        <div class="contact-row ${isInvalidPhone ? 'is-invalid-phone' : ''}">
          <div class="contact-row-main">
            <span class="contact-value">${escapeHtml(p.value)}</span>
            <span class="contact-tag">${escapeHtml(p.tag)}</span>
            ${validityBadge}
          </div>
          <div class="contact-row-actions">
            <button class="contact-action-btn is-call" type="button" data-call-phone="${escapeHtml(p.value)}" data-call-name="${escapeHtml(companyName)}" title="Ligar via GoTo" aria-label="Ligar via GoTo para ${escapeHtml(p.value)}">
              ${CALL_ICON_SVG}
            </button>
            ${waBtn}
            <button class="contact-action-btn" type="button" data-copy="${escapeHtml(p.value)}" title="Copiar telefone" aria-label="Copiar ${escapeHtml(p.value)}">
              ${COPY_ICON_SVG}
            </button>
          </div>
        </div>
      `);
    }

    for (const em of emails) {
      contactRows.push(`
        <div class="contact-row">
          <div class="contact-row-main">
            <span class="contact-value">${escapeHtml(em.value)}</span>
            <span class="contact-tag">${escapeHtml(em.tag)}</span>
          </div>
          <div class="contact-row-actions">
            <a class="contact-action-btn" href="mailto:${encodeURIComponent(em.value)}" title="Enviar e-mail" aria-label="Enviar e-mail para ${escapeHtml(em.value)}">${MAIL_ICON_SVG}</a>
            <button class="contact-action-btn" type="button" data-copy="${escapeHtml(em.value)}" title="Copiar e-mail" aria-label="Copiar ${escapeHtml(em.value)}">
              ${COPY_ICON_SVG}
            </button>
          </div>
        </div>
      `);
    }

    contactsList.innerHTML =
      contactRows.length > 0
        ? contactRows.join('')
        : '<p class="drawer-empty-note">Nenhum contato informado na importação.</p>';

    const stores = parseStores(opp.lojas_utilizadas);
    storesWrap.innerHTML =
      stores.length > 0
        ? stores.map((s) => `<span class="drawer-chip is-store">${escapeHtml(s)}</span>`).join('')
        : '<span class="drawer-empty-note">Não informado</span>';

    const logistics = parseLogistics(opp.plataformas_logisticas_utilizadas);
    logisticsWrap.innerHTML =
      logistics.length > 0
        ? logistics.map((l) => `<span class="drawer-chip">${escapeHtml(l)}</span>`).join('')
        : '<span class="drawer-empty-note">Não informado</span>';

    const importedDate = formatShortDate(opp.created_at);
    const createdByName = opp.created_by
      ? `${opp.created_by.first_name || ''} ${opp.created_by.last_name || ''}`.trim()
      : '';
    const originPrefix =
      opp.origin === 'queue' ? 'Puxada da lista' : 'Adicionada da base';
    originEl.textContent = createdByName
      ? `${originPrefix} em ${importedDate} por ${createdByName}`
      : importedDate
        ? `${originPrefix} em ${importedDate}`
        : originPrefix;

    populateOwnerSelect(opp.owner_user_id);
  }

  async function refreshDetails(opportunityId) {
    const token = ++activeRequestToken;
    try {
      const details = await api.getDetails(opportunityId);
      if (token !== activeRequestToken || !activeOpportunity || activeOpportunity.id !== opportunityId) {
        return;
      }

      phoneVerificationsCache = Array.isArray(details.phone_verifications)
        ? details.phone_verifications
        : [];
      extraContactsCache = details.contacts;
      ticketsCache = details.tickets;
      interactionsCache = details.interactions;

      if (details.prospect) {
        activeOpportunity = details.prospect;
        renderImportSheet(details.prospect);
        onUpdated?.(details.prospect);
      } else {
        renderImportSheet(activeOpportunity);
      }
      renderExtraContacts();
      renderTickets();
      renderTimeline({ isLoading: false });
      onTicketsChanged?.(opportunityId, ticketsCache);
    } catch (err) {
      if (token !== activeRequestToken) return;
      renderTimeline({ isLoading: false });
      setStatus(err.message || 'Erro ao carregar detalhes.', true);
    }
  }

  function open(opp) {
    if (!opp) return;
    drawerSessionId += 1;
    activeOpportunity = opp;
    extraContactsCache = [];
    ticketsCache = Array.isArray(opp.tickets) ? opp.tickets : [];
    phoneVerificationsCache = Array.isArray(opp.phone_verifications)
      ? opp.phone_verifications
      : [];
    interactionsCache = [];
    setActiveSheet('work');
    setActiveEventType('whatsapp');
    toggleExtraContactForm(false);
    toggleTicketForm(false);
    interactionDescInput.value = '';
    setStatus('');
    ownerSelect.disabled = false;

    renderImportSheet(opp);
    renderExtraContacts();
    renderTickets();
    renderTimeline({ isLoading: true });
    backdrop.classList.remove('is-hidden');

    refreshDetails(opp.id);
  }

  function close() {
    drawerSessionId += 1;
    activeRequestToken++;
    backdrop.classList.add('is-hidden');
    activeOpportunity = null;
    extraContactsCache = [];
    ticketsCache = [];
    phoneVerificationsCache = [];
    interactionsCache = [];
    toggleExtraContactForm(false);
    toggleTicketForm(false);
    setStatus('');
  }

  closeBtn.addEventListener('click', close);
  cancelBtn.addEventListener('click', close);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !backdrop.classList.contains('is-hidden')) {
      close();
    }
  });

  tabsNav.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sheet-tab]');
    if (!btn) return;
    setActiveSheet(btn.dataset.sheetTab);
  });

  interactionTypesWrap.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-event-type]');
    if (!btn) return;
    setActiveEventType(btn.dataset.eventType);
    interactionDescInput.focus();
  });

  toggleContactFormBtn.addEventListener('click', () => {
    const isHidden = extraContactForm.classList.contains('is-hidden');
    toggleExtraContactForm(isHidden);
  });

  cancelContactBtn.addEventListener('click', () => toggleExtraContactForm(false));

  toggleTicketFormBtn?.addEventListener('click', () => {
    const isHidden = ticketForm.classList.contains('is-hidden');
    toggleTicketForm(isHidden);
  });

  cancelTicketBtn?.addEventListener('click', () => toggleTicketForm(false));

  ticketForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeOpportunity || isSavingTicket) return;

    const targetId = activeOpportunity.id;
    const sessionId = drawerSessionId;
    const safeUrl = getSafeHttpsUrl(ticketUrlInput?.value || '');
    if (!safeUrl || safeUrl.length > 500) {
      setStatus('Cole um link válido do ticket começando com https://.', true);
      ticketUrlInput?.focus();
      return;
    }

    if (ticketsCache.some((t) => getSafeHttpsUrl(t.ticket_url) === safeUrl)) {
      setStatus('Este link de ticket já está vinculado a esta prospecção.', true);
      ticketUrlInput?.focus();
      return;
    }

    isSavingTicket = true;
    saveTicketBtn.disabled = true;
    saveTicketBtn.textContent = 'Salvando…';
    setStatus('');

    try {
      const ticket = await api.createTicket(targetId, {
        ticket_url: safeUrl,
        note: ticketNoteInput.value.trim() || null,
      });

      if (sessionId !== drawerSessionId || activeOpportunity?.id !== targetId) {
        return;
      }

      ticketsCache = [ticket, ...ticketsCache];
      renderTickets();
      toggleTicketForm(false);
      onTicketsChanged?.(targetId, ticketsCache);
      setStatus(`Ticket ${getTicketDisplayLabel(ticket)} adicionado ao monitoramento.`);
      refreshDetails(targetId);
    } catch (err) {
      if (sessionId !== drawerSessionId || activeOpportunity?.id !== targetId) return;
      setStatus(err.message || 'Erro ao adicionar ticket.', true);
    } finally {
      isSavingTicket = false;
      saveTicketBtn.disabled = false;
      saveTicketBtn.textContent = 'Adicionar ticket';
    }
  });

  function handleCallClick(btn) {
    if (!activeOpportunity) return;
    const phone = btn.dataset.callPhone || '';
    if (!phone) return;

    const targetProspectId = activeOpportunity.id;
    const contactId = btn.dataset.callContactId ? Number(btn.dataset.callContactId) : null;
    const contactName = btn.dataset.callName || '';
    const companyName = humanizeCompanyName(activeOpportunity.empresa_nome) || '';

    onStartCall?.({
      prospectId: targetProspectId,
      phone,
      contactId,
      contactName,
      companyName,
    });
  }

  async function savePhoneVerification({ phone, status, contactId = null, triggerBtn = null }) {
    if (!activeOpportunity || !phone) return;
    const targetId = activeOpportunity.id;
    const sessionId = drawerSessionId;
    if (triggerBtn) triggerBtn.disabled = true;

    try {
      const result = await api.setPhoneStatus(targetId, {
        phone,
        status,
        contact_id: contactId,
      });

      if (sessionId !== drawerSessionId || activeOpportunity?.id !== targetId) {
        return;
      }

      const phoneKey = normalizePhoneKey(phone);
      const filtered = phoneVerificationsCache.filter(
        (pv) => normalizePhoneKey(pv.phone_digits) !== phoneKey
      );
      phoneVerificationsCache =
        status === null
          ? filtered
          : [
              result?.verification || {
                phone_digits: phoneKey,
                status,
                contact_id: contactId,
                verified_at: new Date().toISOString(),
              },
              ...filtered,
            ];

      renderImportSheet(activeOpportunity);
      renderExtraContacts();
      onPhoneStatusUpdated?.({
        prospectId: targetId,
        phone,
        contactId,
        status,
        verification: result?.verification || null,
      });
      setStatus(
        status === 'valid'
          ? 'Telefone marcado como válido.'
          : status === 'invalid'
            ? 'Telefone marcado como inválido.'
            : 'Verificação do telefone removida.'
      );
    } catch (err) {
      if (sessionId !== drawerSessionId || activeOpportunity?.id !== targetId) return;
      if (triggerBtn) triggerBtn.disabled = false;
      setStatus(err.message || 'Erro ao verificar telefone.', true);
    }
  }

  // One-click call, copy, phone verification, ticket actions & contact deletion delegation
  backdrop.addEventListener('click', async (e) => {
    const callBtn = e.target.closest('[data-call-phone]');
    if (callBtn && activeOpportunity) {
      handleCallClick(callBtn);
      return;
    }

    const verifyBtn = e.target.closest('[data-verify-phone]');
    if (verifyBtn && activeOpportunity) {
      const phone = verifyBtn.dataset.verifyPhone || '';
      const status = verifyBtn.dataset.verifyStatus || '';
      const contactId = verifyBtn.dataset.contactId ? Number(verifyBtn.dataset.contactId) : null;
      if (phone && (status === 'valid' || status === 'invalid')) {
        savePhoneVerification({ phone, status, contactId, triggerBtn: verifyBtn });
      }
      return;
    }

    const cycleBtn = e.target.closest('[data-cycle-phone]');
    if (cycleBtn && activeOpportunity) {
      const phone = cycleBtn.dataset.cyclePhone || '';
      const currentStatus = cycleBtn.dataset.phoneStatus || '';
      const contactId = cycleBtn.dataset.contactId ? Number(cycleBtn.dataset.contactId) : null;
      const nextStatus =
        currentStatus === 'valid' ? 'invalid' : currentStatus === 'invalid' ? null : 'valid';
      if (phone) {
        savePhoneVerification({ phone, status: nextStatus, contactId, triggerBtn: cycleBtn });
      }
      return;
    }

    const toggleTicketBtn = e.target.closest('[data-toggle-ticket-id]');
    if (toggleTicketBtn && activeOpportunity) {
      const ticketId = Number(toggleTicketBtn.dataset.toggleTicketId);
      const nextStatus = toggleTicketBtn.dataset.nextStatus;
      if (!ticketId || !nextStatus) return;
      const targetId = activeOpportunity.id;
      const sessionId = drawerSessionId;
      toggleTicketBtn.disabled = true;
      try {
        const updated = await api.updateTicket(targetId, {
          ticket_id: ticketId,
          status: nextStatus,
        });
        if (sessionId !== drawerSessionId || activeOpportunity?.id !== targetId) {
          return;
        }
        ticketsCache = ticketsCache.map((t) => (t.id === ticketId ? updated : t));
        renderTickets();
        onTicketsChanged?.(targetId, ticketsCache);
        setStatus(
          nextStatus === 'closed'
            ? `Ticket ${getTicketDisplayLabel(updated)} marcado como encerrado.`
            : `Monitoramento do ticket ${getTicketDisplayLabel(updated)} reaberto.`
        );
        refreshDetails(targetId);
      } catch (err) {
        if (sessionId !== drawerSessionId || activeOpportunity?.id !== targetId) return;
        toggleTicketBtn.disabled = false;
        setStatus(err.message || 'Erro ao atualizar ticket.', true);
      }
      return;
    }

    const delTicketBtn = e.target.closest('[data-delete-ticket-id]');
    if (delTicketBtn && activeOpportunity) {
      const ticketId = Number(delTicketBtn.dataset.deleteTicketId);
      if (!ticketId) return;
      const targetId = activeOpportunity.id;
      const sessionId = drawerSessionId;
      delTicketBtn.disabled = true;
      try {
        await api.deleteTicket(targetId, ticketId);
        if (sessionId !== drawerSessionId || activeOpportunity?.id !== targetId) {
          return;
        }
        ticketsCache = ticketsCache.filter((t) => t.id !== ticketId);
        renderTickets();
        onTicketsChanged?.(targetId, ticketsCache);
        setStatus('Ticket removido.');
        refreshDetails(targetId);
      } catch (err) {
        if (sessionId !== drawerSessionId || activeOpportunity?.id !== targetId) return;
        delTicketBtn.disabled = false;
        setStatus(err.message || 'Erro ao remover ticket.', true);
      }
      return;
    }

    const delBtn = e.target.closest('[data-delete-contact-id]');
    if (delBtn && activeOpportunity) {
      const contactId = Number(delBtn.dataset.deleteContactId);
      if (!contactId) return;
      delBtn.disabled = true;
      try {
        await api.deleteContact(activeOpportunity.id, contactId);
        extraContactsCache = extraContactsCache.filter((c) => c.id !== contactId);
        renderExtraContacts();
        setStatus('Contato removido.');
      } catch (err) {
        delBtn.disabled = false;
        setStatus(err.message || 'Erro ao remover contato.', true);
      }
      return;
    }

    const copyBtn = e.target.closest('[data-copy]');
    if (!copyBtn) return;

    const value = copyBtn.getAttribute('data-copy') || '';
    const ok = await copyToClipboard(value);
    if (!ok) return;

    copyBtn.classList.add('is-copied');
    const originalTitle = copyBtn.getAttribute('title') || '';
    copyBtn.setAttribute('title', 'Copiado!');
    setStatus('Copiado para a área de transferência.');

    setTimeout(() => {
      copyBtn.classList.remove('is-copied');
      if (originalTitle) copyBtn.setAttribute('title', originalTitle);
    }, 1500);
  });

  // Auto-save owner change (discrete inline control in footer)
  ownerSelect.addEventListener('change', async () => {
    if (!activeOpportunity || isSaving) return;

    const previousOwnerId = activeOpportunity.owner_user_id ?? '';
    const nextOwnerVal = ownerSelect.value ? Number(ownerSelect.value) : null;

    isSaving = true;
    ownerSelect.disabled = true;
    setStatus('Salvando responsável…');

    try {
      const updated = await api.update({
        id: activeOpportunity.id,
        owner_user_id: nextOwnerVal,
      });

      activeOpportunity = updated;
      onUpdated?.(updated);
      setStatus('Responsável atualizado.');
      refreshDetails(updated.id);
    } catch (err) {
      ownerSelect.value = previousOwnerId ? String(previousOwnerId) : '';
      setStatus(err.message || 'Erro ao atualizar responsável.', true);
    } finally {
      isSaving = false;
      ownerSelect.disabled = false;
    }
  });

  // Create extra contact (Folha 2)
  extraContactForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeOpportunity || isSavingContact) return;

    const name = contactNameInput.value.trim();
    if (!name) {
      setStatus('Informe o nome do contato.', true);
      contactNameInput.focus();
      return;
    }

    isSavingContact = true;
    saveContactBtn.disabled = true;
    saveContactBtn.textContent = 'Salvando…';
    setStatus('');

    try {
      const contact = await api.createContact(activeOpportunity.id, {
        name,
        role: contactRoleInput.value.trim() || null,
        phone: contactPhoneInput.value.trim() || null,
        email: contactEmailInput.value.trim() || null,
      });

      extraContactsCache = [contact, ...extraContactsCache];
      renderExtraContacts();
      toggleExtraContactForm(false);
      setStatus('Contato adicionado.');
      refreshDetails(activeOpportunity.id);
    } catch (err) {
      setStatus(err.message || 'Erro ao adicionar contato.', true);
    } finally {
      isSavingContact = false;
      saveContactBtn.disabled = false;
      saveContactBtn.textContent = 'Adicionar contato';
    }
  });

  // Create manual interaction (Folha 2 -> Folha 3)
  async function submitInteraction() {
    if (!activeOpportunity || isSavingInteraction) return;
    const description = interactionDescInput.value.trim();
    if (!description) {
      setStatus('Escreva o resumo da interação para registrar.', true);
      interactionDescInput.focus();
      return;
    }

    isSavingInteraction = true;
    interactionSubmitBtn.disabled = true;
    interactionSubmitBtn.textContent = 'Registrando…';
    setStatus('');

    try {
      const interaction = await api.createInteraction(activeOpportunity.id, {
        event_type: activeEventType,
        description,
      });

      interactionsCache = [interaction, ...interactionsCache];
      renderTimeline({ isLoading: false });
      interactionDescInput.value = '';
      setStatus('Interação registrada no histórico.');
    } catch (err) {
      setStatus(err.message || 'Erro ao registrar interação.', true);
    } finally {
      isSavingInteraction = false;
      interactionSubmitBtn.disabled = false;
      interactionSubmitBtn.textContent = 'Registrar';
    }
  }

  interactionForm.addEventListener('submit', (e) => {
    e.preventDefault();
    submitInteraction();
  });

  interactionDescInput.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      submitInteraction();
    }
  });

  return {
    open,
    close,
    appendInteractionIfOpen: (prospectId, interaction) => {
      if (!interaction || activeOpportunity?.id !== prospectId) return;
      const exists = interactionsCache.some((item) => item.id === interaction.id);
      if (!exists) {
        interactionsCache = [interaction, ...interactionsCache];
        renderTimeline({ isLoading: false });
      }
    },
    applyPhoneStatusUpdate: (payload) => {
      if (!payload || activeOpportunity?.id !== payload.prospectId) return;
      const phoneKey = normalizePhoneKey(payload.phone || payload.verification?.phone_digits);
      if (!phoneKey) return;

      const filtered = phoneVerificationsCache.filter(
        (pv) => normalizePhoneKey(pv.phone_digits) !== phoneKey
      );
      phoneVerificationsCache =
        payload.status === null
          ? filtered
          : [
              payload.verification || {
                phone_digits: phoneKey,
                status: payload.status,
                contact_id: payload.contactId || null,
                verified_at: new Date().toISOString(),
              },
              ...filtered,
            ];

      renderImportSheet(activeOpportunity);
      renderExtraContacts();
      refreshDetails(payload.prospectId);
    },
    refreshUsers: () => {
      if (activeOpportunity) {
        populateOwnerSelect(activeOpportunity.owner_user_id);
      }
    },
  };
}
