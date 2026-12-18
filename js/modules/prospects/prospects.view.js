import { escapeHtml, getInitials } from '../../core/dom.js';
import {
  formatCnpj,
  formatCompanyId,
  formatPlan,
  getPrimaryContact,
  humanizeCompanyName,
  normalizePhoneKey,
  onlyDigits,
  parseLogistics,
  parseStores,
} from './dictionary.js';
import { createProspectsApi } from './prospects.api.js';
import { createCaptureModal } from './capture.modal.js';
import { createOpportunityDrawer } from './prospect.drawer.js';
import { createCallDock } from './call.dock.js';
import { openGoToOAuthPopup } from './goto.oauth.js';

const PULL_NEXT_ICON_SVG = `
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path
      d="M2.5 4.25h6.5M2.5 8h4M2.5 11.75h6.5M8.75 8h5M11.75 5.75 14 8l-2.25 2.25"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
`;

export function createProspectsModule({
  apiFetch,
  getUsers,
  onUsersHydrated,
  canAccessSettings,
  onOpenQueueImport,
  onQueueClaimed,
}) {
  const countBadge = document.getElementById('opp-count-badge');
  const searchInput = document.getElementById('opp-search-input');
  const clearSearchBtn = document.getElementById('opp-search-clear-btn');
  const openCaptureBtn = document.getElementById('open-opp-capture-btn');
  const pullNextBtn = document.getElementById('pull-next-prospect-btn');
  const gotoConnectBtn = document.getElementById('goto-connect-btn');
  const gotoConnectLabel = document.getElementById('goto-connect-label');
  const queueNoticeEl = document.getElementById('opp-queue-notice');
  const gridContainer = document.getElementById('opp-cards-grid');

  const api = createProspectsApi(apiFetch);

  let opportunitiesCache = [];
  let hasLoaded = false;
  let searchQuery = '';
  let queuePendingCount = 0;
  let isPullingNext = false;
  let noticeTimer = null;
  let gotoConnected = false;

  function updateGoToPill(status) {
    if (!gotoConnectBtn || !gotoConnectLabel) return;
    gotoConnected = Boolean(status?.connected);
    gotoConnectBtn.classList.remove('is-hidden');
    gotoConnectBtn.classList.toggle('is-connected', gotoConnected);

    if (gotoConnected) {
      const lineText = status?.lineNumber ? ` · ${status.lineNumber}` : '';
      gotoConnectLabel.textContent = `GoTo${lineText}`;
      const detail = status?.lineNumber
        ? `Linha GoTo ativa: ${status.lineNumber}${status?.lineName ? ` (${status.lineName})` : ''}. Clique para desconectar.`
        : 'Conta GoTo conectada. Clique para desconectar.';
      gotoConnectBtn.setAttribute('title', detail);
    } else {
      gotoConnectLabel.textContent = 'Conectar GoTo';
      gotoConnectBtn.setAttribute('title', 'Conectar sua conta GoTo Connect para realizar ligações');
    }
  }

  async function refreshGoToStatus() {
    try {
      const status = await api.gotoStatus();
      updateGoToPill(status);
    } catch {
      // Non-blocking: keep pill hidden if GoTo status fails
    }
  }

  let drawer = null;

  function handlePhoneStatusUpdated(payload) {
    if (!payload?.prospectId) return;
    const phoneKey = normalizePhoneKey(payload.phone || payload.verification?.phone_digits);
    if (!phoneKey) return;

    opportunitiesCache = opportunitiesCache.map((item) => {
      if (item.id !== payload.prospectId) return item;
      const existing = Array.isArray(item.phone_verifications) ? item.phone_verifications : [];
      const filtered = existing.filter((pv) => normalizePhoneKey(pv.phone_digits) !== phoneKey);
      const nextList =
        payload.status === null
          ? filtered
          : [
              payload.verification || {
                phone_digits: phoneKey,
                status: payload.status,
                verified_at: new Date().toISOString(),
              },
              ...filtered,
            ];
      return { ...item, phone_verifications: nextList };
    });

    render();
    drawer?.applyPhoneStatusUpdate?.(payload);
  }

  const callDock = createCallDock({
    api,
    onGoToConnected: (status) => updateGoToPill(status),
    onInteractionLogged: (prospectId, interaction) => {
      drawer?.appendInteractionIfOpen(prospectId, interaction);
    },
    onPhoneStatusUpdated: handlePhoneStatusUpdated,
  });

  drawer = createOpportunityDrawer({
    api,
    getUsers,
    onStartCall: (params) => callDock.startCall(params),
    onPhoneStatusUpdated: handlePhoneStatusUpdated,
    onUpdated: (updated) => {
      opportunitiesCache = opportunitiesCache.map((item) =>
        item.id === updated.id ? updated : item
      );
      render();
    },
    onTicketsChanged: (prospectId, tickets) => {
      opportunitiesCache = opportunitiesCache.map((item) =>
        item.id === prospectId
          ? {
              ...item,
              tickets: tickets.map((t) => ({
                id: t.id,
                ticket_number: t.ticket_number,
                ticket_url: t.ticket_url,
                status: t.status,
              })),
            }
          : item
      );
      render();
    },
  });

  const captureModal = createCaptureModal({
    api,
    onCaptured: (created) => {
      upsertIntoCache(created);
      hasLoaded = true;
      render();
    },
    onOpenExisting: ({ id, empresa_id_digits, prospect }) => {
      const found =
        prospect ||
        opportunitiesCache.find(
          (o) =>
            (id && o.id === id) ||
            (empresa_id_digits && o.empresa_id_digits === empresa_id_digits)
        );
      if (found) {
        drawer.open(found);
      }
    },
  });

  function upsertIntoCache(created) {
    if (!created) return;
    const exists = opportunitiesCache.some((item) => item.id === created.id);
    if (!exists) {
      opportunitiesCache = [created, ...opportunitiesCache];
    } else {
      opportunitiesCache = opportunitiesCache.map((item) =>
        item.id === created.id ? created : item
      );
    }
  }

  function syncPullButtonState(btn, { loading = isPullingNext, count = queuePendingCount } = {}) {
    if (!btn) return;
    const iconEl = btn.querySelector('[data-pull-icon]');
    const spinnerEl = btn.querySelector('[data-pull-spinner]');
    const labelEl = btn.querySelector('[data-pull-label]');
    const countEl = btn.querySelector('[data-pull-count]');

    const safeCount = Math.max(0, Number(count || 0));
    const showBadge = !loading && safeCount > 0;
    const formatted = safeCount.toLocaleString('pt-BR');

    btn.disabled = loading;
    btn.setAttribute('aria-busy', loading ? 'true' : 'false');
    btn.classList.toggle('has-queue-badge', showBadge);

    iconEl?.classList.toggle('is-hidden', loading);
    spinnerEl?.classList.toggle('is-hidden', !loading);

    if (labelEl) {
      labelEl.textContent = loading ? 'Buscando…' : 'Buscar próximo';
    }

    if (countEl) {
      countEl.textContent = showBadge ? formatted : '';
      countEl.classList.toggle('is-hidden', !showBadge);
    }

    if (safeCount > 0) {
      const noun = safeCount === 1 ? 'empresa na fila' : 'empresas na fila';
      const titleText = `${formatted} ${noun}`;
      btn.setAttribute('aria-label', `Buscar próximo (${titleText})`);
      btn.setAttribute('title', titleText);
    } else {
      btn.removeAttribute('aria-label');
      btn.removeAttribute('title');
    }
  }

  function updateQueueHint(count) {
    queuePendingCount = Math.max(0, Number(count || 0));
    syncPullButtonState(pullNextBtn);
    const emptyPullBtn = gridContainer?.querySelector('[data-action="empty-pull-next"]');
    if (emptyPullBtn) {
      syncPullButtonState(emptyPullBtn);
    }
  }

  function hideQueueNotice() {
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    if (queueNoticeEl) {
      queueNoticeEl.innerHTML = '';
      queueNoticeEl.classList.add('is-hidden');
    }
  }

  function showQueueNotice(message, { showImportAction = false } = {}) {
    if (!queueNoticeEl) return;
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }

    const importBtnHtml =
      showImportAction && canAccessSettings?.()
        ? `<button type="button" class="inline-action-btn" data-action="go-queue-import">Importar lista</button>`
        : '';

    queueNoticeEl.innerHTML = `
      <div class="opp-queue-notice-body">
        <span>${escapeHtml(message)}</span>
      </div>
      <div class="opp-queue-notice-actions">
        ${importBtnHtml}
        <button type="button" class="icon-close-btn" data-action="dismiss-queue-notice" aria-label="Fechar aviso">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M4.25 4.25L11.75 11.75M11.75 4.25L4.25 11.75" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
        </button>
      </div>
    `;
    queueNoticeEl.classList.remove('is-hidden');

    if (!showImportAction) {
      noticeTimer = setTimeout(() => {
        hideQueueNotice();
      }, 6000);
    }
  }

  function setPullLoading(loading) {
    isPullingNext = loading;
    syncPullButtonState(pullNextBtn);
    const emptyPullBtn = gridContainer?.querySelector('[data-action="empty-pull-next"]');
    if (emptyPullBtn) {
      syncPullButtonState(emptyPullBtn);
    }
  }

  async function handlePullNext() {
    if (isPullingNext) return;
    hideQueueNotice();
    setPullLoading(true);

    try {
      const result = await api.claimNext();
      if (result.empty || !result.prospect) {
        updateQueueHint(0);
        const canImport = Boolean(canAccessSettings?.());
        showQueueNotice(
          canImport
            ? 'Todas as empresas da lista já foram puxadas. Importe uma nova lista ou use “Nova prospecção”.'
            : 'Não há empresas pendentes na fila no momento. Use “Nova prospecção” ou solicite uma nova lista a um administrador.',
          { showImportAction: canImport }
        );
        return;
      }

      upsertIntoCache(result.prospect);
      hasLoaded = true;
      if (typeof result.pending_count === 'number') {
        updateQueueHint(result.pending_count);
      } else {
        updateQueueHint(Math.max(0, queuePendingCount - 1));
      }
      render();
      onQueueClaimed?.();
      drawer.open(result.prospect);
    } catch (err) {
      showQueueNotice(err.message || 'Não foi possível buscar o próximo prospect.');
    } finally {
      setPullLoading(false);
    }
  }

  function matchesFilter(opp, q) {
    if (!q) return true;
    const text = q.toLowerCase();
    const digits = onlyDigits(q);

    if ((opp.empresa_nome || '').toLowerCase().includes(text)) return true;
    if (humanizeCompanyName(opp.empresa_nome).toLowerCase().includes(text)) return true;
    if ((opp.empresa_cidade || '').toLowerCase().includes(text)) return true;
    if ((opp.empresa_plano || '').toLowerCase().includes(text)) return true;
    if (formatPlan(opp.empresa_plano).label.toLowerCase().includes(text)) return true;

    if (digits && digits.length >= 2) {
      if ((opp.empresa_id_digits || '').includes(digits)) return true;
      if ((opp.empresa_cnpj_digits || '').includes(digits)) return true;
    }

    if (Array.isArray(opp.tickets) && opp.tickets.length > 0) {
      const normalizedNeedle = text.replace(/^#+/, '');
      const matchTicket = opp.tickets.some((t) => {
        const num = String(t?.ticket_number || '').toLowerCase();
        const url = String(t?.ticket_url || '').toLowerCase();
        if (normalizedNeedle && (num.includes(normalizedNeedle) || url.includes(normalizedNeedle))) {
          return true;
        }
        if (digits && digits.length >= 2 && (num.includes(digits) || url.includes(digits))) {
          return true;
        }
        return false;
      });
      if (matchTicket) return true;
    }

    return false;
  }

  function renderCard(opp) {
    const name = escapeHtml(humanizeCompanyName(opp.empresa_nome));
    const plan = formatPlan(opp.empresa_plano);
    const planHtml = plan.shortLabel
      ? `<span class="plan-pill tone-${escapeHtml(plan.tone)}" title="${escapeHtml(plan.label)}">${escapeHtml(plan.shortLabel)}</span>`
      : '';

    const city = (opp.empresa_cidade || '').trim();
    const cnpj = formatCnpj(opp.empresa_cnpj, opp.empresa_cnpj_digits);
    const idFormatted = formatCompanyId(opp.empresa_id, opp.empresa_id_digits);

    const metaLine = [city, cnpj].filter(Boolean).map(escapeHtml).join(' · ');

    const ecosystem = [
      ...parseStores(opp.lojas_utilizadas),
      ...parseLogistics(opp.plataformas_logisticas_utilizadas),
    ];
    const visibleChips = ecosystem.slice(0, 2);
    const extraCount = ecosystem.length - visibleChips.length;
    const chipsHtml =
      visibleChips.length > 0
        ? `<div class="opp-card-chips">
            ${visibleChips.map((chip) => `<span class="opp-chip">${escapeHtml(chip)}</span>`).join('')}
            ${extraCount > 0 ? `<span class="opp-chip opp-chip-more" title="${escapeHtml(ecosystem.slice(2).join(', '))}">+${extraCount}</span>` : ''}
          </div>`
        : '';

    const primaryContact = getPrimaryContact(opp);
    const validityMarkHtml =
      primaryContact?.validity === 'valid'
        ? `<span class="opp-contact-valid-mark" title="Telefone validado" aria-label="Telefone validado"><svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`
        : primaryContact?.validity === 'invalid'
          ? `<span class="opp-contact-invalid-mark" title="Telefone marcado como inválido" aria-label="Telefone inválido"><svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4.25 4.25 11.75 11.75M11.75 4.25 4.25 11.75" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg></span>`
          : '';
    const contactStateClass =
      primaryContact?.validity === 'invalid' ? 'is-invalid' : '';
    const contactTitle =
      primaryContact?.validity === 'valid'
        ? `${primaryContact.value} (validado)`
        : primaryContact?.validity === 'invalid'
          ? `${primaryContact.value} (inválido)`
          : primaryContact?.value || '';

    const contactHtml = primaryContact
      ? `<span class="opp-card-contact ${contactStateClass}" title="${escapeHtml(contactTitle)}">
          ${
            primaryContact.type === 'phone'
              ? `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4.3 2.5h2.1l.9 2.5-1.3 1.1a8.2 8.2 0 0 0 3.9 3.9l1.1-1.3 2.5.9v2.1c0 .7-.6 1.3-1.3 1.3A9.7 9.7 0 0 1 3 3.8c0-.7.6-1.3 1.3-1.3Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>`
              : `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="2.25" y="3.5" width="11.5" height="9" rx="1.6" stroke="currentColor" stroke-width="1.3"/><path d="M2.75 4.5 8 8.5l5.25-4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`
          }
          <span>${escapeHtml(primaryContact.value)}</span>
          ${validityMarkHtml}
        </span>`
      : `<span class="opp-card-contact is-muted">ID ${escapeHtml(idFormatted)}</span>`;

    const ownerAvatar = opp.owner
      ? `<span class="opp-owner-avatar" title="Responsável: ${escapeHtml(`${opp.owner.first_name || ''} ${opp.owner.last_name || ''}`.trim())}">${escapeHtml(getInitials(opp.owner.first_name, opp.owner.last_name))}</span>`
      : '';

    const openTicketsCount = Array.isArray(opp.tickets)
      ? opp.tickets.filter((t) => t?.status === 'monitoring').length
      : 0;
    const ticketsIndicator =
      openTicketsCount > 0
        ? `<span class="opp-ticket-indicator" title="${openTicketsCount === 1 ? '1 ticket em monitoramento' : `${openTicketsCount} tickets em monitoramento`}" aria-label="${openTicketsCount} tickets em monitoramento">
            <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M2.5 5a1.25 1.25 0 0 1 1.25-1.25h8.5A1.25 1.25 0 0 1 13.5 5v1.6a1.4 1.4 0 0 0 0 2.8V11a1.25 1.25 0 0 1-1.25 1.25h-8.5A1.25 1.25 0 0 1 2.5 11V9.4a1.4 1.4 0 0 0 0-2.8V5Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/>
            </svg>
            <span>${openTicketsCount}</span>
          </span>`
        : '';

    const hasNotes = Boolean((opp.notes || '').trim());
    const notesIndicator = hasNotes
      ? `<span class="opp-note-indicator" title="Contém anotações" aria-label="Contém anotações">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M3.5 3.25h9a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-7.5a1 1 0 0 1 1-1ZM5.25 6.25h5.5M5.25 8.75h5.5M5.25 11.25h3.25" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
          </svg>
        </span>`
      : '';

    return `
      <article
        class="opp-card"
        tabindex="0"
        role="button"
        data-opp-id="${opp.id}"
        aria-label="Abrir prospecção ${name}"
      >
        <div class="opp-card-head">
          <h2 class="opp-card-title" title="${name}">${name}</h2>
          ${planHtml}
        </div>

        <p class="opp-card-meta">
          ${metaLine ? `<span class="opp-card-meta-text" title="${metaLine}">${metaLine}</span>` : ''}
          <span class="opp-card-id">ID ${escapeHtml(idFormatted)}</span>
        </p>

        ${chipsHtml}

        <div class="opp-card-footer">
          ${contactHtml}
          <div class="opp-card-footer-right">
            ${ticketsIndicator}
            ${notesIndicator}
            ${ownerAvatar}
            <svg class="opp-card-chevron" width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M6 3.75 10.25 8 6 12.25" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </div>
        </div>
      </article>
    `;
  }

  function render() {
    const filtered = opportunitiesCache.filter((opp) => matchesFilter(opp, searchQuery));

    if (searchQuery) {
      countBadge.textContent = `${filtered.length} de ${opportunitiesCache.length}`;
    } else {
      countBadge.textContent = String(opportunitiesCache.length);
    }

    if (opportunitiesCache.length === 0) {
      gridContainer.classList.remove('is-grid');
      gridContainer.innerHTML = `
        <div class="opp-empty-state">
          <div class="opp-empty-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
              <path d="M5.25 3.25h2.55a1.75 1.75 0 0 1 1.66 1.2l.84 2.52a1.75 1.75 0 0 1-.4 1.78l-1.4 1.45a12.5 12.5 0 0 0 5.3 5.3l1.45-1.4a1.75 1.75 0 0 1 1.78-.4l2.52.84a1.75 1.75 0 0 1 1.2 1.66v2.55a2 2 0 0 1-2 2A15.5 15.5 0 0 1 3.25 5.25a2 2 0 0 1 2-2Z" />
            </svg>
          </div>
          <h2 class="opp-empty-title">Nenhuma prospecção ainda</h2>
          <p class="opp-empty-copy">
            Busque o próximo cliente da fila ou pesquise uma empresa por ID ou CNPJ.
          </p>
          <div class="opp-empty-actions">
            <button class="btn-secondary" type="button" data-action="empty-new-opp">
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M8 3.25V12.75M3.25 8H12.75" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
              </svg>
              <span>Nova prospecção</span>
            </button>
            <button class="btn-primary opp-pull-btn" type="button" data-action="empty-pull-next">
              <span class="opp-pull-icon" data-pull-icon aria-hidden="true">${PULL_NEXT_ICON_SVG}</span>
              <span class="auth-spinner is-hidden" data-pull-spinner aria-hidden="true"></span>
              <span data-pull-label>Buscar próximo</span>
              <span class="opp-queue-badge is-hidden" data-pull-count aria-hidden="true"></span>
            </button>
          </div>
        </div>
      `;
      syncPullButtonState(gridContainer.querySelector('[data-action="empty-pull-next"]'));
      return;
    }

    if (filtered.length === 0) {
      gridContainer.classList.remove('is-grid');
      gridContainer.innerHTML = `
        <div class="opp-empty-state is-compact">
          <h2 class="opp-empty-title">Nenhum resultado para “${escapeHtml(searchQuery)}”</h2>
          <p class="opp-empty-copy">Tente buscar por outro nome, cidade, CNPJ, ID ou ticket.</p>
        </div>
      `;
      return;
    }

    gridContainer.classList.add('is-grid');
    gridContainer.innerHTML = filtered.map(renderCard).join('');
  }

  async function refreshQueueStats() {
    try {
      const stats = await api.queueStats();
      updateQueueHint(stats?.pending_count ?? 0);
    } catch {
      // Non-blocking hint
    }
  }

  async function load() {
    gridContainer.classList.remove('is-grid');
    gridContainer.innerHTML = `
      <div class="opp-loading-state" aria-live="polite">
        <span class="auth-spinner" aria-hidden="true"></span>
        <span>Carregando prospecções…</span>
      </div>
    `;

    try {
      const [{ prospects, users }, queueStats, gotoStatus] = await Promise.all([
        api.list(),
        api.queueStats().catch(() => null),
        api.gotoStatus().catch(() => null),
      ]);
      opportunitiesCache = prospects;
      hasLoaded = true;
      if (Array.isArray(users)) {
        onUsersHydrated?.(users);
      }
      if (queueStats && typeof queueStats.pending_count === 'number') {
        updateQueueHint(queueStats.pending_count);
      }
      if (gotoStatus) {
        updateGoToPill(gotoStatus);
      }
      render();
    } catch (err) {
      gridContainer.classList.remove('is-grid');
      gridContainer.innerHTML = `
        <div class="opp-empty-state is-compact" role="alert">
          <h2 class="opp-empty-title">Não foi possível carregar as prospecções</h2>
          <p class="opp-empty-copy">${escapeHtml(err.message)}</p>
        </div>
      `;
    }
  }

  openCaptureBtn.addEventListener('click', () => captureModal.open());
  pullNextBtn?.addEventListener('click', handlePullNext);

  gotoConnectBtn?.addEventListener('click', async () => {
    if (gotoConnectBtn.disabled) return;
    hideQueueNotice();

    if (gotoConnected) {
      const ok = window.confirm('Deseja desconectar sua conta GoTo Connect do Rev?');
      if (!ok) return;
      gotoConnectBtn.disabled = true;
      try {
        await api.gotoDisconnect();
        updateGoToPill({ connected: false });
      } catch (err) {
        showQueueNotice(err.message || 'Não foi possível desconectar sua conta GoTo.');
      } finally {
        gotoConnectBtn.disabled = false;
      }
      return;
    }

    gotoConnectBtn.disabled = true;
    try {
      const result = await openGoToOAuthPopup(api);
      if (result?.connected) {
        updateGoToPill(result);
      }
    } catch (err) {
      showQueueNotice(err.message || 'Não foi possível conectar sua conta GoTo Connect.');
    } finally {
      gotoConnectBtn.disabled = false;
    }
  });

  queueNoticeEl?.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="dismiss-queue-notice"]')) {
      hideQueueNotice();
      return;
    }
    if (e.target.closest('[data-action="go-queue-import"]')) {
      hideQueueNotice();
      onOpenQueueImport?.();
    }
  });

  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value.trim();
    clearSearchBtn.classList.toggle('is-hidden', !searchQuery);
    render();
  });

  clearSearchBtn.addEventListener('click', () => {
    searchQuery = '';
    searchInput.value = '';
    clearSearchBtn.classList.add('is-hidden');
    render();
    searchInput.focus();
  });

  gridContainer.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="empty-new-opp"]')) {
      captureModal.open();
      return;
    }
    if (e.target.closest('[data-action="empty-pull-next"]')) {
      handlePullNext();
      return;
    }

    const card = e.target.closest('.opp-card[data-opp-id]');
    if (!card) return;
    const id = Number(card.getAttribute('data-opp-id'));
    const opp = opportunitiesCache.find((o) => o.id === id);
    if (opp) drawer.open(opp);
  });

  gridContainer.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const card = e.target.closest('.opp-card[data-opp-id]');
    if (!card) return;
    e.preventDefault();
    const id = Number(card.getAttribute('data-opp-id'));
    const opp = opportunitiesCache.find((o) => o.id === id);
    if (opp) drawer.open(opp);
  });

  function reset() {
    opportunitiesCache = [];
    hasLoaded = false;
    searchQuery = '';
    searchInput.value = '';
    clearSearchBtn.classList.add('is-hidden');
    updateQueueHint(0);
    hideQueueNotice();
    setPullLoading(false);
    gotoConnected = false;
    if (gotoConnectBtn) {
      gotoConnectBtn.classList.add('is-hidden');
      gotoConnectBtn.classList.remove('is-connected');
      gotoConnectBtn.disabled = false;
    }
    captureModal.close();
    drawer.close();
    callDock.forceHangup();
  }

  return {
    ensureLoaded: () => {
      if (!hasLoaded) return load();
      refreshQueueStats();
      refreshGoToStatus();
      return Promise.resolve();
    },
    setQueuePendingCount: (count) => updateQueueHint(count),
    refreshUsers: () => drawer.refreshUsers(),
    reset,
  };
}
