import { escapeHtml } from '../utils.js';
import { onUpdaterChange, triggerAutoUpdateCheck } from './updaterUI.js';

function openLoadingOverlay() {
  const previousFocus = document.activeElement;
  const background = [...document.querySelectorAll('#app-shell, #custom-titlebar')].map(element => ({ element, inert: element.inert }));
  const overlay = document.createElement('div');
  overlay.className = 'app-loading-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Verificando atualizações');
  overlay.tabIndex = -1;
  overlay.innerHTML = `
    <img class="app-loading-animation" src="../artes/loading.svg" alt="" aria-hidden="true" />
    <div class="app-loading-copy" role="status" aria-live="polite"><h3>Verificando atualizações...</h3><p>Aguarde enquanto consultamos a versão mais recente do SafeHub.</p></div>`;
  overlay.addEventListener('keydown', event => { if (event.key === 'Tab') event.preventDefault(); });
  document.body.appendChild(overlay);
  background.forEach(({ element }) => { element.inert = true; });
  overlay.focus();
  return () => {
    overlay.remove();
    background.forEach(({ element, inert }) => { element.inert = inert; });
    if (previousFocus?.isConnected) previousFocus.focus();
  };
}

export function bindAboutUpdater(container, { isOnline, initialStatus }) {
  const statusEl = container.querySelector('#about-upd-status');
  const button = container.querySelector('#btn-about-check-upd');
  let pending = false;
  let current = initialStatus || { state: 'idle' };
  let unsubscribe = null;
  const minimumLoadingMs = 1800;
  const titles = {
    idle: 'Verificação de atualizações', checking: 'Verificando atualizações...',
    'not-available': 'Seu SafeHub está atualizado', available: 'Nova versão disponível',
    'portable-available': 'Nova versão disponível para download', downloading: 'Baixando atualização...',
    downloaded: 'Atualização pronta para instalar', unsupported: 'Verificação automática indisponível',
    error: 'Não foi possível verificar a atualização',
  };

  function render(status) {
    if (!container.contains(statusEl)) { unsubscribe?.(); return; }
    if (status) current = status;
    const state = isOnline ? (pending ? 'checking' : current.state) : 'offline';
    const checking = state === 'checking';
    const busy = pending || ['checking', 'downloading', 'downloaded'].includes(state);
    const tone = state === 'not-available' ? 'success'
      : ['error', 'unsupported', 'offline'].includes(state) ? 'warning' : 'info';
    const title = state === 'offline' ? 'Modo Offline ativo' : titles[state] || titles.idle;
    const message = state === 'offline' ? 'Ative o Modo Online para consultar atualizações. Nenhuma verificação foi realizada.'
      : checking ? 'Consultando a versão mais recente no servidor de atualizações...'
      : current.message || 'Clique em Verificar Atualizações para consultar a versão disponível.';
    statusEl.className = `about-update-feedback ${tone}`;
    statusEl.setAttribute('aria-busy', String(checking));
      statusEl.innerHTML = `
        <div class="about-update-heading"><strong>${escapeHtml(title)}</strong></div>
        <p>${escapeHtml(message)}</p>
        ${current.currentVersion ? `<p class="about-update-version">Versão instalada: v${escapeHtml(current.currentVersion)}${current.availableVersion ? ` · Disponível: v${escapeHtml(current.availableVersion)}` : ''}</p>` : ''}`;
    button.disabled = !isOnline || busy;
    button.setAttribute('aria-busy', String(pending || checking));
    button.textContent = checking || pending ? 'Verificando...' : state === 'error' ? 'Tentar novamente' : 'Verificar Atualizações';
  }

  button.addEventListener('click', async () => {
    if (pending || !isOnline) return;
    pending = true;
    const startedAt = Date.now();
    const closeLoading = openLoadingOverlay();
    render({ ...current, state: 'checking', message: 'Consultando a versão mais recente no servidor de atualizações...' });
    try {
      const result = await triggerAutoUpdateCheck({ manual: true });
      render(result);
    } catch (error) {
      render({ ...current, state: 'error', message: error.message || 'Falha ao verificar atualizações. Tente novamente.' });
    } finally {
      const remaining = minimumLoadingMs - (Date.now() - startedAt);
      if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
      pending = false;
      closeLoading();
      render();
    }
  });
  render();
  unsubscribe = onUpdaterChange(render);
  return () => unsubscribe?.();
}
