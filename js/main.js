import { createApiClient } from './core/api.js';
import { createAuthController } from './core/auth.js';
import { createUsersModule } from './modules/users/users.view.js';
import { createOpportunitiesModule } from './modules/opportunities/opportunities.view.js';

const userInitialsTopBtn = document.getElementById('user-initials-top');
const navOpportunitiesBtn = document.getElementById('nav-opportunities');
const settingsGearBtn = document.getElementById('nav-settings-gear');

const opportunitiesModuleEl = document.getElementById('opportunities-module');
const settingsModuleEl = document.getElementById('settings-module');
const noModulesStateEl = document.getElementById('no-modules-state');
const topbarModuleTitleEl = document.getElementById('topbar-module-title');
const oppCountBadgeEl = document.getElementById('opp-count-badge');

let auth = null;
let usersModule = null;
let opportunitiesModule = null;

function getAllowedModules() {
  const currentUser = auth?.getCurrentUser();
  return Array.isArray(currentUser?.allowed_modules) ? currentUser.allowed_modules : [];
}

function hasAccess(moduleName) {
  return getAllowedModules().includes(moduleName);
}

function syncRailVisibility() {
  const canOpportunities = hasAccess('opportunities');
  const canSettings = hasAccess('settings');

  navOpportunitiesBtn.classList.toggle('is-hidden', !canOpportunities);
  settingsGearBtn.classList.toggle('is-hidden', !canSettings);
}

function resolveDefaultRoute() {
  if (hasAccess('opportunities')) return 'opportunities';
  if (hasAccess('settings')) return 'settings';
  return 'none';
}

function resolveRequestedRoute() {
  if (window.location.hash === '#configuracoes/usuarios' && hasAccess('settings')) {
    return 'settings';
  }
  if (window.location.hash === '#oportunidades' && hasAccess('opportunities')) {
    return 'opportunities';
  }
  return resolveDefaultRoute();
}

function setActiveRoute(requestedRoute) {
  syncRailVisibility();

  let route = requestedRoute;
  if (route === 'settings' && !hasAccess('settings')) {
    route = resolveDefaultRoute();
  } else if (route === 'opportunities' && !hasAccess('opportunities')) {
    route = resolveDefaultRoute();
  }

  const isOpportunities = route === 'opportunities';
  const isSettings = route === 'settings';
  const isNone = route === 'none';

  navOpportunitiesBtn.classList.toggle('is-active', isOpportunities);
  navOpportunitiesBtn.setAttribute('aria-current', isOpportunities ? 'page' : 'false');

  settingsGearBtn.classList.toggle('is-active', isSettings);
  settingsGearBtn.setAttribute('aria-expanded', isSettings ? 'true' : 'false');

  opportunitiesModuleEl.classList.toggle('is-hidden', !isOpportunities);
  settingsModuleEl.classList.toggle('is-hidden', !isSettings);
  noModulesStateEl.classList.toggle('is-hidden', !isNone);

  if (topbarModuleTitleEl) {
    topbarModuleTitleEl.textContent = isSettings
      ? 'Configurações'
      : isOpportunities
        ? 'Oportunidades'
        : 'Rev';
  }
  if (oppCountBadgeEl) {
    oppCountBadgeEl.classList.toggle('is-hidden', !isOpportunities);
  }

  if (isSettings) {
    if (window.location.hash !== '#configuracoes/usuarios') {
      history.replaceState(null, '', '#configuracoes/usuarios');
    }
    usersModule.ensureLoaded();
  } else if (isOpportunities) {
    if (window.location.hash !== '#oportunidades') {
      history.replaceState(null, '', '#oportunidades');
    }
    opportunitiesModule.ensureLoaded();
  } else if (window.location.hash) {
    history.replaceState(null, '', window.location.pathname);
  }
}

auth = createAuthController({
  onAuthenticated: ({ users }) => {
    if (Array.isArray(users)) {
      usersModule.hydrate(users);
    }
    setActiveRoute(resolveRequestedRoute());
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
  onSelfUpdated: (updatedSelf) => {
    auth.syncAuthenticatedIdentity(updatedSelf);
    setActiveRoute(resolveRequestedRoute());
  },
  onUsersChanged: () => opportunitiesModule?.refreshUsers(),
});

opportunitiesModule = createOpportunitiesModule({
  apiFetch,
  getUsers: () => usersModule.getUsers(),
  onUsersHydrated: (users) => usersModule.hydrate(users),
});

navOpportunitiesBtn.addEventListener('click', () => setActiveRoute('opportunities'));
userInitialsTopBtn.addEventListener('click', () => setActiveRoute(resolveDefaultRoute()));
settingsGearBtn.addEventListener('click', () => setActiveRoute('settings'));

window.addEventListener('hashchange', () => {
  if (!auth.getAccessToken()) return;
  setActiveRoute(resolveRequestedRoute());
});

auth.bootstrap();
