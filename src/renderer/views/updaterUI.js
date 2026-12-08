import { escapeHtml, formatBytes } from '../utils.js';

let bannerEl = null;
let autoInstallTimer = null;
let userClickedUpdate = false;
let dismissedVersion = null;
let latestStatus = null;
const subscribers = new Set();
let checkingPromise = null;

function publishStatus(status) {
  if (!status) return;
  latestStatus = status;
  try { renderBanner(status); } catch (error) { console.error('Falha ao mostrar aviso de atualização:', error); }
  subscribers.forEach(cb => { try { cb(status); } catch (error) { console.error('Falha ao mostrar status de atualização:', error); } });
}

export function onUpdaterChange(cb) {
  subscribers.add(cb);
  if (latestStatus) cb(latestStatus);
  return () => subscribers.delete(cb);
}

export function getLatestUpdaterStatus() {
  return latestStatus;
}

function ensureBanner() {
  if (bannerEl) return bannerEl;
  bannerEl = document.createElement('div');
  bannerEl.id = 'safehub-update-banner';
  bannerEl.className = 'hidden';
  bannerEl.style.cssText = [
    'position:fixed',
    'right:22px',
    'bottom:22px',
    'z-index:450',
    'width:390px',
    'max-width:calc(100vw - 32px)',
    'background:var(--bg-surface)',
    'border:1px solid rgba(56,189,248,0.55)',
    'border-radius:14px',
    'padding:16px',
    'box-shadow:0 16px 40px rgba(0,0,0,0.55)',
  ].join(';');
  document.body.appendChild(bannerEl);
  return bannerEl;
}

