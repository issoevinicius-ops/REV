import { escapeHtml, getInitials } from '../../core/dom.js';
import {
  formatCnpj,
  formatCompanyId,
  formatPlan,
  getPrimaryContact,
  humanizeCompanyName,
  onlyDigits,
  parseLogistics,
  parseStores,
} from './dictionary.js';
import { createOpportunitiesApi } from './opportunities.api.js';
import { createCaptureModal } from './capture.modal.js';
import { createOpportunityDrawer } from './opportunity.drawer.js';

export function createOpportunitiesModule({ apiFetch, getUsers, onUsersHydrated }) {
  const countBadge = document.getElementById('opp-count-badge');
  const searchInput = document.getElementById('opp-search-input');
  const clearSearchBtn = document.getElementById('opp-search-clear-btn');
  const openCaptureBtn = document.getElementById('open-opp-capture-btn');
  const gridContainer = document.getElementById('opp-cards-grid');

  const api = createOpportunitiesApi(apiFetch);

  let opportunitiesCache = [];
  let hasLoaded = false;
  let searchQuery = '';

  const drawer = createOpportunityDrawer({
    api,
    getUsers,
    onUpdated: (updated) => {
      opportunitiesCache = opportunitiesCache.map((item) =>
        item.id === updated.id ? updated : item
      );
      render();
    },
  });

  const captureModal = createCaptureModal({
    api,
    onCaptured: (created) => {
      const exists = opportunitiesCache.some((item) => item.id === created.id);
      if (!exists) {
        opportunitiesCache = [created, ...opportunitiesCache];
      } else {
        opportunitiesCache = opportunitiesCache.map((item) =>
          item.id === created.id ? created : item
        );
      }
      hasLoaded = true;
      render();
    },
    onOpenExisting: ({ id, empresa_id_digits, opportunity }) => {
      const found =
        opportunity ||
        opportunitiesCache.find((o) => (id && o.id === id) || (empresa_id_digits && o.empresa_id_digits === empresa_id_digits));
      if (found) {
        drawer.open(found);
      }
    },
  });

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
    const contactHtml = primaryContact
      ? `<span class="opp-card-contact" title="${escapeHtml(primaryContact.value)}">
          ${
            primaryContact.type === 'phone'
              ? `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4.3 2.5h2.1l.9 2.5-1.3 1.1a8.2 8.2 0 0 0 3.9 3.9l1.1-1.3 2.5.9v2.1c0 .7-.6 1.3-1.3 1.3A9.7 9.7 0 0 1 3 3.8c0-.7.6-1.3 1.3-1.3Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>`
              : `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="2.25" y="3.5" width="11.5" height="9" rx="1.6" stroke="currentColor" stroke-width="1.3"/><path d="M2.75 4.5 8 8.5l5.25-4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`
          }
          <span>${escapeHtml(primaryContact.value)}</span>
        </span>`
      : `<span class="opp-card-contact is-muted">ID ${escapeHtml(idFormatted)}</span>`;

    const ownerAvatar = opp.owner
      ? `<span class="opp-owner-avatar" title="Responsável: ${escapeHtml(`${opp.owner.first_name || ''} ${opp.owner.last_name || ''}`.trim())}">${escapeHtml(getInitials(opp.owner.first_name, opp.owner.last_name))}</span>`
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
        aria-label="Abrir oportunidade ${name}"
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
              <rect x="3" y="7.5" width="18" height="13" rx="2.5" />
              <path d="M8.5 7.5V5.5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v2" />
              <path d="M3 12.5c2.8 1.1 5.8 1.65 9 1.65s6.2-.55 9-1.65" />
            </svg>
          </div>
          <h2 class="opp-empty-title">Nenhuma oportunidade ainda</h2>
          <p class="opp-empty-copy">
            Busque uma empresa da planilha por ID ou CNPJ para puxá-la para o seu painel.
          </p>
          <button class="btn-primary" type="button" data-action="empty-new-opp">
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M8 3.25V12.75M3.25 8H12.75" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
            </svg>
            <span>Nova oportunidade</span>
          </button>
        </div>
      `;
      return;
    }

    if (filtered.length === 0) {
      gridContainer.classList.remove('is-grid');
      gridContainer.innerHTML = `
        <div class="opp-empty-state is-compact">
          <h2 class="opp-empty-title">Nenhum resultado para “${escapeHtml(searchQuery)}”</h2>
          <p class="opp-empty-copy">Tente buscar por outro nome, cidade, CNPJ ou ID.</p>
        </div>
      `;
      return;
    }

    gridContainer.classList.add('is-grid');
    gridContainer.innerHTML = filtered.map(renderCard).join('');
  }

  async function load() {
    gridContainer.classList.remove('is-grid');
    gridContainer.innerHTML = `
      <div class="opp-loading-state" aria-live="polite">
        <span class="auth-spinner" aria-hidden="true"></span>
        <span>Carregando oportunidades…</span>
      </div>
    `;

    try {
      const { opportunities, users } = await api.list();
      opportunitiesCache = opportunities;
      hasLoaded = true;
      if (Array.isArray(users)) {
        onUsersHydrated?.(users);
      }
      render();
    } catch (err) {
      gridContainer.classList.remove('is-grid');
      gridContainer.innerHTML = `
        <div class="opp-empty-state is-compact" role="alert">
          <h2 class="opp-empty-title">Não foi possível carregar as oportunidades</h2>
          <p class="opp-empty-copy">${escapeHtml(err.message)}</p>
        </div>
      `;
    }
  }

  openCaptureBtn.addEventListener('click', () => captureModal.open());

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
    captureModal.close();
    drawer.close();
  }

  return {
    ensureLoaded: () => {
      if (!hasLoaded) return load();
      return Promise.resolve();
    },
    refreshUsers: () => drawer.refreshUsers(),
    reset,
  };
}
