const { app, shell } = require('electron');
const { autoUpdater } = require('electron-updater');

const REPO_URL = 'https://github.com/GabrielMs556/SafeHub';
const RELEASES_URL = `${REPO_URL}/releases/latest`;

let initialized = false;
let currentStatus = {
  state: 'idle', // idle | checking | available | not-available | downloading | downloaded | error | portable-available
  currentVersion: app.getVersion(),
  availableVersion: null,
  releaseNotes: '',
  percent: 0,
  bytesPerSecond: 0,
  transferred: 0,
  total: 0,
  message: '',
  isPackaged: app.isPackaged,
  isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_FILE),
  repoUrl: REPO_URL,
  releasesUrl: RELEASES_URL,
};

let statusListener = () => {};

function emit(patch) {
  currentStatus = {
    ...currentStatus,
    currentVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_FILE),
    ...patch,
  };
  try {
    statusListener(currentStatus);
  } catch {}
  return currentStatus;
}

function normalizeNotes(notes) {
  if (!notes) return '';
  if (typeof notes === 'string') {
    return notes.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  if (Array.isArray(notes)) {
    return notes
      .map((n) => (typeof n === 'string' ? n : n?.note || ''))
      .join(' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return '';
}

function initUpdater(onStatus) {
  if (typeof onStatus === 'function') {
    statusListener = onStatus;
  }
  if (initialized) return;
  initialized = true;

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = null;

  autoUpdater.on('checking-for-update', () => {
    emit({
      state: 'checking',
      percent: 0,
      message: 'Verificando se há nova versão no GitHub...',
    });
  });

  autoUpdater.on('update-available', (info) => {
    const version = info?.version || '';
    const notes = normalizeNotes(info?.releaseNotes);
    const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
    emit({
      state: isPortable ? 'portable-available' : 'available',
      availableVersion: version,
      releaseNotes: notes,
      percent: 0,
      message: isPortable
        ? `Nova versão v${version} disponível! Baixe a versão atualizada no GitHub.`
        : `Nova versão v${version} disponível para atualização automática!`,
    });
  });

  autoUpdater.on('update-not-available', () => {
    emit({
      state: 'not-available',
      availableVersion: null,
      percent: 0,
      message: `Você já está usando a versão mais recente (v${app.getVersion()}).`,
    });
  });

  autoUpdater.on('download-progress', (prog) => {
    emit({
      state: 'downloading',
      percent: Math.round(prog?.percent || 0),
      bytesPerSecond: prog?.bytesPerSecond || 0,
      transferred: prog?.transferred || 0,
      total: prog?.total || 0,
      message: `Baixando atualização... ${Math.round(prog?.percent || 0)}%`,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    const version = info?.version || currentStatus.availableVersion || '';
    emit({
      state: 'downloaded',
      availableVersion: version,
      percent: 100,
      message: `Atualização v${version} baixada! Reiniciando para instalar...`,
    });
  });

  autoUpdater.on('error', (err) => {
    const raw = err?.message || 'Erro ao verificar atualizações.';
    // Se não houver nenhuma release publicada ainda no repositório, trata amigavelmente
    const friendly = /404|Cannot find latest\.yml|No published versions/i.test(raw)
      ? 'Nenhuma release publicada encontrada no GitHub ainda.'
      : raw;
    emit({
      state: 'error',
      message: friendly,
    });
  });
}

function getUpdaterInfo() {
  return {
    ...currentStatus,
    currentVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_FILE),
  };
}

async function checkForUpdates() {
  initUpdater();
  if (!app.isPackaged) {
    return emit({
      state: 'not-available',
      message: `Modo desenvolvimento (v${app.getVersion()}). A auto-atualização ativa automaticamente no executável instalado (.exe).`,
    });
  }
  try {
    await autoUpdater.checkForUpdates();
    return getUpdaterInfo();
  } catch (err) {
    return emit({
      state: 'error',
      message: err?.message || 'Falha ao consultar atualizações no GitHub.',
    });
  }
}

async function downloadUpdate() {
  initUpdater();
  if (!app.isPackaged) {
    return emit({
      state: 'error',
      message: 'Download automático disponível apenas no executável instalado.',
    });
  }
  if (Boolean(process.env.PORTABLE_EXECUTABLE_FILE)) {
    await shell.openExternal(RELEASES_URL);
    return getUpdaterInfo();
  }
  try {
    emit({ state: 'downloading', percent: 0, message: 'Iniciando download da atualização...' });
    await autoUpdater.downloadUpdate();
    return getUpdaterInfo();
  } catch (err) {
    return emit({
      state: 'error',
      message: err?.message || 'Erro ao baixar a atualização.',
    });
  }
}

function quitAndInstallUpdate() {
  if (!app.isPackaged) return false;
  setImmediate(() => {
    autoUpdater.quitAndInstall(false, true);
  });
  return true;
}

async function openReleasesPage() {
  await shell.openExternal(RELEASES_URL);
  return true;
}

module.exports = {
  REPO_URL,
  RELEASES_URL,
  initUpdater,
  getUpdaterInfo,
  checkForUpdates,
  downloadUpdate,
  quitAndInstallUpdate,
  openReleasesPage,
};
