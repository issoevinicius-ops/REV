(() => {
  const html = document.documentElement;
  const sidebar = document.getElementById('saas-sidebar');
  const collapseBtn = document.getElementById('sidebar-collapse-btn');
  const mobileToggle = document.getElementById('mobile-menu-toggle');
  const projectsGroup = document.getElementById('group-projects');
  const projectsToggle = document.getElementById('nav-projects-toggle');

  const workspaceBtn = document.getElementById('workspace-switcher-btn');
  const workspacePopover = document.getElementById('workspace-popover');
  const workspaceLabel = document.getElementById('active-workspace-label');

  const breadcrumbSection = document.getElementById('breadcrumb-section');
  const breadcrumbCurrent = document.getElementById('breadcrumb-current');
  const canvasHeading = document.getElementById('canvas-heading');

  const cmdBackdrop = document.getElementById('cmd-backdrop');
  const cmdInput = document.getElementById('cmd-input');
  const cmdList = document.getElementById('cmd-list');
  const quickSearchBtn = document.getElementById('quick-search-btn');

  // 1. Selectable Navigation Items
  const selectableItems = Array.from(document.querySelectorAll('[data-nav]'));

  function activateNavItem(btn) {
    selectableItems.forEach((el) => el.classList.remove('is-active'));
    btn.classList.add('is-active');

    const title = btn.getAttribute('data-nav') || 'Visão Geral';
    const section = btn.getAttribute('data-section') || 'Workspace';
    breadcrumbSection.textContent = section;
    breadcrumbCurrent.textContent = title;
    canvasHeading.textContent = title;

    if (window.innerWidth <= 768) {
      sidebar.classList.add('is-mobile-hidden');
    }
  }

  selectableItems.forEach((btn) => {
    btn.addEventListener('click', () => activateNavItem(btn));
  });

  // 2. Collapsible Nested Group ("Projetos")
  projectsToggle.addEventListener('click', () => {
    if (sidebar.classList.contains('is-collapsed')) {
      sidebar.classList.remove('is-collapsed');
      projectsGroup.classList.add('is-open');
      projectsToggle.setAttribute('aria-expanded', 'true');
      return;
    }
    const isOpen = projectsGroup.classList.toggle('is-open');
    projectsToggle.setAttribute('aria-expanded', String(isOpen));
  });

  // 3. Sidebar Rail Collapse (⌘B / Ctrl+B)
  function toggleSidebarCollapse() {
    if (window.innerWidth <= 768) {
      sidebar.classList.toggle('is-mobile-hidden');
      return;
    }
    sidebar.classList.toggle('is-collapsed');
    workspacePopover.classList.remove('is-open');
  }

  collapseBtn.addEventListener('click', toggleSidebarCollapse);
  mobileToggle.addEventListener('click', () => {
    sidebar.classList.toggle('is-mobile-hidden');
  });

  // 4. Workspace Switcher Popover
  workspaceBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = workspacePopover.classList.toggle('is-open');
    workspaceBtn.setAttribute('aria-expanded', String(open));
  });

  workspacePopover.querySelectorAll('[data-workspace]').forEach((item) => {
    item.addEventListener('click', () => {
      const name = item.getAttribute('data-workspace');
      if (name) workspaceLabel.textContent = name;
      workspacePopover.classList.remove('is-open');
      workspaceBtn.setAttribute('aria-expanded', 'false');
    });
  });

  document.addEventListener('click', (e) => {
    if (!workspacePopover.contains(e.target) && !workspaceBtn.contains(e.target)) {
      workspacePopover.classList.remove('is-open');
      workspaceBtn.setAttribute('aria-expanded', 'false');
    }
  });

  // 5. Apple Segmented Theme Switcher (Light / System / Dark)
  const themeButtons = Array.from(document.querySelectorAll('[data-theme-choice]'));
  const mediaDark = window.matchMedia('(prefers-color-scheme: dark)');
  let currentChoice = 'light';

  function applyTheme(choice) {
    currentChoice = choice;
    const resolved = choice === 'system' ? (mediaDark.matches ? 'dark' : 'light') : choice;
    html.setAttribute('data-theme', resolved);

    themeButtons.forEach((btn) => {
      const active = btn.getAttribute('data-theme-choice') === choice;
      btn.classList.toggle('is-selected', active);
      btn.setAttribute('aria-checked', String(active));
    });
  }

  themeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (sidebar.classList.contains('is-collapsed')) {
        const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        return;
      }
      applyTheme(btn.getAttribute('data-theme-choice') || 'light');
    });
  });

  mediaDark.addEventListener('change', () => {
    if (currentChoice === 'system') applyTheme('system');
  });

  // 6. Command Palette (⌘K / Ctrl+K)
  function renderCommandList(query = '') {
    const q = query.trim().toLowerCase();
    cmdList.innerHTML = '';

    const matches = selectableItems.filter((el) => {
      const label = (el.getAttribute('data-nav') || '').toLowerCase();
      const section = (el.getAttribute('data-section') || '').toLowerCase();
      return !q || label.includes(q) || section.includes(q);
    });

    matches.forEach((el) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'cmd-item';
      row.innerHTML = `
        <span>${el.getAttribute('data-nav')}</span>
        <span class="cmd-item-section">${el.getAttribute('data-section')}</span>
      `;
      row.addEventListener('click', () => {
        activateNavItem(el);
        closeCommandPalette();
      });
      cmdList.appendChild(row);
    });
  }

  function openCommandPalette() {
    cmdBackdrop.classList.add('is-open');
    cmdInput.value = '';
    renderCommandList('');
    requestAnimationFrame(() => cmdInput.focus());
  }

  function closeCommandPalette() {
    cmdBackdrop.classList.remove('is-open');
  }

  quickSearchBtn.addEventListener('click', openCommandPalette);
  cmdInput.addEventListener('input', () => renderCommandList(cmdInput.value));
  cmdBackdrop.addEventListener('click', (e) => {
    if (e.target === cmdBackdrop) closeCommandPalette();
  });

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      cmdBackdrop.classList.contains('is-open') ? closeCommandPalette() : openCommandPalette();
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      toggleSidebarCollapse();
    } else if (e.key === 'Escape' && cmdBackdrop.classList.contains('is-open')) {
      closeCommandPalette();
    }
  });
})();
