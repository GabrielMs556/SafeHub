const { app, BrowserWindow, ipcMain, dialog, nativeImage, shell, Notification } = require('electron');
const fs = require('fs');
const path = require('path');

const HistoryStore = require('./services/historyStore');
const systemInfo = require('./services/systemInfo');
const hardwareService = require('./services/hardwareService');
const cleanerService = require('./services/cleanerService');
const securityService = require('./services/securityService');
const independentScanner = require('./services/independentScanner');
const scannerTrust = require('./services/scannerTrust');
const systemToolsService = require('./services/systemToolsService');
const customCommandService = require('./services/customCommandService');
const guidedCommandService = require('./services/guidedCommandService');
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
const primaryInstance = app.requestSingleInstanceLock();
if (!primaryInstance) app.quit();
app.on('second-instance', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show(); mainWindow.focus();
});
const ipcPolicy = require('./services/ipcPolicy').createIpcPolicy({
  assertSender: assertCommandSender,
  onRelease: () => { activeStreamCancel = null; },
});
function registerIpc(channel, handler) { ipcMain.handle(channel, ipcPolicy.wrap(channel, handler)); }
const nativeDropSurface = require('./services/desktopDropReceiver').createDesktopDropReceiver({
  getIsElevated: async () => (await systemInfo.checkIsAdmin()).isAdmin === true,
  onEvent: event => {
    if (event.type === 'files' && activeStreamCancel) return;
    sendStream('security:native-drop', event);
  },
});
let nativeDropAvailability = { checkedAt: 0, ready: false };
registerIpc('security:native-drop-area', async (event, bounds) => {
  assertCommandSender(event);
  if (bounds?.dispose) return nativeDropSurface.update(mainWindow, { dispose: true });
  if (Date.now() - nativeDropAvailability.checkedAt > 1000) {
    const engine = independentScanner.getState(historyStore.baseDir);
    nativeDropAvailability = { checkedAt: Date.now(), ready: engine.engineInstalled && engine.databaseReady };
  }
  const blocked = Boolean(activeStreamCancel || ipcPolicy.isBusy() || !nativeDropAvailability.ready);
  const result = await nativeDropSurface.update(mainWindow, blocked ? { enabled: false } : bounds);
  return { ...result, blocked };
});
const notifyTask = require('./services/taskNotifications').createTaskNotifier({
  Notification, getWindow: () => mainWindow,
  onOpen: sessionId => sendStream('task:notification-open', { sessionId }),
});
registerIpc('task:notify-complete', (event, payload) => {
  assertCommandSender(event);
  return notifyTask(payload);
});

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
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', event => event.preventDefault());
  mainWindow.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));

  if (typeof windowIcon === 'string') {
    mainWindow.setIcon(windowIcon);
  } else if (!windowIcon.isEmpty()) {
    mainWindow.setIcon(windowIcon);
  }

  mainWindow.on('maximize', () => sendStream('window:maximized', true));
  mainWindow.on('unmaximize', () => sendStream('window:maximized', false));
  mainWindow.webContents.on('render-process-gone', () => guidedCommandService.disconnectAll());
  mainWindow.webContents.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) { guidedCommandService.disconnectAll(); nativeDropSurface.stop(); }
  });
  mainWindow.on('closed', () => nativeDropSurface.stop());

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
  if (!primaryInstance) return;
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

app.on('before-quit', () => { guidedCommandService.disconnectAll(); nativeDropSurface.stop(); });

// ==================== IPC: System & Mode ====================
registerIpc('system:check-connectivity', async () => {
  return systemInfo.checkConnectivity();
});

registerIpc('system:is-admin', async () => {
  return systemInfo.checkIsAdmin();
});

registerIpc('system:overview', async () => {
  return systemInfo.getSystemOverview();
});

const relaunchAdmin = require('./services/relaunchService').createAdminRelaunch({
  app, launch: systemInfo.relaunchElevated,
  prepareExit: () => { guidedCommandService.disconnectAll(); nativeDropSurface.stop(); },
});
registerIpc('system:relaunch-admin', relaunchAdmin);

registerIpc('window:is-shown', () => windowShown);

registerIpc('history:get-all', async () => {
  return historyStore.getAll();
});

