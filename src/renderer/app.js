import { initStartupGate } from './views/startupGate.js';
import { renderDashboard } from './views/dashboard.js';
import { renderHardware } from './views/hardware.js';
import { renderCleaner } from './views/cleaner.js';
import { renderSystemTools } from './views/systemTools.js';
import { renderPowershell } from './views/powershell.js';
import { renderHealth } from './views/health.js';
import { renderDrivers } from './views/drivers.js';
import { renderApps } from './views/apps.js';
import { renderProcesses } from './views/processes.js';
import { renderInstaller } from './views/installer.js';
import { renderScheduler } from './views/scheduler.js';
import { renderAbout } from './views/about.js';
import { restoreActiveModal } from './views/executionModal.js';
import { initUpdaterUI, triggerAutoUpdateCheck } from './views/updaterUI.js';
import { showToast } from './utils.js';

// Only dedicated drop areas handle files; elsewhere, prevent Chromium from opening them.
for (const eventName of ['dragover', 'drop']) document.addEventListener(eventName, event => {
  if (Array.from(event.dataTransfer?.types || []).includes('Files')) event.preventDefault();
});

const VIEW_TITLES = {
  dashboard: 'Visão Geral',
  cleaner: 'Limpeza, Reparo & Segurança',
  hardware: 'Peças do PC (Hardware)',
  systools: 'Sistema, Usuários & Reset',
  powershell: 'Comandos Powershell',
  health: 'Saúde, Histórico & Overclock',
  drivers: 'Drivers Online / Offline',
  apps: 'Apps, Atualizações & Desinstalador',
  processes: 'Processos & Restauração',
  installer: 'Instalador em Lote',
  scheduler: 'Manutenção Programada',
  about: 'Sobre o SafeHub',
};

const state = {
  isOnline: true,
  detectedInternet: true,
  isAdmin: false,
  currentView: 'dashboard',
  overview: null,
  overviewPromise: null,
  hardwareInventory: null,
  hardwarePromise: null,
  cleanTargets: null,
};

const appShell = document.getElementById('app-shell');
const viewContainer = document.getElementById('view-container');
const topbarTitle = document.getElementById('topbar-title');
const pillMode = document.getElementById('pill-mode');
const pillModeText = document.getElementById('pill-mode-text');
const pillAdmin = document.getElementById('pill-admin');
const pillAdminText = document.getElementById('pill-admin-text');
const pillBgTask = document.getElementById('pill-bg-task');

// Custom frameless window controls
const tbMin = document.getElementById('tb-min');
const tbMax = document.getElementById('tb-max');
const tbClose = document.getElementById('tb-close');

function updateMaxIcon(isMax) {
  if (!tbMax) return;
  tbMax.title = isMax ? 'Restaurar tamanho' : 'Maximizar';
}

tbMin?.addEventListener('click', () => window.apexAPI.windowControls.minimize());
tbMax?.addEventListener('click', async () => {
  const isMax = await window.apexAPI.windowControls.toggleMaximize();
  updateMaxIcon(isMax);
});
tbClose?.addEventListener('click', () => window.apexAPI.windowControls.close());
window.apexAPI.windowControls?.isMaximized().then(updateMaxIcon).catch(() => {});
window.apexAPI.windowControls?.onMaximizedChange(updateMaxIcon);

function updateModePill() {
  pillMode.className = `status-pill ${state.isOnline ? 'online' : 'offline'}`;
  pillModeText.textContent = state.isOnline ? 'Modo Online' : 'Modo Offline';
}

async function refreshAdminStatus() {
  try {
    const res = await window.apexAPI.system.isAdmin();
    state.isAdmin = Boolean(res?.isAdmin);
    if (state.isAdmin) {
      pillAdmin.className = 'status-pill admin-ok';
      pillAdminText.textContent = 'Administrador';
    } else {
      pillAdmin.className = 'status-pill admin-warn';
      pillAdminText.textContent = 'Usuário Padrão (Elevar)';
    }
  } catch {}
}

async function elevateAdmin() {
  try {
    await window.apexAPI.system.relaunchAdmin();
  } catch (err) {
    showToast(err.message || 'Elevação cancelada ou recusada no UAC.', 'error');
  }
}

