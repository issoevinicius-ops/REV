import { createApiClient } from './core/api.js';
import { createAuthController } from './core/auth.js';
import { createUsersModule } from './modules/users/users.view.js';
import { createOpportunitiesModule } from './modules/opportunities/opportunities.view.js';

const userInitialsTopBtn = document.getElementById('user-initials-top');
const navOpportunitiesBtn = document.getElementById('nav-opportunities');
const settingsGearBtn = document.getElementById('nav-settings-gear');

const opportunitiesModuleEl = document.getElementById('opportunities-module');
const settingsModuleEl = document.getElementById('settings-module');
const topbarModuleTitleEl = document.getElementById('topbar-module-title');
const oppCountBadgeEl = document.getElementById('opp-count-badge');

let auth = null;
let usersModule = null;
let opportunitiesModule = null;

function setActiveRoute(route) {
  const isSettings = route === 'settings';

  navOpportunitiesBtn.classList.toggle('is-active', !isSettings);
  navOpportunitiesBtn.setAttribute('aria-current', !isSettings ? 'page' : 'false');

  settingsGearBtn.classList.toggle('is-active', isSettings);
  settingsGearBtn.setAttribute('aria-expanded', isSettings ? 'true' : 'false');

  opportunitiesModuleEl.classList.toggle('is-hidden', isSettings);
  settingsModuleEl.classList.toggle('is-hidden', !isSettings);

  if (topbarModuleTitleEl) {
    topbarModuleTitleEl.textContent = isSettings ? 'Configurações' : 'Oportunidades';
  }
  if (oppCountBadgeEl) {
    oppCountBadgeEl.classList.toggle('is-hidden', isSettings);
  }

  if (isSettings) {
    if (window.location.hash !== '#configuracoes/usuarios') {
      history.replaceState(null, '', '#configuracoes/usuarios');
    }
    usersModule.ensureLoaded();
  } else {
    if (window.location.hash !== '#oportunidades') {
      history.replaceState(null, '', '#oportunidades');
    }
    opportunitiesModule.ensureLoaded();
  }
}

function resolveInitialRoute() {
  if (window.location.hash === '#configuracoes/usuarios') {
    return 'settings';
  }
  return 'opportunities';
}

auth = createAuthController({
  onAuthenticated: ({ users }) => {
    if (Array.isArray(users)) {
      usersModule.hydrate(users);
    }
    setActiveRoute(resolveInitialRoute());
  },
  onSignedOut: () => {
    usersModule?.reset();
    opportunitiesModule?.reset();
  },
});

const apiFetch = createApiClient({
  getAccessToken: () => auth.getAccessToken(),
  onUnauthorized: () => auth.signOutAndReset(),
});

usersModule = createUsersModule({
  apiFetch,
  getCurrentUser: () => auth.getCurrentUser(),
  onSelfUpdated: (updatedSelf) => auth.syncAuthenticatedIdentity(updatedSelf),
  onUsersChanged: () => opportunitiesModule?.refreshUsers(),
});

opportunitiesModule = createOpportunitiesModule({
  apiFetch,
  getUsers: () => usersModule.getUsers(),
  onUsersHydrated: (users) => usersModule.hydrate(users),
});

navOpportunitiesBtn.addEventListener('click', () => setActiveRoute('opportunities'));
userInitialsTopBtn.addEventListener('click', () => setActiveRoute('opportunities'));
settingsGearBtn.addEventListener('click', () => setActiveRoute('settings'));

window.addEventListener('hashchange', () => {
  if (!auth.getAccessToken()) return;
  setActiveRoute(resolveInitialRoute());
});

auth.bootstrap();