// ==================== IPC: Hardware Inventory ====================
registerIpc('hardware:scan-all', async () => {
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

registerIpc('hardware:export-report', async (_event, inventory) => {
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
registerIpc('cleaner:scan', async () => {
  return cleanerService.scanCleanTargets();
});

registerIpc('cleaner:run', async (_event, targetIds) => {
  if (activeStreamCancel) throw new Error('Aguarde a verificação ou o reparo em andamento antes de limpar arquivos.');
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

registerIpc('task:cancel-active', async () => {
  if (typeof activeStreamCancel === 'function') {
    const fn = activeStreamCancel;
    // Keep the task reserved until its completion handler finishes cleanup.
    fn();
    return true;
  }
  return false;
});

registerIpc('repair:run', async (_event, toolId) => {
  if (activeStreamCancel) throw new Error('Já existe uma tarefa em andamento.');
  try {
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
  historyStore.addRepairLog({ toolId, exitCode: result.code, cancelled: Boolean(result.cancelled) });
  if (result.cancelled) {
    sendStream('repair:log', { toolId, line: 'Execução cancelada pelo usuário.', type: 'warn' });
  } else {
    sendStream('repair:log', { toolId, line: `Concluído com código ${result.code}.`, type: result.code === 0 ? 'success' : 'warn' });
  }
  return { code: result.code, cancelled: Boolean(result.cancelled) };
  } finally { activeStreamCancel = null; }
});

registerIpc('security:pick-folder', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Selecionar pasta para verificação antivírus',
    properties: ['openDirectory'],
  });
  if (res.canceled || !res.filePaths.length) return null;
  return res.filePaths[0];
});

registerIpc('security:scan', async (_event, options) => {
  if (activeStreamCancel) throw new Error('Já existe uma tarefa em andamento.');
  try {
  const result = await securityService.scan(
    options,
    (line, stream) => {
      sendStream('security:log', { line, type: stream });
    },
    (cancelFn) => {
      activeStreamCancel = cancelFn;
    }
  );
  historyStore.addSecurityLog({ scanType: options?.scanType || 'quick', exitCode: result.code, cancelled: result.cancelled, resultTitle: result.summary.title });
  return result;
  } finally { activeStreamCancel = null; }
});

registerIpc('security:status', () => securityService.getStatus());
registerIpc('security:independent-state', () => independentScanner.getState(historyStore.baseDir));
registerIpc('security:scan-independent-batch', async (_event, options) => {
  if (activeStreamCancel) throw new Error('Aguarde a tarefa em andamento.');
  // Reserve the task before asynchronous path validation as well.
  let pendingCancel = false;
  activeStreamCancel = () => { pendingCancel = true; };
  try {
    const result = await require('./services/scannerBatch').scanBatch({
      targets: options?.targets, updateFirst: options?.updateFirst !== false,
      largeFiles: options?.largeFiles === true,
      operation: (settings, onLine, onSpawn, onProgress) => independentScanner.operation(historyStore.baseDir, settings, onLine, onSpawn, onProgress),
      onItem: item => sendStream('security:scan-item', item),
      onLine: (line, type) => sendStream('security:log', { line, type }),
      onSpawn: cancel => { activeStreamCancel = cancel; if (pendingCancel) cancel(); },
    });
    historyStore.addSecurityLog({ engine: 'ClamAV', scanType: 'batch', exitCode: result.code, cancelled: result.cancelled, detections: result.report.detectionCount });
    return result;
  } finally { activeStreamCancel = null; }
});
registerIpc('security:import-definitions', async () => {
  if (activeStreamCancel) throw new Error('Aguarde a tarefa em andamento.');
  const selected = await dialog.showOpenDialog(mainWindow, { title: 'Selecionar pasta do ClamAV ou database (PC / pendrive)', properties: ['openDirectory'] });
  if (selected.canceled || !selected.filePaths[0]) return null;
  if (activeStreamCancel) throw new Error('Aguarde a tarefa em andamento.');
  return independentScanner.importDefinitions(historyStore.baseDir, selected.filePaths[0]);
});
registerIpc('security:trusted-files', () => scannerTrust.list(historyStore.baseDir));
registerIpc('security:revoke-trust', (_event, hash) => scannerTrust.revoke(historyStore.baseDir, hash));
registerIpc('security:approve-file', async (_event, item) => {
  if (activeStreamCancel) throw new Error('Aguarde a varredura terminar.');
  if (!item || !/^[a-f0-9]{64}$/.test(item.sha256)) throw new Error('Faça uma nova varredura para identificar o arquivo.');
  const answer = await dialog.showMessageBox(mainWindow, {
    type: 'warning', title: 'Aprovar possível falso positivo',
    message: 'Você verificou esse arquivo e deseja criar uma exceção?',
    detail: `${item.file}\n\nA aprovação vale apenas para este caminho e conteúdo (SHA-256). Ela não comprova que o arquivo é seguro e não modifica seu antivírus principal.`,
    buttons: ['Cancelar', 'Aprovar este arquivo'], defaultId: 0, cancelId: 0,
  });
  if (answer.response !== 1) return false;
  await scannerTrust.approve(historyStore.baseDir, item.file, item.sha256);
  return true;
});
async function runIndependentScan(options) {
  if (activeStreamCancel) throw new Error('Já existe uma tarefa em andamento.');
  try {
    const result = await independentScanner.operation(historyStore.baseDir, options,
      (line, type) => sendStream('security:log', { line, type }),
      cancel => { activeStreamCancel = cancel; });
    if (!options.prepare && !options.updateOnly) historyStore.addSecurityLog({ engine: 'ClamAV', scanType: 'independent', exitCode: result.code, cancelled: result.cancelled, detections: result.report?.detectionCount || 0 });
    return result;
  } finally { activeStreamCancel = null; }
}
registerIpc('security:prepare-independent', async () => {
  if (independentScanner.getState(historyStore.baseDir).engineInstalled) return runIndependentScan({ prepare: true });
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'info', title: 'Preparar verificador independente',
    message: 'Instalar o ClamAV e baixar as definições oficiais?',
    detail: 'Será usado o pacote Cisco.ClamAV da fonte winget. A primeira preparação pode baixar centenas de MB, usar espaço em disco e solicitar autorização do Windows. O ClamAV é um componente de terceiros com licença própria (https://www.clamav.net/downloads). Ao continuar, você autoriza a instalação pelo WinGet e a aceitação dos termos do pacote/fonte. O SafeHub não configurará proteção residente e não removerá seu antivírus atual. Esta etapa não verifica nem apaga arquivos.',
    buttons: ['Cancelar', 'Preparar verificador'], defaultId: 0, cancelId: 0, noLink: true,
  });
  if (response !== 1) return { cancelled: true };
  return runIndependentScan({ prepare: true });
});
registerIpc('security:update-independent', () => runIndependentScan({ updateOnly: true }));
registerIpc('security:scan-independent', (_event, options) => runIndependentScan({ target: options?.systemDrive ? `${process.env.SystemDrive || 'C:'}\\` : options?.target, updateFirst: options?.updateFirst !== false, largeFiles: options?.largeFiles === true }));
registerIpc('security:open-windows', () => securityService.openWindowsSecurity());
registerIpc('security:pick-file', async () => {
  const res = await dialog.showOpenDialog(mainWindow, { title: 'Selecionar arquivo para verificação antivírus', properties: ['openFile'] });
  return res.canceled ? null : res.filePaths[0] || null;
});
registerIpc('security:pick-files', async () => {
  const selected = await dialog.showOpenDialog(mainWindow, { title: 'Selecionar arquivos para verificar', properties: ['openFile', 'multiSelections'] });
  return selected.canceled ? [] : selected.filePaths;
});

registerIpc('security:audit', async () => {
  return securityService.auditPersistence();
});

// ==================== IPC: System Tools (Users & Reset) ====================
function assertCommandSender(event) {
  const expected = require('url').pathToFileURL(path.join(__dirname, '..', 'src', 'index.html')).href;
  if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame || event.senderFrame.url.split('#')[0] !== expected) {
    throw new Error('Origem inválida.');
  }
}

