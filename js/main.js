import { createApiClient } from './core/api.js';
import { createAuthController } from './core/auth.js';
import { createUsersModule } from './modules/users/users.view.js';
import { createProspectsModule } from './modules/prospects/prospects.view.js';
import { createCompaniesImportModule } from './modules/companies/companies-import.view.js';

const userInitialsTopBtn = document.getElementById('user-initials-top');
const navProspectsBtn = document.getElementById('nav-prospects');
const settingsGearBtn = document.getElementById('nav-settings-gear');

const prospectsModuleEl = document.getElementById('prospects-module');
const settingsModuleEl = document.getElementById('settings-module');
const noModulesStateEl = document.getElementById('no-modules-state');
const topbarModuleTitleEl = document.getElementById('topbar-module-title');
const oppCountBadgeEl = document.getElementById('opp-count-badge');

const tabUsersBtn = document.getElementById('tab-users');
const tabCompaniesBtn = document.getElementById('tab-companies');
const panelUsersEl = document.getElementById('settings-panel-users');
const panelCompaniesEl = document.getElementById('settings-panel-companies');

let auth = null;
let usersModule = null;
let prospectsModule = null;
let companiesImportModule = null;
let activeSettingsTab = 'users';

function getAllowedModules() {
  const currentUser = auth?.getCurrentUser();
  return Array.isArray(currentUser?.allowed_modules) ? currentUser.allowed_modules : [];
}

function hasAccess(moduleName) {
  return getAllowedModules().includes(moduleName);
}

function syncRailVisibility() {
  const canProspects = hasAccess('prospects');
  const canSettings = hasAccess('settings');

  navProspectsBtn.classList.toggle('is-hidden', !canProspects);
  settingsGearBtn.classList.toggle('is-hidden', !canSettings);
}

function resolveDefaultRoute() {
  if (hasAccess('prospects')) return 'prospects';
  if (hasAccess('settings')) return 'settings';
  return 'none';
}

function resolveRequestedRoute() {
  if (window.location.hash === '#configuracoes/base' && hasAccess('settings')) {
    return { route: 'settings', settingsTab: 'companies' };
  }
  if (window.location.hash === '#configuracoes/usuarios' && hasAccess('settings')) {
    return { route: 'settings', settingsTab: 'users' };
  }
  if (
    (window.location.hash === '#prospeccao' ||
      window.location.hash === '#prospeccoes' ||
      window.location.hash === '#oportunidades') &&
    hasAccess('prospects')
  ) {
    return { route: 'prospects', settingsTab: 'users' };
  }
  return { route: resolveDefaultRoute(), settingsTab: 'users' };
}

function setSettingsTab(tabName) {
  activeSettingsTab = tabName === 'companies' ? 'companies' : 'users';
  const isCompanies = activeSettingsTab === 'companies';

  tabUsersBtn?.classList.toggle('is-active', !isCompanies);
  tabUsersBtn?.setAttribute('aria-selected', !isCompanies ? 'true' : 'false');
  tabCompaniesBtn?.classList.toggle('is-active', isCompanies);
  tabCompaniesBtn?.setAttribute('aria-selected', isCompanies ? 'true' : 'false');

  panelUsersEl?.classList.toggle('is-hidden', isCompanies);
  panelCompaniesEl?.classList.toggle('is-hidden', !isCompanies);

  const targetHash = isCompanies ? '#configuracoes/base' : '#configuracoes/usuarios';
  if (window.location.hash !== targetHash) {
    history.replaceState(null, '', targetHash);
  }

  if (isCompanies) {
    companiesImportModule?.ensureLoaded();
  } else {
    usersModule?.ensureLoaded();
  }
}

function setActiveRoute(requested, requestedSettingsTab = 'users') {
  syncRailVisibility();

  const resolved =
    typeof requested === 'object' && requested !== null
      ? requested
      : { route: requested, settingsTab: requestedSettingsTab };

  let route = resolved.route;
  if (route === 'settings' && !hasAccess('settings')) {
    route = resolveDefaultRoute();
  } else if (route === 'prospects' && !hasAccess('prospects')) {
    route = resolveDefaultRoute();
  }

  const isProspects = route === 'prospects';
  const isSettings = route === 'settings';
  const isNone = route === 'none';

  navProspectsBtn.classList.toggle('is-active', isProspects);
  navProspectsBtn.setAttribute('aria-current', isProspects ? 'page' : 'false');

  settingsGearBtn.classList.toggle('is-active', isSettings);
  settingsGearBtn.setAttribute('aria-expanded', isSettings ? 'true' : 'false');

  prospectsModuleEl.classList.toggle('is-hidden', !isProspects);
  settingsModuleEl.classList.toggle('is-hidden', !isSettings);
  noModulesStateEl.classList.toggle('is-hidden', !isNone);

  if (topbarModuleTitleEl) {
    topbarModuleTitleEl.textContent = isSettings
      ? 'Configurações'
      : isProspects
        ? 'Prospecção'
        : 'Rev';
  }
  if (oppCountBadgeEl) {
    oppCountBadgeEl.classList.toggle('is-hidden', !isProspects);
  }

  if (isSettings) {
    setSettingsTab(resolved.settingsTab || 'users');
  } else if (isProspects) {
    if (window.location.hash !== '#prospeccao') {
      history.replaceState(null, '', '#prospeccao');
    }
    prospectsModule.ensureLoaded();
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
    prospectsModule?.reset();
    companiesImportModule?.reset();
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
  onUsersChanged: () => prospectsModule?.refreshUsers(),
});

prospectsModule = createProspectsModule({
  apiFetch,
  getUsers: () => usersModule.getUsers(),
  onUsersHydrated: (users) => usersModule.hydrate(users),
});

companiesImportModule = createCompaniesImportModule({
  apiFetch,
});

function canLeaveActiveImport() {
  if (!companiesImportModule?.isImporting()) return true;
  return window.confirm(
    'Uma importação da base de empresas está em andamento. Deseja realmente sair desta tela?'
  );
}

navProspectsBtn.addEventListener('click', () => {
  if (!canLeaveActiveImport()) return;
  setActiveRoute('prospects');
});
userInitialsTopBtn.addEventListener('click', () => {
  if (!canLeaveActiveImport()) return;
  setActiveRoute(resolveDefaultRoute());
});
settingsGearBtn.addEventListener('click', () => {
  if (companiesImportModule?.isImporting()) {
    setActiveRoute('settings', 'companies');
    return;
  }
  setActiveRoute('settings', 'users');
});
tabUsersBtn?.addEventListener('click', () => {
  if (!canLeaveActiveImport()) return;
  setSettingsTab('users');
});
tabCompaniesBtn?.addEventListener('click', () => setSettingsTab('companies'));

window.addEventListener('hashchange', () => {
  if (!auth.getAccessToken()) return;
  setActiveRoute(resolveRequestedRoute());
});

auth.bootstrap();
