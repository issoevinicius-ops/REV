(() => {
  const html = document.documentElement;
  const themeToggle = document.getElementById('theme-toggle');
  const railItems = Array.from(document.querySelectorAll('.rail-item'));

  // Active selection support for icon-only rail modules
  railItems.forEach((item) => {
    item.addEventListener('click', () => {
      railItems.forEach((el) => el.classList.remove('is-active'));
      item.classList.add('is-active');
    });
  });

  // Simple Light / Dark Toggle Switch
  function setDarkMode(isDark) {
    html.setAttribute('data-theme', isDark ? 'dark' : 'light');
    themeToggle.setAttribute('aria-checked', String(isDark));
  }

  themeToggle.addEventListener('click', () => {
    const isCurrentlyDark = html.getAttribute('data-theme') === 'dark';
    setDarkMode(!isCurrentlyDark);
  });
})();