registerIpc('sysTools:command-presets', event => {
  assertCommandSender(event);
  return guidedCommandService.commands.map(preset => guidedCommandService.getPreset(preset.id));
});

registerIpc('sysTools:prepare-preset', (event, id, selections) => {
  assertCommandSender(event);
  return guidedCommandService.preparePreset(id, selections);
});

registerIpc('sysTools:run-preset', async (event, id, selections) => {
  assertCommandSender(event);
  const preset = guidedCommandService.preparePreset(id, selections);
  const steps = preset.steps.map(step => `${step.title}\n${step.description || ''}\n${step.actions.map(action => `${action.waitFor ? `Ao detectar: ${action.waitFor}\nEnviar automaticamente: ` : 'Enviar ao clicar: '}${action.input || '(vazio)'}${action.enter ? ' + Enter' : ''}`).join('\n')}`).join('\n\n');
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'warning', title: 'Executar PowerShell como administrador',
    message: `Executar: ${preset.title}?`,
    detail: `Será necessário abrir o PowerShell como administrador e autorizar o Windows (UAC).\n\nComando:\n${preset.command}\n\n${steps ? `Respostas selecionadas:\n${steps}` : 'Este comando não tem respostas cadastradas.'}`,
    buttons: ['Cancelar', 'Executar como administrador'], defaultId: 0, cancelId: 0, noLink: true,
  });
  if (response !== 1) return { cancelled: true };
  return guidedCommandService.launch(id, selections);
});