async function navigate(viewKey) {
  state.currentView = viewKey;
  topbarTitle.textContent = VIEW_TITLES[viewKey] || 'SafeHub';

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewKey);
  });

  if (viewKey === 'dashboard') {
    await renderDashboard(viewContainer, state, navigate);
  } else if (viewKey === 'hardware') {
    await renderHardware(viewContainer, state);
  } else if (viewKey === 'cleaner') {
    await renderCleaner(viewContainer, state);
  } else if (viewKey === 'systools') {
    await renderSystemTools(viewContainer, state);
  } else if (viewKey === 'powershell') {
    await renderPowershell(viewContainer);
  } else if (viewKey === 'health') {
    await renderHealth(viewContainer, state);
  } else if (viewKey === 'drivers') {
    await renderDrivers(viewContainer, state);
  } else if (viewKey === 'apps') {
    await renderApps(viewContainer, state);
  } else if (viewKey === 'processes') {
    await renderProcesses(viewContainer, state);
  } else if (viewKey === 'installer') {
    await renderInstaller(viewContainer, state);
  } else if (viewKey === 'scheduler') {
    await renderScheduler(viewContainer, state);
  } else if (viewKey === 'about') {
    await renderAbout(viewContainer, state);
  }
}

// Global delegated click for "elevate-admin" buttons inside views
document.addEventListener('click', (e) => {
  const target = e.target.closest('[data-action="elevate-admin"]');
  if (target) elevateAdmin();
});

pillAdmin.addEventListener('click', () => {
  if (!state.isAdmin) elevateAdmin();
});

pillBgTask?.addEventListener('click', () => {
  restoreActiveModal();
});

pillMode.addEventListener('click', () => {
  state.isOnline = !state.isOnline;
  updateModePill();
  showToast(
    state.isOnline
      ? 'Alterado para Modo Online.'
      : 'Alterado para Modo Offline (recursos de internet pausados).',
    'info'
  );
  navigate(state.currentView);
});

document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => navigate(btn.dataset.view));
});

// Preload lightweight network & admin check immediately
const preloadedProbePromise = Promise.all([
  window.apexAPI.system.checkConnectivity(),
  window.apexAPI.system.isAdmin(),
]);

preloadedProbePromise
  .then(([, adminInfo]) => {
    if (adminInfo) {
      state.isAdmin = Boolean(adminInfo.isAdmin);
    }
  })
  .catch(() => {});

function startHeavyPreloads() {
  if (!state.overviewPromise) {
    state.overviewPromise = window.apexAPI.system
      .getOverview()
      .then((ov) => {
        state.overview = ov;
        return ov;
      })
      .catch(() => null);
  }
  if (!state.hardwarePromise) {
    state.hardwarePromise = window.apexAPI.hardware
      .scanAll()
      .then((inv) => {
        state.hardwareInventory = inv;
        return inv;
      })
      .catch(() => null);
  }
}

const introOverlay = document.getElementById('intro-overlay');
const introFrame = document.getElementById('intro-frame');

if (introOverlay) {
  let introStarted = false;
  let timersStarted = false;

  const beginIntroSequence = () => {
    if (timersStarted) return;
    timersStarted = true;
    setTimeout(() => startHeavyPreloads(), 1400);
    setTimeout(() => introOverlay.classList.add('darken'), 3500);
    setTimeout(() => introOverlay.classList.add('fade-out'), 4000);
    setTimeout(() => {
      introOverlay.remove();
      document.body.classList.remove('intro-active');
    }, 4500);
  };

  const launchIntroWhenVisible = () => {
    if (introStarted) return;
    introStarted = true;
    if (introFrame) {
      introFrame.addEventListener('load', () => {
        requestAnimationFrame(() => requestAnimationFrame(beginIntroSequence));
      }, { once: true });
      introFrame.src = '../artes/SafeHub-Intro-Cinema.html';
      setTimeout(beginIntroSequence, 3500);
    } else {
      beginIntroSequence();
    }
  };

  const unsubShown = window.apexAPI.windowControls?.onShown?.(() => {
    unsubShown?.();
    launchIntroWhenVisible();
  });

  window.apexAPI.windowControls?.isShown?.().then((shown) => {
    if (shown) {
      unsubShown?.();
      launchIntroWhenVisible();
    }
  }).catch(() => {});

  // Fallback amplo apenas se o evento de janela não chegar
  setTimeout(launchIntroWhenVisible, 6000);
} else {
  document.body.classList.remove('intro-active');
  startHeavyPreloads();
}

initUpdaterUI();

initStartupGate({
  preloadedProbePromise,
  onSelectMode: async ({ isOnline, detectedInternet }) => {
    startHeavyPreloads();
    state.isOnline = isOnline;
    state.detectedInternet = detectedInternet;
    updateModePill();
    appShell.classList.remove('hidden');
    await refreshAdminStatus();
    await navigate('dashboard');
    if (state.isOnline) {
      setTimeout(() => {
        triggerAutoUpdateCheck().catch(() => {});
      }, 2500);
    }
    setTimeout(async () => {
      try {
        const sched = await window.apexAPI.scheduler?.getState();
        if (sched?.due?.length) {
          showToast(
            `Rotina programada pendente: ${sched.due.map((d) => d.label).join(', ')}. Abra "Manutenção Programada" para executar.`,
            'info'
          );
        }
      } catch {}
    }, 3500);
  },
});

