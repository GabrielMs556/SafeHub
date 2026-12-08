// Loaded before the stylesheet to restore the preference without a theme flash.
(() => {
  const key = 'safehub-theme';
  const root = document.documentElement;
  function apply(theme, save = false) {
    root.dataset.theme = theme === 'light' ? 'light' : 'dark';
    const light = root.dataset.theme === 'light';
    document.querySelectorAll('[data-theme-toggle]').forEach(button => {
      button.setAttribute('aria-pressed', String(light));
      button.setAttribute('aria-label', light ? 'Ativar tema escuro' : 'Ativar tema claro');
      button.title = light ? 'Ativar tema escuro' : 'Ativar tema claro';
      const label = button.querySelector('[data-theme-label]');
      if (label) label.textContent = light ? 'Tema escuro' : 'Tema claro';
    });
    if (save) {
      try { localStorage.setItem(key, root.dataset.theme); } catch { /* Keep the theme for this session. */ }
    }
  }
  let saved = 'dark';
  try { saved = localStorage.getItem(key); } catch { }
  apply(saved);
  document.addEventListener('DOMContentLoaded', () => {
    apply(root.dataset.theme);
    document.querySelectorAll('[data-theme-toggle]').forEach(button => {
      button.addEventListener('click', () => apply(root.dataset.theme === 'light' ? 'dark' : 'light', true));
    });
  }, { once: true });
  window.addEventListener('storage', event => {
    if (event.key === key) apply(event.newValue);
  });
})();