function renderBanner(status) {
  if (!status) return;
  const el = ensureBanner();

  if (['idle', 'checking', 'not-available', 'unsupported'].includes(status.state) || (status.state === 'error' && !userClickedUpdate)) {
    el.classList.add('hidden');
    return;
  }

  if (status.state === 'available' || status.state === 'portable-available') {
    if (dismissedVersion && dismissedVersion === status.availableVersion) {
      el.classList.add('hidden');
      return;
    }
    const isPortable = status.state === 'portable-available';
    el.classList.remove('hidden');
    el.innerHTML = `
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:8px;">
        <div>
          <div style="font-weight:700;font-size:14px;color:var(--accent);">Nova Atualização Disponível!</div>
          <div style="font-size:12.5px;color:var(--text-main);margin-top:2px;">
            SafeHub <strong>v${escapeHtml(status.availableVersion || '')}</strong> (atual: v${escapeHtml(status.currentVersion || '1.0.0')})
          </div>
        </div>
        <button type="button" id="upd-dismiss-btn" style="background:transparent;border:none;color:var(--text-muted);font-size:16px;cursor:pointer;line-height:1;">×</button>
      </div>
      ${status.releaseNotes ? `<div class="stat-sub" style="margin-bottom:10px;max-height:60px;overflow-y:auto;">${escapeHtml(status.releaseNotes)}</div>` : ''}
      <div class="stat-sub" style="margin-bottom:12px;">
        ${isPortable
          ? 'Você está na versão portátil (.exe direto). Clique abaixo para baixar a nova versão no GitHub.'
          : 'Clique em <strong>Atualizar Agora</strong> para baixar, reiniciar e instalar tudo automaticamente.'}
      </div>
      <div style="display:flex;gap:8px;justify-content:flex-end;">
        <button type="button" id="upd-later-btn" class="btn btn-ghost btn-sm">Depois</button>
        <button type="button" id="upd-now-btn" class="btn btn-success btn-sm">
          ${isPortable ? 'Baixar no GitHub' : 'Atualizar Agora'}
        </button>
      </div>
    `;

    const dismiss = () => {
      dismissedVersion = status.availableVersion;
      el.classList.add('hidden');
    };
    el.querySelector('#upd-dismiss-btn')?.addEventListener('click', dismiss);
    el.querySelector('#upd-later-btn')?.addEventListener('click', dismiss);
    el.querySelector('#upd-now-btn')?.addEventListener('click', async () => {
      if (isPortable) {
        await window.apexAPI.updater.openReleases();
        dismiss();
        return;
      }
      userClickedUpdate = true;
      await window.apexAPI.updater.download();
    });
    return;
  }

  if (status.state === 'downloading') {
    el.classList.remove('hidden');
    const pct = Math.max(0, Math.min(100, status.percent || 0));
    const speed = status.bytesPerSecond ? `${formatBytes(status.bytesPerSecond)}/s` : '';
    const progressText = status.total
      ? `${formatBytes(status.transferred || 0)} / ${formatBytes(status.total)}`
      : `${pct}%`;

    el.innerHTML = `
      <div style="font-weight:700;font-size:14px;color:var(--accent);margin-bottom:6px;">Baixando SafeHub v${escapeHtml(status.availableVersion || '')}...</div>
      <div class="stat-sub" style="margin-bottom:8px;">${escapeHtml(progressText)}${speed ? ` • ${escapeHtml(speed)}` : ''}</div>
      <div style="height:8px;border-radius:99px;background:var(--bg-input);overflow:hidden;border:1px solid var(--border);">
        <div style="height:100%;width:${pct}%;background:linear-gradient(90deg, var(--accent), var(--green));transition:width 0.2s;"></div>
      </div>
    `;
    return;
  }

  if (status.state === 'downloaded') {
    el.classList.remove('hidden');
    el.innerHTML = `
      <div style="font-weight:700;font-size:14px;color:var(--green);margin-bottom:4px;">Atualização Pronta para Instalar!</div>
      <div class="stat-sub" style="margin-bottom:12px;">
        ${userClickedUpdate
          ? 'Reiniciando o SafeHub automaticamente para aplicar a nova versão...'
          : `Versão v${escapeHtml(status.availableVersion || '')} baixada. Clique abaixo para reiniciar e atualizar.`}
      </div>
      <div style="display:flex;gap:8px;justify-content:flex-end;">
        <button type="button" id="upd-restart-btn" class="btn btn-success btn-sm">Reiniciar e Atualizar Agora</button>
      </div>
    `;

    el.querySelector('#upd-restart-btn')?.addEventListener('click', () => {
      window.apexAPI.updater.install();
    });

    if (userClickedUpdate && !autoInstallTimer) {
      autoInstallTimer = setTimeout(() => {
        window.apexAPI.updater.install();
      }, 1500);
    }
    return;
  }

  if (status.state === 'error' && userClickedUpdate) {
    userClickedUpdate = false;
    el.classList.remove('hidden');
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
        <div style="font-weight:700;font-size:13.5px;color:var(--amber);">Falha ao Atualizar</div>
        <button type="button" id="upd-err-close" style="background:transparent;border:none;color:var(--text-muted);font-size:16px;cursor:pointer;">×</button>
      </div>
      <div class="stat-sub" style="margin-bottom:10px;">${escapeHtml(status.message || 'Erro ao baixar atualização.')}</div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" id="upd-open-gh" class="btn btn-secondary btn-sm">Abrir Página no GitHub</button>
      </div>
    `;
    el.querySelector('#upd-err-close')?.addEventListener('click', () => el.classList.add('hidden'));
    el.querySelector('#upd-open-gh')?.addEventListener('click', () => window.apexAPI.updater.openReleases());
  }
}

export function initUpdaterUI() {
  window.apexAPI.updater?.getInfo().then((info) => {
    if (info && !latestStatus) publishStatus(info);
  }).catch(() => {});

  window.apexAPI.updater?.onStatus((status) => {
    publishStatus(status);
  });
}

export async function triggerAutoUpdateCheck({ manual = false } = {}) {
  if (manual) {
    dismissedVersion = null;
  }
  if (checkingPromise) return checkingPromise;
  if (['downloading', 'downloaded'].includes(latestStatus?.state)) return latestStatus;
  publishStatus({ ...latestStatus, state: 'checking', message: 'Verificando se há uma nova versão do SafeHub...' });
  checkingPromise = (async () => {
    try {
      if (!window.apexAPI.updater?.check) throw new Error('O serviço de atualização não está disponível nesta execução.');
      const result = await window.apexAPI.updater.check();
      if (!result || result.state === 'checking') throw new Error('A verificação não retornou um resultado. Tente novamente.');
      publishStatus(result);
      return result;
    } catch (error) {
      const status = { ...latestStatus, state: 'error', message: error.message || 'Não foi possível verificar atualizações.' };
      publishStatus(status);
      return status;
    }
  })().finally(() => { checkingPromise = null; });
  return checkingPromise;
}