registerIpc('sysTools:send-command-action', (event, id, index) => {
  assertCommandSender(event);
  return guidedCommandService.sendAction(id, index);
});
registerIpc('sysTools:command-session', (event, id) => {
  assertCommandSender(event);
  return guidedCommandService.snapshot(id);
});
registerIpc('sysTools:disconnect-command', (event, id) => {
  assertCommandSender(event);
  guidedCommandService.disconnect(id);
});

registerIpc('sysTools:run-command', async (event, command) => {
  if (event.sender !== mainWindow?.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) {
    throw new Error('Origem inválida.');
  }
  customCommandService.validateCommand(command);
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    title: 'Executar PowerShell como administrador',
    message: 'Para executar este comando, será necessário abrir o PowerShell como administrador.',
    detail: `O Windows poderá solicitar autorização (UAC). Execute apenas comandos em que você confia, pois eles terão acesso de administrador. A janela ficará aberta para acompanhar o resultado.\n\nComando:\n${command}`,
    buttons: ['Cancelar', 'Executar como administrador'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  if (response !== 1) return { cancelled: true };
  return customCommandService.launch(command);
});

registerIpc('sysTools:list-users', async () => {
  return systemToolsService.listLocalUsers();
});

registerIpc('sysTools:create-user', async (_event, payload) => {
  return systemToolsService.createLocalUser(payload);
});

registerIpc('sysTools:toggle-user', async (_event, { username, enabled }) => {
  return systemToolsService.setLocalUserEnabled(username, enabled);
});

registerIpc('sysTools:reset-pc', async (_event, mode) => {
  return systemToolsService.launchWindowsReset(mode);
});

registerIpc('sysTools:create-restore-point', async (_event, description) => {
  return systemToolsService.createRestorePoint(description);
});

// ==================== IPC: Window Controls ====================
registerIpc('window:minimize', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
});

registerIpc('window:toggle-maximize', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
  return mainWindow.isMaximized();
});

registerIpc('window:close', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
});

registerIpc('window:is-maximized', () => {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow.isMaximized() : false;
});

