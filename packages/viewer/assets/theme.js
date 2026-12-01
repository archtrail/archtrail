// Loaded synchronously in <head>, before first paint, so a page never flashes the wrong
// theme. A separate file rather than an inline script, so sites work under a CSP
// without 'unsafe-inline' for scripts.
(() => {
  let theme;
  try {
    theme = localStorage.getItem('archtrail-theme');
  } catch {
    // Storage can be unavailable (private mode); fall back to the system preference.
  }
  document.documentElement.dataset.theme =
    theme === 'dark' || theme === 'light'
      ? theme
      : matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';
})();
