const { app, BrowserWindow, ipcMain, dialog, nativeImage, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const HistoryStore = require('./services/historyStore');
const systemInfo = require('./services/systemInfo');
const hardwareService = require('./services/hardwareService');
const cleanerService = require('./services/cleanerService');
const systemToolsService = require('./services/systemToolsService');
const healthService = require('./services/healthService');
const driverService = require('./services/driverService');
const appsService = require('./services/appsService');
const processService = require('./services/processService');
const installerService = require('./services/installerService');
const updaterService = require('./services/updaterService');
const schedulerService = require('./services/schedulerService');

let mainWindow = null;
let historyStore = null;
let activeStreamCancel = null;
let windowShown = false;

function createWindow() {
  const icoPath = path.join(__dirname, '..', 'artes', 'icone_app.ico');
  const pngPath = path.join(__dirname, '..', 'artes', 'icone_app.png');
  const windowIcon = fs.existsSync(icoPath)
    ? icoPath
    : nativeImage.createFromPath(pngPath);

  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    frame: false,
    backgroundColor: '#080e14',
    title: 'SafeHub',
    icon: windowIcon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (typeof windowIcon === 'string') {
    mainWindow.setIcon(windowIcon);
  } else if (!windowIcon.isEmpty()) {
    mainWindow.setIcon(windowIcon);
  }

  mainWindow.on('maximize', () => sendStream('window:maximized', true));
  mainWindow.on('unmaximize', () => sendStream('window:maximized', false));

  mainWindow.once('show', () => {
    windowShown = true;
    sendStream('window:ready-shown', true);
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.maximize();
    mainWindow.show();
    if (!windowShown) {
      windowShown = true;
      sendStream('window:ready-shown', true);
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
}

function sendStream(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function resolveStorageDir() {
  if (app.isPackaged && process.env.PORTABLE_EXECUTABLE_FILE) {
    const portableDir = path.join(path.dirname(process.env.PORTABLE_EXECUTABLE_FILE), 'SafeHub-Dados');
    try {
      fs.mkdirSync(portableDir, { recursive: true });
      const probe = path.join(portableDir, '.write-check');
      fs.writeFileSync(probe, 'ok');
      fs.unlinkSync(probe);
      return portableDir;
    } catch {
      // Pasta do pendrive sem permissão de escrita: usa AppData local
    }
  }
  return app.getPath('userData');
}

app.setAppUserModelId('com.safehub.app');

app.whenReady().then(() => {
  historyStore = new HistoryStore(resolveStorageDir());
  updaterService.initUpdater((status) => sendStream('updater:status', status));
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ==================== IPC: System & Mode ====================
ipcMain.handle('system:check-connectivity', async () => {
  return systemInfo.checkConnectivity();
});

ipcMain.handle('system:is-admin', async () => {
  return systemInfo.checkIsAdmin();
});

ipcMain.handle('system:overview', async () => {
  return systemInfo.getSystemOverview();
});

ipcMain.handle('system:relaunch-admin', async () => {
  await systemInfo.relaunchElevated(app.getAppPath(), app.isPackaged, process.execPath);
  setTimeout(() => {
    app.exit(0);
  }, 120);
  return true;
});

ipcMain.handle('window:is-shown', () => windowShown);

ipcMain.handle('history:get-all', async () => {
  return historyStore.getAll();
});

// ==================== IPC: Hardware Inventory ====================
ipcMain.handle('hardware:scan-all', async () => {
  const data = await hardwareService.getFullHardwareInventory();
  if (data) {
    historyStore.addHardwareSnapshot({
      cpu: data.cpus?.[0]?.name || 'Desconhecido',
      ramBytes: data.ram?.totalBytes || 0,
      disks: (data.storage?.physicalDisks || []).map((d) => ({
        name: d.friendlyName,
        health: d.healthStatus,
        wear: d.wearPercent,
        temp: d.temperatureC,
      })),
    });
  }
  return data;
});

ipcMain.handle('hardware:export-report', async (_event, inventory) => {
  const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
    title: 'Exportar Relatório de Hardware',
    defaultPath: `relatorio-hardware-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [
      { name: 'JSON', extensions: ['json'] },
      { name: 'Texto', extensions: ['txt'] },
    ],
  });
  if (canceled || !filePath) return { saved: false };
  const fs = require('fs');
  fs.writeFileSync(filePath, JSON.stringify(inventory, null, 2), 'utf8');
  return { saved: true, filePath };
});

// ==================== IPC: Cleaner, Repair & Security ====================
ipcMain.handle('cleaner:scan', async () => {
  return cleanerService.scanCleanTargets();
});

ipcMain.handle('cleaner:run', async (_event, targetIds) => {
  const result = await cleanerService.runCleanTargets(targetIds, (progress) => {
    sendStream('cleaner:progress', progress);
  });
  historyStore.addCleaningLog({
    freedBytes: result.totalFreedBytes,
    deletedFiles: result.totalDeletedFiles,
    skippedFiles: result.totalSkippedFiles,
    targetsCount: targetIds.length,
  });
  return result;
});

ipcMain.handle('task:cancel-active', async () => {
  if (typeof activeStreamCancel === 'function') {
    const fn = activeStreamCancel;
    activeStreamCancel = null;
    fn();
    return true;
  }
  return false;
});

ipcMain.handle('repair:run', async (_event, toolId) => {
  sendStream('repair:log', { toolId, line: `Iniciando ferramenta: ${toolId}...`, type: 'info' });
  const result = await cleanerService.runRepairTool(
    toolId,
    (line, stream) => {
      sendStream('repair:log', { toolId, line, type: stream });
    },
    (cancelFn) => {
      activeStreamCancel = cancelFn;
    }
  );
  activeStreamCancel = null;
  historyStore.addRepairLog({ toolId, exitCode: result.code, cancelled: Boolean(result.cancelled) });
  if (result.cancelled) {
    sendStream('repair:log', { toolId, line: 'Execução cancelada pelo usuário.', type: 'warn' });
  } else {
    sendStream('repair:log', { toolId, line: `Concluído com código ${result.code}.`, type: result.code === 0 ? 'success' : 'warn' });
  }
  return { code: result.code, cancelled: Boolean(result.cancelled) };
});

ipcMain.handle('security:pick-folder', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Selecionar pasta para verificação antivírus',
    properties: ['openDirectory'],
  });
  if (res.canceled || !res.filePaths.length) return null;
  return res.filePaths[0];
});

ipcMain.handle('security:scan', async (_event, options) => {
  const result = await cleanerService.runMalwareScan(
    options,
    (line, stream) => {
      sendStream('security:log', { line, type: stream });
    },
    (cancelFn) => {
      activeStreamCancel = cancelFn;
    }
  );
  activeStreamCancel = null;
  historyStore.addSecurityLog({ scanType: options.scanType, exitCode: result.code, cancelled: Boolean(result.cancelled) });
  if (result.cancelled) {
    sendStream('security:log', { line: 'Varredura cancelada pelo usuário.', type: 'warn' });
  } else {
    sendStream('security:log', {
      line: result.code === 0
        ? 'Varredura concluída: nenhuma ameaça ativa reportada.'
        : `Varredura finalizada (código ${result.code}). Verifique os detalhes acima.`,
      type: result.code === 0 ? 'success' : 'warn',
    });
  }
  return { code: result.code, cancelled: Boolean(result.cancelled) };
});

ipcMain.handle('security:audit', async () => {
  return cleanerService.runLocalSecurityAudit();
});

// ==================== IPC: System Tools (Users & Reset) ====================
ipcMain.handle('sysTools:list-users', async () => {
  return systemToolsService.listLocalUsers();
});

ipcMain.handle('sysTools:create-user', async (_event, payload) => {
  return systemToolsService.createLocalUser(payload);
});

ipcMain.handle('sysTools:toggle-user', async (_event, { username, enabled }) => {
  return systemToolsService.setLocalUserEnabled(username, enabled);
});

ipcMain.handle('sysTools:reset-pc', async (_event, mode) => {
  return systemToolsService.launchWindowsReset(mode);
});

ipcMain.handle('sysTools:create-restore-point', async (_event, description) => {
  return systemToolsService.createRestorePoint(description);
});

// ==================== IPC: Window Controls ====================
ipcMain.handle('window:minimize', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
});

ipcMain.handle('window:toggle-maximize', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
  return mainWindow.isMaximized();
});

ipcMain.handle('window:close', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
});

ipcMain.handle('window:is-maximized', () => {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow.isMaximized() : false;
});

// ==================== IPC: Health, History & Overclock ====================
ipcMain.handle('health:snapshot', async (_event, saveToHistory = true) => {
  const snap = await healthService.getHealthSnapshot();
  if (saveToHistory && snap) {
    historyStore.addHealthSnapshot({
      cpuLoad: snap.cpu?.loadPercent ?? 0,
      cpuClockMhz: snap.cpu?.currentClockMhz ?? 0,
      cpuTempC: snap.cpu?.temperatureC ?? null,
      ramUsagePct: snap.ram?.usagePercent ?? 0,
      disks: (snap.disks || []).map((d) => ({
        name: d.friendlyName,
        tempC: d.temperatureC,
        wear: d.wearPercent,
        score: d.score,
      })),
    });
  }
  return snap;
});

ipcMain.handle('health:events', async () => {
  return healthService.getHardwareEventHistory();
});

ipcMain.handle('health:clear-history', async () => {
  historyStore.clearHealthSnapshots();
  return true;
});

ipcMain.handle('health:set-power-plan', async (_event, mode) => {
  return healthService.setPowerPlan(mode);
});

ipcMain.handle('health:launch-mem-diag', async () => {
  return healthService.launchMemoryDiagnostic();
});

ipcMain.handle('health:launch-tool', async (_event, exePath) => {
  return healthService.launchExternalTool(exePath);
});

// ==================== IPC: Drivers Online & Offline ====================
ipcMain.handle('drivers:scan-installed', async () => {
  return driverService.scanInstalledDrivers();
});

ipcMain.handle('drivers:search-online', async () => {
  return driverService.searchOnlineDriverUpdates();
});

ipcMain.handle('drivers:install-online', async (_event, updateIds) => {
  sendStream('drivers:log', { line: 'Iniciando atualização de drivers via Windows Update...', type: 'info' });
  const result = await driverService.installOnlineDriverUpdates(
    updateIds,
    (line, stream) => sendStream('drivers:log', { line, type: stream }),
    (cancelFn) => { activeStreamCancel = cancelFn; }
  );
  activeStreamCancel = null;
  return { code: result.code, cancelled: Boolean(result.cancelled) };
});

ipcMain.handle('drivers:pick-folder', async (_event, title) => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: title || 'Selecionar pasta de drivers',
    properties: ['openDirectory'],
  });
  if (res.canceled || !res.filePaths.length) return null;
  return res.filePaths[0];
});

ipcMain.handle('drivers:scan-offline-folder', async (_event, folderPath) => {
  return driverService.scanOfflineDriverFolder(folderPath);
});

ipcMain.handle('drivers:install-offline', async (_event, pkg) => {
  const result = await driverService.installOfflineDriver(
    pkg,
    (line, stream) => sendStream('drivers:log', { line, type: stream }),
    (cancelFn) => { activeStreamCancel = cancelFn; }
  );
  activeStreamCancel = null;
  return { code: result.code, cancelled: Boolean(result.cancelled) };
});

ipcMain.handle('drivers:backup-all', async (_event, destFolder) => {
  const result = await driverService.backupAllDrivers(
    destFolder,
    (line, stream) => sendStream('drivers:log', { line, type: stream }),
    (cancelFn) => { activeStreamCancel = cancelFn; }
  );
  activeStreamCancel = null;
  return { code: result.code, cancelled: Boolean(result.cancelled) };
});

ipcMain.handle('drivers:open-portal', async (_event, url) => {
  if (typeof url === 'string' && url.startsWith('https://')) {
    await shell.openExternal(url);
    return true;
  }
  return false;
});

// ==================== IPC: Apps & Force Uninstaller ====================
ipcMain.handle('apps:list', async () => {
  return appsService.listInstalledApps();
});

ipcMain.handle('apps:uninstall', async (_event, appObj) => {
  const result = await appsService.uninstallApp(
    appObj,
    (line, stream) => sendStream('apps:log', { line, type: stream }),
    (cancelFn) => { activeStreamCancel = cancelFn; }
  );
  activeStreamCancel = null;
  return { code: result.code, cancelled: Boolean(result.cancelled) };
});

ipcMain.handle('apps:check-updates', async () => {
  return installerService.listOutdatedApps();
});

ipcMain.handle('apps:upgrade-one', async (_event, packageId) => {
  const result = await installerService.upgradeWingetPackage(
    packageId,
    (line, stream) => sendStream('apps:log', { line, type: stream }),
    (cancelFn) => { activeStreamCancel = cancelFn; }
  );
  activeStreamCancel = null;
  return { code: result.code, cancelled: Boolean(result.cancelled) };
});

// ==================== IPC: Processes, Services & Restore Points ====================
ipcMain.handle('proc:list', async () => {
  return processService.listRunningProcesses();
});

ipcMain.handle('proc:kill', async (_event, pid) => {
  return processService.killProcess(pid);
});

ipcMain.handle('proc:kill-group', async (_event, pids) => {
  return processService.killProcessGroup(pids);
});

ipcMain.handle('proc:start', async (_event, cmd) => {
  return processService.startProcess(cmd);
});

ipcMain.handle('proc:list-services', async () => {
  return processService.listServices();
});

ipcMain.handle('proc:control-service', async (_event, { name, action, forceRisk = false }) => {
  return processService.controlService(name, action, forceRisk);
});

ipcMain.handle('proc:list-restore-points', async () => {
  return processService.listRestorePoints();
});

ipcMain.handle('proc:open-restore-wizard', async () => {
  return processService.openSystemRestoreWizard();
});

// ==================== IPC: Batch App Installer ====================
function buildInstallerState() {
  const cfg = historyStore.getInstallerConfig();
  return {
    catalog: installerService.getMergedCatalog(cfg),
    profiles: installerService.getMergedProfiles(cfg),
    hiddenCount: (cfg.hiddenIds || []).length,
  };
}

ipcMain.handle('installer:catalog', async () => {
  return buildInstallerState().catalog;
});

ipcMain.handle('installer:get-state', async () => {
  return buildInstallerState();
});

ipcMain.handle('installer:add-app', async (_event, payload) => {
  const rawId = String(payload?.id || '').trim();
  const rawName = String(payload?.name || '').trim();
  const category = String(payload?.category || 'Personalizado').trim() || 'Personalizado';
  const desc = String(payload?.desc || '').trim() || 'Aplicativo adicionado pelo usuário.';
  if (!rawId || !rawName) return { ok: false, error: 'Nome e ID do pacote são obrigatórios.', ...buildInstallerState() };

  const cfg = historyStore.getInstallerConfig();
  const idLower = rawId.toLowerCase();
  cfg.hiddenIds = (cfg.hiddenIds || []).filter((h) => String(h).toLowerCase() !== idLower);

  const inDefault = installerService.getCatalog().some((a) => a.id.toLowerCase() === idLower);
  if (!inDefault) {
    const existingIdx = (cfg.customApps || []).findIndex((a) => String(a.id).toLowerCase() === idLower);
    const entry = {
      id: rawId,
      name: rawName,
      category,
      desc,
      basicKit: false,
      estimate: 'Personalizado',
      isCustom: true,
      matchTerms: [rawName.toLowerCase(), rawId.toLowerCase()],
    };
    if (existingIdx >= 0) cfg.customApps[existingIdx] = entry;
    else cfg.customApps.push(entry);
  }

  historyStore.saveInstallerConfig(cfg);
  return { ok: true, ...buildInstallerState() };
});

ipcMain.handle('installer:remove-app', async (_event, appId) => {
  const idLower = String(appId || '').trim().toLowerCase();
  if (!idLower) return { ok: false, ...buildInstallerState() };

  const cfg = historyStore.getInstallerConfig();
  cfg.customApps = (cfg.customApps || []).filter((a) => String(a.id).toLowerCase() !== idLower);

  const defaultMatch = installerService.getCatalog().find((a) => a.id.toLowerCase() === idLower);
  if (defaultMatch && !(cfg.hiddenIds || []).some((h) => String(h).toLowerCase() === idLower)) {
    cfg.hiddenIds.push(defaultMatch.id);
  }

  historyStore.saveInstallerConfig(cfg);
  return { ok: true, ...buildInstallerState() };
});

ipcMain.handle('installer:restore-catalog', async () => {
  const cfg = historyStore.getInstallerConfig();
  cfg.hiddenIds = [];
  historyStore.saveInstallerConfig(cfg);
  return { ok: true, ...buildInstallerState() };
});

ipcMain.handle('installer:save-profile', async (_event, payload) => {
  const editId = payload?.id ? String(payload.id).trim() : '';
  const name = String(payload?.name || '').trim();
  const description = String(payload?.description || '').trim() || 'Perfil personalizado com aplicativos selecionados.';
  const appIds = Array.isArray(payload?.appIds) ? Array.from(new Set(payload.appIds.map(String).filter(Boolean))) : [];
  if (!name || !appIds.length) {
    return { ok: false, error: 'Informe um nome e selecione pelo menos 1 aplicativo.', ...buildInstallerState() };
  }

  const cfg = historyStore.getInstallerConfig();
  cfg.customProfiles = cfg.customProfiles || [];
  let savedId = editId;

  const existingIdx = editId ? cfg.customProfiles.findIndex((p) => p.id === editId) : -1;
  if (existingIdx >= 0) {
    cfg.customProfiles[existingIdx] = {
      ...cfg.customProfiles[existingIdx],
      name,
      builtin: false,
      description,
      appIds,
    };
  } else {
    savedId = `custom_${Date.now()}`;
    cfg.customProfiles.push({
      id: savedId,
      name,
      builtin: false,
      description,
      appIds,
    });
  }

  historyStore.saveInstallerConfig(cfg);
  return { ok: true, savedProfileId: savedId, ...buildInstallerState() };
});

ipcMain.handle('installer:delete-profile', async (_event, profileId) => {
  const cfg = historyStore.getInstallerConfig();
  cfg.customProfiles = (cfg.customProfiles || []).filter((p) => p.id !== profileId);
  historyStore.saveInstallerConfig(cfg);
  return { ok: true, ...buildInstallerState() };
});

ipcMain.handle('installer:winget-status', async () => {
  return installerService.checkWingetStatus();
});

ipcMain.handle('installer:installed-ids', async () => {
  const cfg = historyStore.getInstallerConfig();
  const catalog = installerService.getMergedCatalog(cfg);
  return installerService.getInstalledCatalogIds(catalog);
});

ipcMain.handle('installer:search-winget', async (_event, query) => {
  return installerService.searchWingetCatalog(query);
});

ipcMain.handle('installer:install-winget', async (_event, packageId) => {
  const result = await installerService.installWingetPackage(
    packageId,
    (line, stream) => sendStream('installer:log', { line, type: stream }),
    (cancelFn) => { activeStreamCancel = cancelFn; }
  );
  activeStreamCancel = null;
  return { code: result.code, cancelled: Boolean(result.cancelled) };
});

ipcMain.handle('installer:scan-offline', async (_event, folderPath) => {
  const cfg = historyStore.getInstallerConfig();
  const catalog = installerService.getMergedCatalog(cfg);
  return installerService.scanOfflineInstallers(folderPath, catalog);
});

ipcMain.handle('installer:install-offline', async (_event, pkg) => {
  const result = await installerService.runOfflineInstaller(
    pkg,
    (line, stream) => sendStream('installer:log', { line, type: stream }),
    (cancelFn) => { activeStreamCancel = cancelFn; }
  );
  activeStreamCancel = null;
  return { code: result.code, cancelled: Boolean(result.cancelled) };
});

// ==================== IPC: Auto Updater ====================
ipcMain.handle('updater:get-info', async () => {
  return updaterService.getUpdaterInfo();
});

ipcMain.handle('updater:check', async () => {
  return updaterService.checkForUpdates();
});

ipcMain.handle('updater:download', async () => {
  return updaterService.downloadUpdate();
});

ipcMain.handle('updater:install', async () => {
  return updaterService.quitAndInstallUpdate();
});

ipcMain.handle('updater:open-releases', async () => {
  return updaterService.openReleasesPage();
});

ipcMain.handle('system:open-github-url', async (_event, url) => {
  if (typeof url === 'string' && url.startsWith('https://github.com/GabrielMs556/SafeHub')) {
    await shell.openExternal(url);
    return true;
  }
  return false;
});

ipcMain.handle('history:get-storage-info', async () => {
  const isPortable = Boolean(app.isPackaged && process.env.PORTABLE_EXECUTABLE_FILE);
  return {
    storageDir: historyStore.baseDir,
    filePath: historyStore.filePath,
    isPortable,
    isPortableFolder: historyStore.baseDir !== app.getPath('userData'),
  };
});

ipcMain.handle('history:export-backup', async () => {
  const res = await dialog.showSaveDialog(mainWindow, {
    title: 'Exportar Configurações e Perfis do SafeHub',
    defaultPath: path.join(app.getPath('desktop') || app.getPath('documents'), 'SafeHub-Backup-Config.json'),
    filters: [{ name: 'Backup SafeHub (JSON)', extensions: ['json'] }],
  });
  if (res.canceled || !res.filePath) return { canceled: true };
  fs.writeFileSync(res.filePath, JSON.stringify(historyStore.exportBackupPayload(), null, 2), 'utf8');
  return { canceled: false, filePath: res.filePath };
});

ipcMain.handle('history:import-backup', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Importar Configurações e Perfis do SafeHub',
    properties: ['openFile'],
    filters: [{ name: 'Backup SafeHub (JSON)', extensions: ['json'] }],
  });
  if (res.canceled || !res.filePaths?.[0]) return { canceled: true };
  const raw = fs.readFileSync(res.filePaths[0], 'utf8');
  const parsed = JSON.parse(raw);
  const imported = historyStore.importBackupPayload(parsed);
  await schedulerService.syncWindowsTasks(historyStore.baseDir, imported.scheduleConfig).catch(() => {});
  return { canceled: false, filePath: res.filePaths[0], imported };
});

// ==================== IPC: Scheduled Maintenance ====================
ipcMain.handle('scheduler:get-state', async () => {
  const storageDir = historyStore.baseDir;
  const config = historyStore.getScheduleConfig();
  const tasks = await schedulerService.getTasksStatus(config);
  const logs = schedulerService.getCombinedLogs(storageDir, historyStore);
  const due = schedulerService.getDueRoutines(storageDir, historyStore);
  return { config, tasks, logs, due };
});

ipcMain.handle('scheduler:save-config', async (_event, cfg) => {
  const storageDir = historyStore.baseDir;
  const saved = historyStore.saveScheduleConfig(cfg);
  const syncRes = await schedulerService.syncWindowsTasks(storageDir, saved);
  const logs = schedulerService.getCombinedLogs(storageDir, historyStore);
  return { ...syncRes, config: saved, logs };
});

ipcMain.handle('scheduler:run-now', async (_event, routine) => {
  const res = await schedulerService.runRoutineNow(
    routine,
    historyStore,
    (line, stream) => sendStream('scheduler:log', { line, type: stream }),
    (cancelFn) => { activeStreamCancel = cancelFn; }
  );
  activeStreamCancel = null;
  return res;
});