// ==================== IPC: Health, History & Overclock ====================
registerIpc('health:snapshot', async (_event, saveToHistory = true) => {
  const snap = await healthService.getHealthSnapshot();
  if (saveToHistory && snap) {
    historyStore.addHealthSnapshot({
      cpuLoad: snap.cpu?.loadPercent ?? null,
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

registerIpc('health:events', async () => {
  return healthService.getHardwareEventHistory();
});

registerIpc('health:clear-history', async () => {
  historyStore.clearHealthSnapshots();
  return true;
});

registerIpc('health:set-power-plan', async (_event, mode) => {
  return healthService.setPowerPlan(mode);
});

registerIpc('health:launch-mem-diag', async () => {
  return healthService.launchMemoryDiagnostic();
});

registerIpc('health:launch-tool', async (_event, exePath) => {
  return healthService.launchExternalTool(exePath);
});

// ==================== IPC: Drivers Online & Offline ====================
registerIpc('drivers:scan-installed', async () => {
  return driverService.scanInstalledDrivers();
});

registerIpc('drivers:search-online', async () => {
  return driverService.searchOnlineDriverUpdates();
});

registerIpc('drivers:install-online', async (_event, updateIds) => {
  sendStream('drivers:log', { line: 'Iniciando atualização de drivers via Windows Update...', type: 'info' });
  const result = await driverService.installOnlineDriverUpdates(
    updateIds,
    (line, stream) => sendStream('drivers:log', { line, type: stream }),
    (cancelFn) => { activeStreamCancel = cancelFn; }
  );
  activeStreamCancel = null;
  return { code: result.code, cancelled: Boolean(result.cancelled) };
});

registerIpc('drivers:pick-folder', async (_event, title) => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: title || 'Selecionar pasta de drivers',
    properties: ['openDirectory'],
  });
  if (res.canceled || !res.filePaths.length) return null;
  return res.filePaths[0];
});

registerIpc('drivers:scan-offline-folder', async (_event, folderPath) => {
  return driverService.scanOfflineDriverFolder(folderPath);
});

registerIpc('drivers:install-offline', async (_event, pkg) => {
  const result = await driverService.installOfflineDriver(
    pkg,
    (line, stream) => sendStream('drivers:log', { line, type: stream }),
    (cancelFn) => { activeStreamCancel = cancelFn; }
  );
  activeStreamCancel = null;
  return { code: result.code, cancelled: Boolean(result.cancelled) };
});

registerIpc('drivers:backup-all', async (_event, destFolder) => {
  const result = await driverService.backupAllDrivers(
    destFolder,
    (line, stream) => sendStream('drivers:log', { line, type: stream }),
    (cancelFn) => { activeStreamCancel = cancelFn; }
  );
  activeStreamCancel = null;
  return { code: result.code, cancelled: Boolean(result.cancelled) };
});

registerIpc('drivers:open-portal', async (_event, url) => {
  if (typeof url === 'string' && url.startsWith('https://')) {
    await shell.openExternal(url);
    return true;
  }
  return false;
});

// ==================== IPC: Apps & Force Uninstaller ====================
registerIpc('apps:list', async () => {
  return appsService.listInstalledApps();
});

registerIpc('apps:uninstall', async (_event, appObj) => {
  const result = await appsService.uninstallApp(
    appObj,
    (line, stream) => sendStream('apps:log', { line, type: stream }),
    (cancelFn) => { activeStreamCancel = cancelFn; }
  );
  activeStreamCancel = null;
  return { code: result.code, cancelled: Boolean(result.cancelled) };
});

registerIpc('apps:check-updates', async () => {
  return installerService.listOutdatedApps();
});

registerIpc('apps:upgrade-one', async (_event, packageId) => {
  const result = await installerService.upgradeWingetPackage(
    packageId,
    (line, stream) => sendStream('apps:log', { line, type: stream }),
    (cancelFn) => { activeStreamCancel = cancelFn; }
  );
  activeStreamCancel = null;
  return { code: result.code, cancelled: Boolean(result.cancelled) };
});

// ==================== IPC: Processes, Services & Restore Points ====================
registerIpc('proc:list', async () => {
  return processService.listRunningProcesses();
});

registerIpc('proc:kill', async (_event, pid) => {
  return processService.killProcess(pid);
});

registerIpc('proc:kill-group', async (_event, pids) => {
  return processService.killProcessGroup(pids);
});

registerIpc('proc:start', async (_event, cmd) => {
  return processService.startProcess(cmd);
});

registerIpc('proc:list-services', async () => {
  return processService.listServices();
});

registerIpc('proc:control-service', async (_event, { name, action, forceRisk = false }) => {
  return processService.controlService(name, action, forceRisk);
});

registerIpc('proc:list-restore-points', async () => {
  return processService.listRestorePoints();
});

registerIpc('proc:open-restore-wizard', async () => {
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

registerIpc('installer:catalog', async () => {
  return buildInstallerState().catalog;
});

registerIpc('installer:get-state', async () => {
  return buildInstallerState();
});

registerIpc('installer:add-app', async (_event, payload) => {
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

registerIpc('installer:remove-app', async (_event, appId) => {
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

registerIpc('installer:restore-catalog', async () => {
  const cfg = historyStore.getInstallerConfig();
  cfg.hiddenIds = [];
  historyStore.saveInstallerConfig(cfg);
  return { ok: true, ...buildInstallerState() };
});

registerIpc('installer:save-profile', async (_event, payload) => {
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

registerIpc('installer:delete-profile', async (_event, profileId) => {
  const cfg = historyStore.getInstallerConfig();
  cfg.customProfiles = (cfg.customProfiles || []).filter((p) => p.id !== profileId);
  historyStore.saveInstallerConfig(cfg);
  return { ok: true, ...buildInstallerState() };
});

registerIpc('installer:winget-status', async () => {
  return installerService.checkWingetStatus();
});

registerIpc('installer:installed-ids', async () => {
  const cfg = historyStore.getInstallerConfig();
  const catalog = installerService.getMergedCatalog(cfg);
  return installerService.getInstalledCatalogIds(catalog);
});

registerIpc('installer:search-winget', async (_event, query) => {
  return installerService.searchWingetCatalog(query);
});

registerIpc('installer:install-winget', async (_event, packageId) => {
  const result = await installerService.installWingetPackage(
    packageId,
    (line, stream) => sendStream('installer:log', { line, type: stream }),
    (cancelFn) => { activeStreamCancel = cancelFn; }
  );
  activeStreamCancel = null;
  return { code: result.code, cancelled: Boolean(result.cancelled) };
});

registerIpc('installer:scan-offline', async (_event, folderPath) => {
  const cfg = historyStore.getInstallerConfig();
  const catalog = installerService.getMergedCatalog(cfg);
  return installerService.scanOfflineInstallers(folderPath, catalog);
});

registerIpc('installer:install-offline', async (_event, pkg) => {
  const result = await installerService.runOfflineInstaller(
    pkg,
    (line, stream) => sendStream('installer:log', { line, type: stream }),
    (cancelFn) => { activeStreamCancel = cancelFn; }
  );
  activeStreamCancel = null;
  return { code: result.code, cancelled: Boolean(result.cancelled) };
});

// ==================== IPC: Auto Updater ====================
registerIpc('updater:get-info', async () => {
  return updaterService.getUpdaterInfo();
});

registerIpc('updater:check', async () => {
  return updaterService.checkForUpdates();
});

registerIpc('updater:download', async () => {
  return updaterService.downloadUpdate();
});

registerIpc('updater:install', async () => {
  return updaterService.quitAndInstallUpdate();
});

registerIpc('updater:open-releases', async () => {
  return updaterService.openReleasesPage();
});

registerIpc('system:open-github-url', async (_event, url) => {
  if (typeof url === 'string' && url.startsWith('https://github.com/GabrielMs556/SafeHub')) {
    await shell.openExternal(url);
    return true;
  }
  return false;
});

registerIpc('history:get-storage-info', async () => {
  const isPortable = Boolean(app.isPackaged && process.env.PORTABLE_EXECUTABLE_FILE);
  return {
    storageDir: historyStore.baseDir,
    filePath: historyStore.filePath,
    isPortable,
    isPortableFolder: historyStore.baseDir !== app.getPath('userData'),
  };
});

registerIpc('history:export-backup', async () => {
  const res = await dialog.showSaveDialog(mainWindow, {
    title: 'Exportar Configurações e Perfis do SafeHub',
    defaultPath: path.join(app.getPath('desktop') || app.getPath('documents'), 'SafeHub-Backup-Config.json'),
    filters: [{ name: 'Backup SafeHub (JSON)', extensions: ['json'] }],
  });
  if (res.canceled || !res.filePath) return { canceled: true };
  fs.writeFileSync(res.filePath, JSON.stringify(historyStore.exportBackupPayload(), null, 2), 'utf8');
  return { canceled: false, filePath: res.filePath };
});

registerIpc('history:import-backup', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Importar Configurações e Perfis do SafeHub',
    properties: ['openFile'],
    filters: [{ name: 'Backup SafeHub (JSON)', extensions: ['json'] }],
  });
  if (res.canceled || !res.filePaths?.[0]) return { canceled: true };
  const raw = fs.readFileSync(res.filePaths[0], 'utf8');
  const parsed = JSON.parse(raw);
  const imported = historyStore.importBackupPayload(parsed);
  const sync = await schedulerService.syncWindowsTasks(historyStore.baseDir, imported.scheduleConfig);
  if (!sync.ok) throw new Error('Backup importado, mas não foi possível confirmar os agendamentos no Windows: ' + sync.warnings.join(' • '));
  return { canceled: false, filePath: res.filePaths[0], imported };
});

// ==================== IPC: Scheduled Maintenance ====================
registerIpc('scheduler:get-state', async () => {
  const storageDir = historyStore.baseDir;
  const config = historyStore.getScheduleConfig();
  const tasks = await schedulerService.getTasksStatus(config);
  const logs = schedulerService.getCombinedLogs(storageDir, historyStore);
  const due = schedulerService.getDueRoutines(storageDir, historyStore);
  return { config, tasks, logs, due };
});

registerIpc('scheduler:save-config', async (_event, cfg) => {
  const storageDir = historyStore.baseDir;
  const saved = historyStore.saveScheduleConfig(cfg);
  const syncRes = await schedulerService.syncWindowsTasks(storageDir, saved);
  const logs = schedulerService.getCombinedLogs(storageDir, historyStore);
  return { ...syncRes, config: saved, logs };
});

registerIpc('scheduler:run-now', async (_event, routine) => {
  const res = await schedulerService.runRoutineNow(
    routine,
    historyStore,
    (line, stream) => sendStream('scheduler:log', { line, type: stream }),
    (cancelFn) => { activeStreamCancel = cancelFn; }
  );
  activeStreamCancel = null;
  return res;
});

