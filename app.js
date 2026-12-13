(() => {
  const userInitialsTopBtn = document.getElementById('user-initials-top');
  const topInitialsText = document.getElementById('top-initials-text');
  const topInitialsTooltip = document.getElementById('top-initials-tooltip');
  const settingsGearBtn = document.getElementById('nav-settings-gear');

  const topbarModuleLabel = document.getElementById('topbar-module-label');
  const topbarSep = document.getElementById('topbar-sep');
  const topbarSubmoduleLabel = document.getElementById('topbar-submodule-label');

  const idleView = document.getElementById('idle-view');
  const settingsModule = document.getElementById('settings-module');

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
  const formErrorMsg = document.getElementById('form-error-msg');

  let usersCache = [];
  let hasLoadedUsers = false;

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str ?? '';
    return div.innerHTML;
  }

  function getInitials(firstName, lastName) {
    const f = (firstName || '').trim().charAt(0);
    const l = (lastName || '').trim().charAt(0);
    return (f + l).toUpperCase() || 'U';
  }

  function syncTopUserInitials() {
    const primaryUser = usersCache[0];
    if (!primaryUser) return;

    const initials = getInitials(primaryUser.first_name, primaryUser.last_name);
    const fullName = `${primaryUser.first_name || ''} ${primaryUser.last_name || ''}`.trim();
    topInitialsText.textContent = initials;
    if (fullName) {
      topInitialsTooltip.textContent = fullName;
      userInitialsTopBtn.setAttribute('aria-label', fullName);
    }
  }

  // 1. Navigation: Gear opens Configurações -> Usuários
  function openSettingsUsers() {
    settingsGearBtn.classList.add('is-active');
    settingsGearBtn.setAttribute('aria-expanded', 'true');

    topbarModuleLabel.textContent = 'Configurações';
    topbarSep.classList.remove('is-hidden');
    topbarSubmoduleLabel.classList.remove('is-hidden');
    topbarSubmoduleLabel.textContent = 'Usuários';

    idleView.classList.add('is-hidden');
    settingsModule.classList.remove('is-hidden');

    if (window.location.hash !== '#configuracoes/usuarios') {
      history.replaceState(null, '', '#configuracoes/usuarios');
    }

    if (!hasLoadedUsers) {
      fetchUsers();
    }
  }

  function returnToHome() {
    settingsGearBtn.classList.remove('is-active');
    settingsGearBtn.setAttribute('aria-expanded', 'false');

    topbarModuleLabel.textContent = 'Sistema';
    topbarSep.classList.add('is-hidden');
    topbarSubmoduleLabel.classList.add('is-hidden');

    settingsModule.classList.add('is-hidden');
    idleView.classList.remove('is-hidden');

    if (window.location.hash) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }

  settingsGearBtn.addEventListener('click', openSettingsUsers);
  userInitialsTopBtn.addEventListener('click', returnToHome);

  // 2. Render Users List
  function renderUsers() {
    usersCountBadge.textContent = String(usersCache.length);
    syncTopUserInitials();

    if (usersCache.length === 0) {
      usersTbody.innerHTML = `
        <tr>
          <td colspan="4" class="table-state-cell">Nenhum usuário cadastrado.</td>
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
            <td class="col-actions">
              <div class="row-actions">
                <button class="row-icon-btn" type="button" data-action="edit" data-id="${u.id}" title="Editar usuário" aria-label="Editar ${firstName}">
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M11.4 2.6a1.414 1.414 0 0 1 2 2L5.5 12.5l-2.75.75.75-2.75L11.4 2.6Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/>
                  </svg>
                </button>
                <button class="row-icon-btn is-danger" type="button" data-action="delete" data-id="${u.id}" title="Excluir usuário" aria-label="Excluir ${firstName}">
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

  async function fetchUsers() {
    try {
      const res = await fetch('/api/users');
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Erro ao carregar usuários.');
      }
      usersCache = Array.isArray(payload.users) ? payload.users : [];
      hasLoadedUsers = true;
      renderUsers();
    } catch (err) {
      usersTbody.innerHTML = `
        <tr>
          <td colspan="4" class="table-state-cell">${escapeHtml(err.message)}</td>
        </tr>
      `;
    }
  }

  // 3. Modal Open / Close / Create / Edit / Delete
  function showFormError(msg) {
    if (!msg) {
      formErrorMsg.textContent = '';
      formErrorMsg.classList.add('is-hidden');
      return;
    }
    formErrorMsg.textContent = msg;
    formErrorMsg.classList.remove('is-hidden');
  }

  function openModal(userToEdit = null) {
    showFormError('');
    if (userToEdit) {
      modalTitle.textContent = 'Editar usuário';
      inputUserId.value = String(userToEdit.id);
      inputFirstName.value = userToEdit.first_name || '';
      inputLastName.value = userToEdit.last_name || '';
      inputEmail.value = userToEdit.email || '';
    } else {
      modalTitle.textContent = 'Novo usuário';
      inputUserId.value = '';
      userForm.reset();
    }
    modalBackdrop.classList.remove('is-hidden');
    requestAnimationFrame(() => inputFirstName.focus());
  }

  function closeModal() {
    modalBackdrop.classList.add('is-hidden');
    showFormError('');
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

    saveUserBtn.disabled = true;
    saveUserBtn.textContent = 'Salvando...';

    try {
      const isEdit = Boolean(idVal);
      const res = await fetch('/api/users', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isEdit ? { id: Number(idVal), first_name, last_name, email } : { first_name, last_name, email }
        ),
      });

      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Não foi possível salvar o usuário.');
      }

      await fetchUsers();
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
    if (!actionBtn) return;

    const id = Number(actionBtn.getAttribute('data-id'));
    const action = actionBtn.getAttribute('data-action');
    const targetUser = usersCache.find((u) => u.id === id);
    if (!targetUser) return;

    if (action === 'edit') {
      openModal(targetUser);
    } else if (action === 'delete') {
      actionBtn.disabled = true;
      try {
        const res = await fetch(`/api/users?id=${id}`, { method: 'DELETE' });
        if (res.ok) {
          usersCache = usersCache.filter((u) => u.id !== id);
          renderUsers();
        }
      } finally {
        actionBtn.disabled = false;
      }
    }
  });

  // Sync top initials dynamically from backend on load
  fetchUsers();

  if (window.location.hash === '#configuracoes/usuarios') {
    openSettingsUsers();
  }
})();
