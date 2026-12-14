import { escapeHtml } from '../../core/dom.js';
import {
  formatCnpj,
  formatCompanyId,
  formatPlan,
  humanizeCompanyName,
  onlyDigits,
  parseLogistics,
  parseStores,
} from './dictionary.js';

export function createCaptureModal({ api, onCaptured, onOpenExisting }) {
  const backdrop = document.getElementById('opp-capture-backdrop');
  const closeBtn = document.getElementById('close-opp-capture-btn');
  const form = document.getElementById('opp-lookup-form');
  const input = document.getElementById('opp-lookup-input');
  const modePill = document.getElementById('opp-lookup-mode-pill');
  const submitBtn = document.getElementById('opp-lookup-submit-btn');
  const resultsWrap = document.getElementById('opp-lookup-results');

  let lastResults = [];
  let isSearching = false;

  function updateModeIndicator() {
    const digits = onlyDigits(input.value);
    if (!digits) {
      modePill.textContent = '';
      modePill.classList.add('is-hidden');
      return;
    }
    modePill.textContent = digits.length === 14 ? 'CNPJ' : 'ID';
    modePill.classList.remove('is-hidden');
  }

  function renderIdleState() {
    resultsWrap.innerHTML = `
      <div class="lookup-empty-state">
        <p class="lookup-empty-title">Digite o ID da empresa ou o CNPJ</p>
        <p class="lookup-empty-copy">
          Aceita com ou sem pontuação. Cada ID da planilha pode ser puxado para o Rev apenas uma vez.
        </p>
      </div>
    `;
  }

  function renderLoadingState() {
    resultsWrap.innerHTML = `
      <div class="lookup-loading-state" aria-live="polite">
        <span class="auth-spinner" aria-hidden="true"></span>
        <span>Buscando na planilha…</span>
      </div>
    `;
  }

  function renderErrorState(message) {
    resultsWrap.innerHTML = `
      <div class="lookup-alert-state" role="alert">
        <p>${escapeHtml(message)}</p>
      </div>
    `;
  }

  function renderResults(results, mode) {
    lastResults = results;

    if (results.length === 0) {
      resultsWrap.innerHTML = `
        <div class="lookup-empty-state">
          <p class="lookup-empty-title">Nenhuma empresa encontrada</p>
          <p class="lookup-empty-copy">
            Verifique os dígitos do ${mode === 'cnpj' ? 'CNPJ' : 'ID'} informado e tente novamente.
          </p>
        </div>
      `;
      return;
    }

    const headerLabel =
      results.length === 1
        ? '1 empresa encontrada'
        : `${results.length} empresas encontradas para este ${mode === 'cnpj' ? 'CNPJ' : 'ID'}`;

    const cardsHtml = results
      .map((item, idx) => {
        const name = escapeHtml(humanizeCompanyName(item.empresa_nome));
        const plan = formatPlan(item.empresa_plano);
        const planHtml = plan.label
          ? `<span class="plan-pill tone-${escapeHtml(plan.tone)}">${escapeHtml(plan.label)}</span>`
          : '';

        const idLabel = escapeHtml(formatCompanyId(item.empresa_id, item.empresa_id_digits));
        const cnpjLabel = escapeHtml(formatCnpj(item.empresa_cnpj, item.empresa_cnpj_digits));
        const cityLabel = escapeHtml(item.empresa_cidade || '');

        const metaParts = [`<strong class="lookup-id-strong">ID ${idLabel}</strong>`];
        if (cnpjLabel) metaParts.push(cnpjLabel);
        if (cityLabel) metaParts.push(cityLabel);

        const ecosystem = [
          ...parseStores(item.lojas_utilizadas),
          ...parseLogistics(item.plataformas_logisticas_utilizadas),
        ];
        const visibleChips = ecosystem.slice(0, 3);
        const extraCount = ecosystem.length - visibleChips.length;
        const chipsHtml =
          visibleChips.length > 0
            ? `<div class="lookup-chips">${visibleChips
                .map((c) => `<span class="opp-chip">${escapeHtml(c)}</span>`)
                .join('')}${
                extraCount > 0 ? `<span class="opp-chip opp-chip-more">+${extraCount}</span>` : ''
              }</div>`
            : '';

        const actionHtml = item.already_imported
          ? `
            <div class="lookup-card-actions is-imported">
              <span class="imported-badge">Já adicionada</span>
              <button
                class="btn-secondary btn-compact"
                type="button"
                data-lookup-action="open"
                data-opportunity-id="${item.opportunity_id || ''}"
                data-empresa-id-digits="${escapeHtml(item.empresa_id_digits)}"
              >
                Abrir
              </button>
            </div>
          `
          : `
            <div class="lookup-card-actions">
              <button
                class="btn-primary btn-compact"
                type="button"
                data-lookup-action="import"
                data-index="${idx}"
              >
                Adicionar
              </button>
            </div>
          `;

        return `
          <article class="lookup-result-card ${item.already_imported ? 'is-imported' : ''}">
            <div class="lookup-card-info">
              <div class="lookup-card-title-row">
                <h3 class="lookup-card-name">${name}</h3>
                ${planHtml}
              </div>
              <p class="lookup-card-meta">${metaParts.join(' <span aria-hidden="true">·</span> ')}</p>
              ${chipsHtml}
            </div>
            ${actionHtml}
          </article>
        `;
      })
      .join('');

    resultsWrap.innerHTML = `
      <div class="lookup-results-header">${escapeHtml(headerLabel)}</div>
      <div class="lookup-results-list">${cardsHtml}</div>
    `;
  }

  function open() {
    lastResults = [];
    input.value = '';
    updateModeIndicator();
    renderIdleState();
    backdrop.classList.remove('is-hidden');
    requestAnimationFrame(() => input.focus());
  }

  function close() {
    backdrop.classList.add('is-hidden');
  }

  input.addEventListener('input', updateModeIndicator);
  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !backdrop.classList.contains('is-hidden')) {
      close();
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (isSearching) return;

    const raw = input.value.trim();
    const digits = onlyDigits(raw);
    if (!digits || digits.length < 2) {
      renderErrorState('Informe um ID da empresa ou um CNPJ válido para buscar.');
      input.focus();
      return;
    }

    isSearching = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Buscando…';
    renderLoadingState();

    try {
      const payload = await api.lookup(raw);
      renderResults(Array.isArray(payload.results) ? payload.results : [], payload.mode);
    } catch (err) {
      renderErrorState(err.message || 'Erro ao buscar na planilha.');
    } finally {
      isSearching = false;
      submitBtn.disabled = false;
      submitBtn.textContent = 'Buscar';
    }
  });

  resultsWrap.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-lookup-action]');
    if (!btn || btn.disabled) return;

    const action = btn.getAttribute('data-lookup-action');

    if (action === 'open') {
      const oppId = Number(btn.getAttribute('data-opportunity-id'));
      const empDigits = btn.getAttribute('data-empresa-id-digits') || '';
      close();
      onOpenExisting?.({ id: oppId, empresa_id_digits: empDigits });
      return;
    }

    if (action === 'import') {
      const idx = Number(btn.getAttribute('data-index'));
      const item = lastResults[idx];
      if (!item) return;

      btn.disabled = true;
      btn.textContent = 'Adicionando…';

      try {
        const created = await api.create({ empresa_id: item.empresa_id_digits });
        item.already_imported = true;
        item.opportunity_id = created.id;
        onCaptured?.(created);

        // If single result, close modal and jump straight to the new opportunity drawer
        if (lastResults.length === 1) {
          close();
          onOpenExisting?.({ id: created.id, opportunity: created });
        } else {
          // Multiple accounts for the same CNPJ: keep modal open so user can import others or click Abrir
          renderResults(lastResults, 'cnpj');
        }
      } catch (err) {
        if (err.status === 409) {
          item.already_imported = true;
          item.opportunity_id = err.opportunity_id || err.opportunity?.id || null;
          if (err.opportunity) {
            onCaptured?.(err.opportunity);
          }
          renderResults(lastResults, lastResults.length > 1 ? 'cnpj' : 'id');
        } else {
          btn.disabled = false;
          btn.textContent = 'Adicionar';
          renderErrorState(err.message || 'Não foi possível adicionar a oportunidade.');
        }
      }
    }
  });

  return {
    open,
    close,
  };
}
