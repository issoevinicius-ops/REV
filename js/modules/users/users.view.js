import { escapeHtml, getInitials } from '../../core/dom.js';

export function createUsersModule({ apiFetch, getCurrentUser, onSelfUpdated, onUsersChanged }) {
  const usersCountBadge = document.getElementById('users-count-badge');
  const usersTbody = document.getElementById('users-tbody');
  const openUserModalBtn = document.getElementById('open-user-modal-btn');

  const modalBackdrop = document.getElementById('user-modal-backdrop');
  const modalTitle = document.getElementById('user-modal-title');
  const closeModalBtn = document.getElementById('close-user-modal-btn');
  const cancelUserBtn = document.getElementById('cancel-user-btn');
  const saveUserBtn = document.getElementById('save-user-btn');
  const userForm = document.getElementById('user-form');

  const inputUserId = document.getElementById('input-user-id');
  const inputFirstName = document.getElementById('input-first-name');
  const inputLastName = document.getElementById('input-last-name');
  const inputEmail = document.getElementById('input-email');
  const chkOpportunities = document.getElementById('chk-module-opportunities');
  const chkSettings = document.getElementById('chk-module-settings');
  const rowModuleSettings = document.getElementById('row-module-settings');
  const settingsLockBadge = document.getElementById('settings-lock-badge');
  const settingsModuleDesc = document.getElementById('settings-module-desc');
  const formErrorMsg = document.getElementById('form-error-msg');

  let usersCache = [];
  let hasLoaded = false;

  function showFormError(msg) {
    if (!msg) {
      formErrorMsg.textContent = '';
      formErrorMsg.classList.add('is-hidden');
      return;
    }
    formErrorMsg.textContent = msg;
    formErrorMsg.classList.remove('is-hidden');
  }

  function setSettingsLock(locked) {
    chkSettings.disabled = locked;
    rowModuleSettings.classList.toggle('is-locked', locked);
    settingsLockBadge.classList.toggle('is-hidden', !locked);
    settingsModuleDesc.textContent = locked
      ? 'Mantido ativo para evitar bloqueio do seu próprio acesso.'
      : 'Gerenciar usuários e permissões de acesso.';
  }

  function openModal(userToEdit = null) {
    showFormError('');
    const currentUser = getCurrentUser();

    if (userToEdit) {
      modalTitle.textContent = 'Editar usuário';
      inputUserId.value = String(userToEdit.id);
      inputFirstName.value = userToEdit.first_name || '';
      inputLastName.value = userToEdit.last_name || '';
      inputEmail.value = userToEdit.email || '';

      const modules = Array.isArray(userToEdit.allowed_modules) ? userToEdit.allowed_modules : [];
      const isSelf = Boolean(currentUser && userToEdit.id === currentUser.id);
      chkOpportunities.checked = modules.includes('opportunities');
      chkSettings.checked = isSelf ? true : modules.includes('settings');
      setSettingsLock(isSelf);
    } else {
      modalTitle.textContent = 'Novo usuário';
      inputUserId.value = '';
      userForm.reset();
      chkOpportunities.checked = true;
      chkSettings.checked = false;
      setSettingsLock(false);
    }
    modalBackdrop.classList.remove('is-hidden');
    requestAnimationFrame(() => inputFirstName.focus());
  }

  function closeModal() {
    modalBackdrop.classList.add('is-hidden');
    setSettingsLock(false);
    showFormError('');
  }

  function renderModulesCell(allowedModules) {
    const modules = Array.isArray(allowedModules) ? allowedModules : [];
    const pills = [];
    if (modules.includes('opportunities')) {
      pills.push('<span class="module-pill">Oportunidades</span>');
    }
    if (modules.includes('settings')) {
      pills.push('<span class="module-pill">Configurações</span>');
    }
    if (pills.length === 0) {
      pills.push('<span class="module-pill is-empty">Sem acesso</span>');
    }
    return `<div class="cell-modules">${pills.join('')}</div>`;
  }

  function render() {
    const currentUser = getCurrentUser();
    usersCountBadge.textContent = String(usersCache.length);

    if (usersCache.length === 0) {
      usersTbody.innerHTML = `
        <tr>
          <td colspan="5" class="table-state-cell">Nenhum usuário cadastrado.</td>
        </tr>
      `;
      return;
    }

    usersTbody.innerHTML = usersCache
      .map((u) => {
        const initials = escapeHtml(getInitials(u.first_name, u.last_name));
        const firstName = escapeHtml(u.first_name);
        const lastName = escapeHtml(u.last_name);
        const email = escapeHtml(u.email);
        const modulesHtml = renderModulesCell(u.allowed_modules);
        const isSelf = currentUser && u.id === currentUser.id;
        const deleteTitle = isSelf
          ? 'Você não pode excluir o usuário autenticado'
          : 'Excluir usuário';
        const deleteDisabledAttr = isSelf ? 'disabled' : '';

        return `
          <tr data-user-id="${u.id}">
            <td>
              <div class="cell-name-wrap">
                <span class="row-avatar" aria-hidden="true">${initials}</span>
                <span>${firstName}</span>
              </div>
            </td>
            <td>${lastName}</td>
            <td class="cell-email">${email}</td>
            <td>${modulesHtml}</td>
            <td class="col-actions">
              <div class="row-actions">
                <button class="row-icon-btn" type="button" data-action="edit" data-id="${u.id}" title="Editar usuário" aria-label="Editar ${firstName}">
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M11.4 2.6a1.414 1.414 0 0 1 2 2L5.5 12.5l-2.75.75.75-2.75L11.4 2.6Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/>
                  </svg>
                </button>
                <button class="row-icon-btn is-danger" type="button" data-action="delete" data-id="${u.id}" title="${deleteTitle}" aria-label="Excluir ${firstName}" ${deleteDisabledAttr}>
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M3.25 4.5H12.75M6.25 4.5V3.25C6.25 2.84 6.59 2.5 7 2.5H9C9.41 2.5 9.75 2.84 9.75 3.25V4.5M4.5 4.5L5 12.75C5.03 13.17 5.38 13.5 5.8 13.5H10.2C10.62 13.5 10.97 13.17 11 12.75L11.5 4.5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function hydrate(users) {
    if (!Array.isArray(users)) return;
    usersCache = users;
    hasLoaded = true;
    render();
    onUsersChanged?.(usersCache);
  }

  async function load() {
    try {
      const res = await apiFetch('/api/users');
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Erro ao carregar usuários.');
      }
      usersCache = Array.isArray(payload.users) ? payload.users : [];
      hasLoaded = true;

      const currentUser = getCurrentUser();
      if (currentUser) {
        const refreshedSelf = usersCache.find((u) => u.id === currentUser.id);
        if (refreshedSelf) {
          onSelfUpdated?.(refreshedSelf);
        }
      }

      render();
      onUsersChanged?.(usersCache);
    } catch (err) {
      usersTbody.innerHTML = `
        <tr>
          <td colspan="5" class="table-state-cell">${escapeHtml(err.message)}</td>
        </tr>
      `;
    }
  }

  openUserModalBtn.addEventListener('click', () => openModal(null));
  closeModalBtn.addEventListener('click', closeModal);
  cancelUserBtn.addEventListener('click', closeModal);
  modalBackdrop.addEventListener('click', (e) => {
    if (e.target === modalBackdrop) closeModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modalBackdrop.classList.contains('is-hidden')) {
      closeModal();
    }
  });

  userForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showFormError('');

    const idVal = inputUserId.value.trim();
    const first_name = inputFirstName.value.trim();
    const last_name = inputLastName.value.trim();
    const email = inputEmail.value.trim().toLowerCase();

    if (!first_name) {
      showFormError('Informe o nome.');
      inputFirstName.focus();
      return;
    }
    if (!last_name) {
      showFormError('Informe o sobrenome.');
      inputLastName.focus();
      return;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showFormError('Informe um e-mail válido.');
      inputEmail.focus();
      return;
    }

    const allowed_modules = [];
    if (chkOpportunities.checked) allowed_modules.push('opportunities');
    if (chkSettings.checked || chkSettings.disabled) allowed_modules.push('settings');

    saveUserBtn.disabled = true;
    saveUserBtn.textContent = 'Salvando...';

    try {
      const isEdit = Boolean(idVal);
      const res = await apiFetch('/api/users', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isEdit
            ? { id: Number(idVal), first_name, last_name, email, allowed_modules }
            : { first_name, last_name, email, allowed_modules }
        ),
      });

      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível salvar o usuário.');
      }

      if (payload.user) {
        if (isEdit) {
          usersCache = usersCache.map((u) => (u.id === payload.user.id ? payload.user : u));
        } else {
          usersCache = [...usersCache, payload.user].sort((a, b) => a.id - b.id);
        }
        hasLoaded = true;

        const currentUser = getCurrentUser();
        if (currentUser && payload.user.id === currentUser.id) {
          onSelfUpdated?.(payload.user);
        }
        render();
        onUsersChanged?.(usersCache);
      } else {
        await load();
      }
      closeModal();
    } catch (err) {
      showFormError(err.message);
    } finally {
      saveUserBtn.disabled = false;
      saveUserBtn.textContent = 'Salvar';
    }
  });

  usersTbody.addEventListener('click', async (e) => {
    const actionBtn = e.target.closest('[data-action]');
    if (!actionBtn || actionBtn.disabled) return;

    const id = Number(actionBtn.getAttribute('data-id'));
    const action = actionBtn.getAttribute('data-action');
    const targetUser = usersCache.find((u) => u.id === id);
    if (!targetUser) return;

    if (action === 'edit') {
      openModal(targetUser);
    } else if (action === 'delete') {
      actionBtn.disabled = true;
      try {
        const res = await apiFetch(`/api/users?id=${id}`, { method: 'DELETE' });
        if (res.ok) {
          usersCache = usersCache.filter((u) => u.id !== id);
          render();
          onUsersChanged?.(usersCache);
        }
      } finally {
        actionBtn.disabled = false;
      }
    }
  });

  function reset() {
    usersCache = [];
    hasLoaded = false;
    closeModal();
  }

  return {
    hydrate,
    ensureLoaded: () => {
      if (!hasLoaded) return load();
      return Promise.resolve();
    },
    getUsers: () => usersCache,
    reset,
  };
}
