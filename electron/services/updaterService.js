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
let checkPromise = null;

function errorMessage(error) {
  const raw = error?.message || 'Não foi possível verificar atualizações.';
  if (/404|Cannot find latest\.yml|No published versions/i.test(raw)) {
    return 'Não foi possível confirmar a versão mais recente: a publicação ou o arquivo de atualização não foi encontrado no GitHub.';
  }
  if (/ENOTFOUND|ECONN|ETIMEDOUT|ERR_INTERNET|ERR_NAME|network|timed? ?out/i.test(raw)) {
    return 'Não foi possível conectar ao servidor de atualizações. Confira a internet e tente novamente.';
  }
  return raw;
}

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
      message: `Atualização v${version} baixada e pronta para instalar.`,
    });
  });

  autoUpdater.on('error', (err) => {
    emit({
      state: 'error',
      message: errorMessage(err),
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

function checkForUpdates() {
  initUpdater();
  if (checkPromise) return checkPromise;
  if (['downloading', 'downloaded'].includes(currentStatus.state)) return Promise.resolve(getUpdaterInfo());
  emit({ state: 'checking', availableVersion: null, releaseNotes: '', percent: 0, message: 'Verificando se há uma nova versão do SafeHub...' });
  if (!app.isPackaged) {
    return Promise.resolve(emit({
      state: 'unsupported',
      message: `Modo de desenvolvimento (v${app.getVersion()}): a versão mais recente não foi consultada. Use o aplicativo instalado para verificar automaticamente ou consulte Releases.`,
    }));
  }
  checkPromise = (async () => {
    let timer;
    try {
      const result = await Promise.race([
        autoUpdater.checkForUpdates(),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('A verificação demorou mais de 30 segundos. Confira sua conexão e tente novamente.')), 30000); }),
      ]);
      if (!result && currentStatus.state === 'checking') {
        return emit({ state: 'unsupported', message: 'A verificação automática não está disponível nesta execução. Não foi possível confirmar se o app está atualizado. Consulte Releases.' });
      }
      if (currentStatus.state === 'checking') {
        return emit({ state: 'error', message: 'O servidor não retornou um resultado de atualização. Tente novamente.' });
      }
      return getUpdaterInfo();
    } catch (error) {
      return emit({ state: 'error', message: errorMessage(error) });
    } finally { clearTimeout(timer); }
  })().finally(() => { checkPromise = null; });
  return checkPromise;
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
  if (!app.isPackaged || currentStatus.state !== 'downloaded' || currentStatus.isPortable) return false;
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
