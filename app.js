(() => {
  const authGate = document.getElementById('auth-gate');
  const authChecking = document.getElementById('auth-checking');
  const authCard = document.getElementById('auth-card');
  const authErrorBanner = document.getElementById('auth-error-banner');
  const authErrorText = document.getElementById('auth-error-text');
  const authEmailForm = document.getElementById('auth-email-form');
  const authEmailInput = document.getElementById('auth-email-input');
  const btnSendOtp = document.getElementById('btn-send-otp');
  const authOtpForm = document.getElementById('auth-otp-form');
  const authOtpInput = document.getElementById('auth-otp-input');
  const btnVerifyOtp = document.getElementById('btn-verify-otp');
  const btnChangeEmail = document.getElementById('btn-change-email');
  const btnResendOtp = document.getElementById('btn-resend-otp');
  const appShell = document.getElementById('app-shell');

  const userInitialsTopBtn = document.getElementById('user-initials-top');
  const topInitialsText = document.getElementById('top-initials-text');
  const topInitialsTooltip = document.getElementById('top-initials-tooltip');
  const settingsGearBtn = document.getElementById('nav-settings-gear');

  const topbarUserEmail = document.getElementById('topbar-user-email');
  const topbarLogoutBtn = document.getElementById('topbar-logout-btn');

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

  let supabaseClient = null;
  let currentSession = null;
  let currentUser = null;
  let authState = 'checking';
  let pendingOtpEmail = '';
  let isValidatingSession = false;
  let usersCache = [];
  let hasLoadedUsers = false;

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getInitials(firstName, lastName) {
    const f = (firstName || '').trim().charAt(0);
    const l = (lastName || '').trim().charAt(0);
    return (f + l).toUpperCase() || 'U';
  }

  function setAuthState(nextState, errorMessage = '') {
    authState = nextState;
    authGate.setAttribute('data-auth-state', nextState);

    if (nextState === 'checking') {
      authGate.classList.remove('is-hidden');
      authChecking.classList.remove('is-hidden');
      authCard.classList.add('is-hidden');
      authErrorBanner.classList.add('is-hidden');
      appShell.classList.add('is-hidden');
      return;
    }

    if (nextState === 'unauthenticated' || nextState === 'unauthorized') {
      authGate.classList.remove('is-hidden');
      authChecking.classList.add('is-hidden');
      authCard.classList.remove('is-hidden');
      appShell.classList.add('is-hidden');

      authEmailForm.classList.remove('is-hidden');
      authOtpForm.classList.add('is-hidden');
      btnSendOtp.disabled = false;
      btnSendOtp.textContent = 'Enviar código';
      authOtpInput.value = '';

      if (nextState === 'unauthorized' && errorMessage) {
        authErrorText.textContent = errorMessage;
        authErrorBanner.classList.remove('is-hidden');
      } else {
        authErrorBanner.classList.add('is-hidden');
      }
      return;
    }

    if (nextState === 'otp_sent') {
      authGate.classList.remove('is-hidden');
      authChecking.classList.add('is-hidden');
      authCard.classList.remove('is-hidden');
      appShell.classList.add('is-hidden');

      authEmailForm.classList.add('is-hidden');
      authOtpForm.classList.remove('is-hidden');
      btnVerifyOtp.disabled = false;
      btnVerifyOtp.textContent = 'Entrar';
      btnResendOtp.disabled = false;

      if (errorMessage) {
        authErrorText.textContent = errorMessage;
        authErrorBanner.classList.remove('is-hidden');
      } else {
        authErrorBanner.classList.add('is-hidden');
      }
      requestAnimationFrame(() => authOtpInput.focus());
      return;
    }

    if (nextState === 'authenticated') {
      authGate.classList.add('is-hidden');
      appShell.classList.remove('is-hidden');
    }
  }

  function syncAuthenticatedIdentity() {
    if (!currentUser) return;
    const initials = getInitials(currentUser.first_name, currentUser.last_name);
    const fullName = `${currentUser.first_name || ''} ${currentUser.last_name || ''}`.trim();
    const email = currentUser.email || '';

    topInitialsText.textContent = initials;
    topbarUserEmail.textContent = email;
    topbarUserEmail.title = email;

    if (fullName) {
      topInitialsTooltip.textContent = fullName;
      userInitialsTopBtn.setAttribute('aria-label', `${fullName} — Voltar para o início`);
    }
  }

  function resetLocalSessionState() {
    currentSession = null;
    currentUser = null;
    usersCache = [];
    hasLoadedUsers = false;
    topbarUserEmail.textContent = '';
    topbarUserEmail.title = '';
    closeModal();
    returnToHome();
  }

  userInitialsTopBtn.addEventListener('click', returnToHome);

  topbarLogoutBtn.addEventListener('click', async () => {
    resetLocalSessionState();
    if (supabaseClient) {
      await supabaseClient.auth.signOut().catch(() => {});
    }
    setAuthState('unauthenticated');
  });

  // Navigation: Gear opens Configurações -> Usuários
  function openSettingsUsers() {
    settingsGearBtn.classList.add('is-active');
    settingsGearBtn.setAttribute('aria-expanded', 'true');

    idleView.classList.add('is-hidden');
    settingsModule.classList.remove('is-hidden');

    if (window.location.hash !== '#configuracoes/usuarios') {
      history.replaceState(null, '', '#configuracoes/usuarios');
    }

    if (!hasLoadedUsers && currentSession) {
      fetchUsers();
    }
  }

  function returnToHome() {
    settingsGearBtn.classList.remove('is-active');
    settingsGearBtn.setAttribute('aria-expanded', 'false');

    settingsModule.classList.add('is-hidden');
    idleView.classList.remove('is-hidden');

    if (window.location.hash) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }

  settingsGearBtn.addEventListener('click', openSettingsUsers);

  // Authenticated Fetch Helper
  async function apiFetch(url, options = {}) {
    if (!currentSession?.access_token) {
      throw new Error('Sessão expirada.');
    }

    const headers = new Headers(options.headers || {});
    headers.set('Authorization', `Bearer ${currentSession.access_token}`);

    const res = await fetch(url, { ...options, headers });
    if (res.status === 401) {
      resetLocalSessionState();
      if (supabaseClient) {
        await supabaseClient.auth.signOut().catch(() => {});
      }
      setAuthState('unauthenticated');
      throw new Error('Sessão expirada. Entre novamente.');
    }

    return res;
  }

  // Render Users List
  function renderUsers() {
    usersCountBadge.textContent = String(usersCache.length);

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

  async function fetchUsers() {
    try {
      const res = await apiFetch('/api/users');
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Erro ao carregar usuários.');
      }
      usersCache = Array.isArray(payload.users) ? payload.users : [];
      hasLoadedUsers = true;

      if (currentUser) {
        const refreshedSelf = usersCache.find((u) => u.id === currentUser.id);
        if (refreshedSelf) {
          currentUser = refreshedSelf;
          syncAuthenticatedIdentity();
        }
      }

      renderUsers();
    } catch (err) {
      usersTbody.innerHTML = `
        <tr>
          <td colspan="4" class="table-state-cell">${escapeHtml(err.message)}</td>
        </tr>
      `;
    }
  }

  // Modal Open / Close / Create / Edit / Delete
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
      const res = await apiFetch('/api/users', {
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

      if (payload.user) {
        if (isEdit) {
          usersCache = usersCache.map((u) => (u.id === payload.user.id ? payload.user : u));
        } else {
          usersCache = [...usersCache, payload.user].sort((a, b) => a.id - b.id);
        }
        hasLoadedUsers = true;
        if (currentUser && payload.user.id === currentUser.id) {
          currentUser = payload.user;
          syncAuthenticatedIdentity();
        }
        renderUsers();
      } else {
        await fetchUsers();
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
          renderUsers();
        }
      } finally {
        actionBtn.disabled = false;
      }
    }
  });

  // Email OTP Authentication Flow
  async function validateSessionWithBackend(session) {
    if (!session?.access_token) {
      resetLocalSessionState();
      setAuthState('unauthenticated');
      return;
    }

    if (isValidatingSession) return;
    isValidatingSession = true;

    try {
      const needsUsersOnBoot = window.location.hash === '#configuracoes/usuarios';
      const sessionUrl = needsUsersOnBoot ? '/api/session?include=users' : '/api/session';
      const res = await fetch(sessionUrl, {
        method: 'GET',
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const payload = await res.json().catch(() => ({}));

      if (res.ok && payload.user) {
        currentSession = session;
        currentUser = payload.user;
        pendingOtpEmail = '';

        if (Array.isArray(payload.users)) {
          usersCache = payload.users;
          hasLoadedUsers = true;
          renderUsers();
        }

        syncAuthenticatedIdentity();
        setAuthState('authenticated');

        if (needsUsersOnBoot) {
          openSettingsUsers();
        }
        return;
      }

      resetLocalSessionState();
      if (res.status === 403) {
        setAuthState('unauthorized', payload.error || 'Este e-mail não está cadastrado no Rev.');
      } else {
        setAuthState('unauthenticated');
      }
      await supabaseClient.auth.signOut().catch(() => {});
    } catch {
      setAuthState('unauthorized', 'Não foi possível validar sua sessão. Tente novamente.');
    } finally {
      isValidatingSession = false;
    }
  }

  async function sendOtpCode(email) {
    const res = await fetch('/api/auth/send-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });

    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = payload.error || 'Não foi possível enviar o código. Tente novamente.';
      setAuthState(authState === 'otp_sent' ? 'otp_sent' : 'unauthorized', msg);
      return;
    }

    pendingOtpEmail = email;
    setAuthState('otp_sent');
  }

  authEmailForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = authEmailInput.value.trim().toLowerCase();

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setAuthState('unauthorized', 'Informe um e-mail válido.');
      authEmailInput.focus();
      return;
    }

    btnSendOtp.disabled = true;
    btnSendOtp.textContent = 'Enviando…';

    try {
      await sendOtpCode(email);
    } catch {
      setAuthState('unauthorized', 'Não foi possível enviar o código. Tente novamente.');
    }
  });

  authOtpForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!supabaseClient || !pendingOtpEmail) return;

    const token = authOtpInput.value.replace(/\D/g, '').trim();
    if (token.length < 6 || token.length > 8) {
      setAuthState('otp_sent', 'Informe o código de verificação enviado para o seu e-mail.');
      return;
    }

    btnVerifyOtp.disabled = true;
    btnVerifyOtp.textContent = 'Verificando…';

    try {
      const { data, error } = await supabaseClient.auth.verifyOtp({
        email: pendingOtpEmail,
        token,
        type: 'email',
      });

      if (error || !data?.session) {
        setAuthState('otp_sent', 'Código inválido ou expirado. Tente novamente.');
        return;
      }

      await validateSessionWithBackend(data.session);
    } catch {
      setAuthState('otp_sent', 'Erro ao verificar o código. Tente novamente.');
    }
  });

  btnChangeEmail.addEventListener('click', () => {
    pendingOtpEmail = '';
    setAuthState('unauthenticated');
    requestAnimationFrame(() => authEmailInput.focus());
  });

  btnResendOtp.addEventListener('click', async () => {
    if (!pendingOtpEmail || !supabaseClient) return;
    btnResendOtp.disabled = true;
    btnResendOtp.textContent = 'Reenviando…';
    try {
      await sendOtpCode(pendingOtpEmail);
    } catch {
      setAuthState('otp_sent', 'Não foi possível reenviar o código. Tente novamente.');
    } finally {
      btnResendOtp.disabled = false;
      btnResendOtp.textContent = 'Reenviar código';
    }
  });

  const AUTH_CONFIG_STORAGE_KEY = 'rev_auth_config';

  function isValidAuthConfig(cfg) {
    if (!cfg || typeof cfg.supabaseUrl !== 'string' || typeof cfg.supabaseKey !== 'string') {
      return false;
    }
    if (!cfg.supabaseKey.trim()) return false;
    try {
      const parsed = new URL(cfg.supabaseUrl);
      return parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }

  function readCachedAuthConfig() {
    try {
      const raw = localStorage.getItem(AUTH_CONFIG_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return isValidAuthConfig(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  function writeCachedAuthConfig(cfg) {
    try {
      if (isValidAuthConfig(cfg)) {
        localStorage.setItem(
          AUTH_CONFIG_STORAGE_KEY,
          JSON.stringify({ supabaseUrl: cfg.supabaseUrl, supabaseKey: cfg.supabaseKey })
        );
      }
    } catch {
      // Ignore storage quota / private mode errors
    }
  }

  async function fetchFreshAuthConfig() {
    const cfgRes = await fetch('/api/auth-config');
    const cfg = await cfgRes.json().catch(() => ({}));
    if (!cfgRes.ok || !isValidAuthConfig(cfg)) {
      return null;
    }
    writeCachedAuthConfig(cfg);
    return cfg;
  }

  async function bootstrapAuth() {
    setAuthState('checking');

    try {
      const cachedCfg = readCachedAuthConfig();
      const cfg = cachedCfg || (await fetchFreshAuthConfig());

      if (!cfg || !window.supabase?.createClient) {
        setAuthState('unauthorized', 'Configuração de autenticação indisponível.');
        return;
      }

      // Revalidate config in background if served from localStorage cache (SWR)
      if (cachedCfg) {
        fetchFreshAuthConfig()
          .then((freshCfg) => {
            if (!freshCfg) return;
            if (freshCfg.supabaseUrl !== cachedCfg.supabaseUrl) {
              resetLocalSessionState();
              if (supabaseClient) {
                supabaseClient.auth.signOut().catch(() => {});
              }
              setAuthState('unauthenticated');
            }
          })
          .catch(() => {});
      }

      supabaseClient = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
        auth: {
          flowType: 'pkce',
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: true,
        },
      });

      supabaseClient.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT') {
          if (authState !== 'unauthorized') {
            resetLocalSessionState();
            setAuthState('unauthenticated');
          }
          return;
        }

        if (event === 'TOKEN_REFRESHED' && session) {
          currentSession = session;
          return;
        }

        if (event === 'SIGNED_IN' && session && authState !== 'authenticated') {
          validateSessionWithBackend(session);
        }
      });

      const { data, error } = await supabaseClient.auth.getSession();
      if (error || !data?.session) {
        setAuthState('unauthenticated');
        return;
      }

      await validateSessionWithBackend(data.session);
    } catch {
      setAuthState('unauthorized', 'Erro ao inicializar autenticação.');
    }
  }

  bootstrapAuth();
})();
