import { getInitials } from './dom.js';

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

export function createAuthController({ onAuthenticated, onSignedOut }) {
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
  const topbarUserEmail = document.getElementById('topbar-user-email');
  const topbarLogoutBtn = document.getElementById('topbar-logout-btn');

  let supabaseClient = null;
  let currentSession = null;
  let currentUser = null;
  let authState = 'checking';
  let pendingOtpEmail = '';
  let isValidatingSession = false;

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

  function syncAuthenticatedIdentity(user = currentUser) {
    if (!user) return;
    currentUser = user;
    const initials = getInitials(user.first_name, user.last_name);
    const fullName = `${user.first_name || ''} ${user.last_name || ''}`.trim();
    const email = user.email || '';

    topInitialsText.textContent = initials;
    topbarUserEmail.textContent = email;
    topbarUserEmail.title = email;

    if (fullName) {
      topInitialsTooltip.textContent = fullName;
      userInitialsTopBtn.setAttribute('aria-label', `${fullName} — Ir para Oportunidades`);
    }
  }

  function clearLocalState() {
    currentSession = null;
    currentUser = null;
    topbarUserEmail.textContent = '';
    topbarUserEmail.title = '';
    onSignedOut();
  }

  async function signOutAndReset() {
    clearLocalState();
    if (supabaseClient) {
      await supabaseClient.auth.signOut().catch(() => {});
    }
    setAuthState('unauthenticated');
  }

  topbarLogoutBtn.addEventListener('click', signOutAndReset);

  async function validateSessionWithBackend(session) {
    if (!session?.access_token) {
      clearLocalState();
      setAuthState('unauthenticated');
      return;
    }

    if (isValidatingSession) return;
    isValidatingSession = true;

    try {
      // Include users on boot so both Configurações -> Usuários and Responsável selects are ready
      const res = await fetch('/api/session?include=users', {
        method: 'GET',
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const payload = await res.json().catch(() => ({}));

      if (res.ok && payload.user) {
        currentSession = session;
        currentUser = payload.user;
        pendingOtpEmail = '';

        syncAuthenticatedIdentity(currentUser);
        setAuthState('authenticated');
        onAuthenticated({
          user: currentUser,
          users: Array.isArray(payload.users) ? payload.users : null,
        });
        return;
      }

      clearLocalState();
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

  async function bootstrap() {
    setAuthState('checking');

    try {
      const cachedCfg = readCachedAuthConfig();
      const cfg = cachedCfg || (await fetchFreshAuthConfig());

      if (!cfg || !window.supabase?.createClient) {
        setAuthState('unauthorized', 'Configuração de autenticação indisponível.');
        return;
      }

      if (cachedCfg) {
        fetchFreshAuthConfig()
          .then((freshCfg) => {
            if (!freshCfg) return;
            if (freshCfg.supabaseUrl !== cachedCfg.supabaseUrl) {
              signOutAndReset();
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
            clearLocalState();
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

  return {
    bootstrap,
    getAccessToken: () => currentSession?.access_token || '',
    getCurrentUser: () => currentUser,
    syncAuthenticatedIdentity,
    signOutAndReset,
  };
}
