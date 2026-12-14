import { copyToClipboard, escapeHtml } from '../../core/dom.js';
import {
  deduplicateEmails,
  deduplicatePhones,
  formatCnpj,
  formatCompanyId,
  formatPlan,
  formatShortDate,
  humanizeCompanyName,
  parseLogistics,
  parseStores,
} from './dictionary.js';

export function createOpportunityDrawer({ api, getUsers, onUpdated }) {
  const backdrop = document.getElementById('opp-drawer-backdrop');
  const closeBtn = document.getElementById('close-opp-drawer-btn');
  const planBadge = document.getElementById('opp-drawer-plan');
  const titleEl = document.getElementById('opp-drawer-title');
  const metaRow = document.getElementById('opp-drawer-meta');
  const contactsList = document.getElementById('opp-drawer-contacts');
  const storesWrap = document.getElementById('opp-drawer-stores');
  const logisticsWrap = document.getElementById('opp-drawer-logistics');
  const originEl = document.getElementById('opp-drawer-origin');

  const form = document.getElementById('opp-drawer-form');
  const ownerSelect = document.getElementById('opp-drawer-owner');
  const notesInput = document.getElementById('opp-drawer-notes');
  const statusEl = document.getElementById('opp-drawer-status');
  const cancelBtn = document.getElementById('opp-drawer-cancel-btn');
  const saveBtn = document.getElementById('opp-drawer-save-btn');

  let activeOpportunity = null;
  let isSaving = false;

  function setStatus(text, isError = false) {
    statusEl.textContent = text || '';
    statusEl.classList.toggle('is-error', Boolean(isError));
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

  function renderDrawer(opp) {
    activeOpportunity = opp;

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

    const copyIconSvg = `
      <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="5.25" y="5.25" width="8" height="8" rx="1.6" stroke="currentColor" stroke-width="1.35" />
        <path d="M10.75 5.25V3.75C10.75 3.2 10.3 2.75 9.75 2.75H3.75C3.2 2.75 2.75 3.2 2.75 3.75V9.75C2.75 10.3 3.2 10.75 3.75 10.75H5.25" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" />
      </svg>
    `;

    const metaItems = [
      `<button class="copy-chip" type="button" data-copy="${escapeHtml(opp.empresa_id_digits || idFormatted)}" title="Copiar ID">
        <span>ID ${escapeHtml(idFormatted)}</span>
        ${copyIconSvg}
      </button>`,
    ];

    if (cnpjFormatted) {
      metaItems.push(
        `<button class="copy-chip" type="button" data-copy="${escapeHtml(cnpjFormatted)}" title="Copiar CNPJ">
          <span>${escapeHtml(cnpjFormatted)}</span>
          ${copyIconSvg}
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

    // Deduplicated Contacts
    const phones = deduplicatePhones({
      mobile: opp.empresa_celular,
      registrationMobile: opp.empresa_celular_inscricao,
      phone: opp.empresa_fone,
    });
    const emails = deduplicateEmails(opp.empresa_email, opp.email_usuario_admin);

    const contactRows = [];

    for (const p of phones) {
      const waBtn = p.whatsappUrl
        ? `<a class="contact-action-btn is-whatsapp" href="${escapeHtml(p.whatsappUrl)}" target="_blank" rel="noopener noreferrer" title="Abrir no WhatsApp" aria-label="Abrir WhatsApp para ${escapeHtml(p.value)}">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M8 2.25a5.75 5.75 0 0 0-4.96 8.65l-.79 2.85 2.93-.77A5.75 5.75 0 1 0 8 2.25Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" />
              <path d="M6.2 5.95c.15-.3.32-.3.48-.3h.35c.12 0 .26.05.33.24l.42 1.02c.06.15.03.32-.08.44l-.28.32a.25.25 0 0 0-.03.28c.24.44.62.86 1.12 1.18a.25.25 0 0 0 .28-.02l.36-.34c.12-.11.29-.14.44-.08l.97.46c.18.08.23.22.22.35l-.04.35c-.03.26-.25.56-.62.66-.56.15-1.45.06-2.45-.58-1.02-.65-1.7-1.6-1.88-2.32-.16-.62.08-1.26.38-1.66Z" fill="currentColor" />
            </svg>
          </a>`
        : '';

      contactRows.push(`
        <div class="contact-row">
          <div class="contact-row-main">
            <span class="contact-value">${escapeHtml(p.value)}</span>
            <span class="contact-tag">${escapeHtml(p.tag)}</span>
          </div>
          <div class="contact-row-actions">
            ${waBtn}
            <button class="contact-action-btn" type="button" data-copy="${escapeHtml(p.value)}" title="Copiar telefone" aria-label="Copiar ${escapeHtml(p.value)}">
              ${copyIconSvg}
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
            <a class="contact-action-btn" href="mailto:${encodeURIComponent(em.value)}" title="Enviar e-mail" aria-label="Enviar e-mail para ${escapeHtml(em.value)}">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <rect x="2.25" y="3.5" width="11.5" height="9" rx="1.75" stroke="currentColor" stroke-width="1.35" />
                <path d="M2.75 4.5 8 8.5l5.25-4" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </a>
            <button class="contact-action-btn" type="button" data-copy="${escapeHtml(em.value)}" title="Copiar e-mail" aria-label="Copiar ${escapeHtml(em.value)}">
              ${copyIconSvg}
            </button>
          </div>
        </div>
      `);
    }

    contactsList.innerHTML =
      contactRows.length > 0
        ? contactRows.join('')
        : '<p class="drawer-empty-note">Nenhum contato informado na planilha.</p>';

    // Stores & Logistics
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

    // Origin info
    const importedDate = formatShortDate(opp.created_at);
    const createdByName = opp.created_by
      ? `${opp.created_by.first_name || ''} ${opp.created_by.last_name || ''}`.trim()
      : '';
    originEl.textContent = createdByName
      ? `Adicionada em ${importedDate} por ${createdByName}`
      : importedDate
        ? `Adicionada em ${importedDate}`
        : '';

    // Editable work fields
    populateOwnerSelect(opp.owner_user_id);
    notesInput.value = opp.notes || '';
    setStatus('');
    saveBtn.disabled = false;
    saveBtn.textContent = 'Salvar';
  }

  function open(opp) {
    if (!opp) return;
    renderDrawer(opp);
    backdrop.classList.remove('is-hidden');
  }

  function close() {
    backdrop.classList.add('is-hidden');
    activeOpportunity = null;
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

  // One-click copy delegation inside Drawer
  backdrop.addEventListener('click', async (e) => {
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

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeOpportunity || isSaving) return;

    isSaving = true;
    saveBtn.disabled = true;
    saveBtn.textContent = 'Salvando…';
    setStatus('');

    try {
      const ownerVal = ownerSelect.value ? Number(ownerSelect.value) : null;
      const notesVal = notesInput.value;

      const updated = await api.update({
        id: activeOpportunity.id,
        owner_user_id: ownerVal,
        notes: notesVal,
      });

      activeOpportunity = updated;
      onUpdated?.(updated);
      setStatus('Alterações salvas.');
    } catch (err) {
      setStatus(err.message || 'Erro ao salvar.', true);
    } finally {
      isSaving = false;
      saveBtn.disabled = false;
      saveBtn.textContent = 'Salvar';
    }
  });

  return {
    open,
    close,
    refreshUsers: () => {
      if (activeOpportunity) {
        populateOwnerSelect(activeOpportunity.owner_user_id);
      }
    },
  };
}
