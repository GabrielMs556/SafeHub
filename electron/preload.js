const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('apexAPI', {
  tasks: {
    notifyComplete: payload => ipcRenderer.invoke('task:notify-complete', payload),
    onNotificationOpen: callback => {
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on('task:notification-open', handler);
      return () => ipcRenderer.removeListener('task:notification-open', handler);
    },
  },
  system: {
    checkConnectivity: () => ipcRenderer.invoke('system:check-connectivity'),
    isAdmin: () => ipcRenderer.invoke('system:is-admin'),
    getOverview: () => ipcRenderer.invoke('system:overview'),
    relaunchAdmin: () => ipcRenderer.invoke('system:relaunch-admin'),
    getHistory: () => ipcRenderer.invoke('history:get-all'),
    getStorageInfo: () => ipcRenderer.invoke('history:get-storage-info'),
    exportBackup: () => ipcRenderer.invoke('history:export-backup'),
    importBackup: () => ipcRenderer.invoke('history:import-backup'),
    openGithubUrl: (url) => ipcRenderer.invoke('system:open-github-url', url),
  },
  hardware: {
    scanAll: () => ipcRenderer.invoke('hardware:scan-all'),
    exportReport: (inventory) => ipcRenderer.invoke('hardware:export-report', inventory),
  },
  cleaner: {
    scan: () => ipcRenderer.invoke('cleaner:scan'),
    run: (targetIds) => ipcRenderer.invoke('cleaner:run', targetIds),
    onProgress: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on('cleaner:progress', handler);
      return () => ipcRenderer.removeListener('cleaner:progress', handler);
    },
  },
  repair: {
    run: (toolId) => ipcRenderer.invoke('repair:run', toolId),
    cancel: () => ipcRenderer.invoke('task:cancel-active'),
    onLog: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on('repair:log', handler);
      return () => ipcRenderer.removeListener('repair:log', handler);
    },
  },
  security: {
    onScanItem: callback => {
      const handler = (_event, item) => callback(item);
      ipcRenderer.on('security:scan-item', handler);
      return () => ipcRenderer.removeListener('security:scan-item', handler);
    },
    updateNativeDropArea: bounds => ipcRenderer.invoke('security:native-drop-area', bounds),
    onNativeDrop: callback => {
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on('security:native-drop', handler);
      return () => ipcRenderer.removeListener('security:native-drop', handler);
    },
    droppedFilePath: file => webUtils.getPathForFile(file),
    scanIndependentBatch: options => ipcRenderer.invoke('security:scan-independent-batch', options),
    independentState: () => ipcRenderer.invoke('security:independent-state'),
    importDefinitions: () => ipcRenderer.invoke('security:import-definitions'),
    trustedFiles: () => ipcRenderer.invoke('security:trusted-files'),
    approveFile: (item) => ipcRenderer.invoke('security:approve-file', item),
    revokeTrust: (hash) => ipcRenderer.invoke('security:revoke-trust', hash),
    prepareIndependent: () => ipcRenderer.invoke('security:prepare-independent'),
    updateIndependent: () => ipcRenderer.invoke('security:update-independent'),
    scanIndependent: (options) => ipcRenderer.invoke('security:scan-independent', options),
    status: () => ipcRenderer.invoke('security:status'),
    openWindowsSecurity: () => ipcRenderer.invoke('security:open-windows'),
    pickFile: () => ipcRenderer.invoke('security:pick-file'),
    pickFiles: () => ipcRenderer.invoke('security:pick-files'),
    pickFolder: () => ipcRenderer.invoke('security:pick-folder'),
    scan: (options) => ipcRenderer.invoke('security:scan', options),
    cancel: () => ipcRenderer.invoke('task:cancel-active'),
    audit: () => ipcRenderer.invoke('security:audit'),
    onLog: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on('security:log', handler);
      return () => ipcRenderer.removeListener('security:log', handler);
    },
  },
  sysTools: {
    getCommandPresets: () => ipcRenderer.invoke('sysTools:command-presets'),
    preparePreset: (id, selections) => ipcRenderer.invoke('sysTools:prepare-preset', id, selections),
    runPreset: (id, selections) => ipcRenderer.invoke('sysTools:run-preset', id, selections),
    sendCommandAction: (id, index) => ipcRenderer.invoke('sysTools:send-command-action', id, index),
    getCommandSession: (id) => ipcRenderer.invoke('sysTools:command-session', id),
    disconnectCommand: (id) => ipcRenderer.invoke('sysTools:disconnect-command', id),
    runCommand: (command) => ipcRenderer.invoke('sysTools:run-command', command),
    listUsers: () => ipcRenderer.invoke('sysTools:list-users'),
    createUser: (payload) => ipcRenderer.invoke('sysTools:create-user', payload),
    toggleUser: (username, enabled) => ipcRenderer.invoke('sysTools:toggle-user', { username, enabled }),
    resetPc: (mode) => ipcRenderer.invoke('sysTools:reset-pc', mode),
    createRestorePoint: (description) => ipcRenderer.invoke('sysTools:create-restore-point', description),
  },
  windowControls: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    isShown: () => ipcRenderer.invoke('window:is-shown'),
    onShown: (cb) => {
      const handler = (_e, shown) => cb(shown);
      ipcRenderer.on('window:ready-shown', handler);
      return () => ipcRenderer.removeListener('window:ready-shown', handler);
    },
    onMaximizedChange: (cb) => {
      const handler = (_e, isMax) => cb(isMax);
      ipcRenderer.on('window:maximized', handler);
      return () => ipcRenderer.removeListener('window:maximized', handler);
    },
  },
  health: {
    getSnapshot: (saveToHistory = true) => ipcRenderer.invoke('health:snapshot', saveToHistory),
    getEvents: () => ipcRenderer.invoke('health:events'),
    clearHistory: () => ipcRenderer.invoke('health:clear-history'),
    setPowerPlan: (mode) => ipcRenderer.invoke('health:set-power-plan', mode),
    launchMemDiag: () => ipcRenderer.invoke('health:launch-mem-diag'),
    launchTool: (exePath) => ipcRenderer.invoke('health:launch-tool', exePath),
  },
  drivers: {
    scanInstalled: () => ipcRenderer.invoke('drivers:scan-installed'),
    searchOnline: () => ipcRenderer.invoke('drivers:search-online'),
    installOnline: (updateIds) => ipcRenderer.invoke('drivers:install-online', updateIds),
    pickFolder: (title) => ipcRenderer.invoke('drivers:pick-folder', title),
    scanOfflineFolder: (folderPath) => ipcRenderer.invoke('drivers:scan-offline-folder', folderPath),
    installOffline: (pkg) => ipcRenderer.invoke('drivers:install-offline', pkg),
    backupAll: (destFolder) => ipcRenderer.invoke('drivers:backup-all', destFolder),
    openPortal: (url) => ipcRenderer.invoke('drivers:open-portal', url),
    cancel: () => ipcRenderer.invoke('task:cancel-active'),
    onLog: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on('drivers:log', handler);
      return () => ipcRenderer.removeListener('drivers:log', handler);
    },
  },
  apps: {
    list: () => ipcRenderer.invoke('apps:list'),
    uninstall: (appObj) => ipcRenderer.invoke('apps:uninstall', appObj),
    checkUpdates: () => ipcRenderer.invoke('apps:check-updates'),
    upgrade: (packageId) => ipcRenderer.invoke('apps:upgrade-one', packageId),
    cancel: () => ipcRenderer.invoke('task:cancel-active'),
    onLog: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on('apps:log', handler);
      return () => ipcRenderer.removeListener('apps:log', handler);
    },
  },
  scheduler: {
    getState: () => ipcRenderer.invoke('scheduler:get-state'),
    saveConfig: (cfg) => ipcRenderer.invoke('scheduler:save-config', cfg),
    runNow: (routine) => ipcRenderer.invoke('scheduler:run-now', routine),
    cancel: () => ipcRenderer.invoke('task:cancel-active'),
    onLog: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on('scheduler:log', handler);
      return () => ipcRenderer.removeListener('scheduler:log', handler);
    },
  },
  processes: {
    list: () => ipcRenderer.invoke('proc:list'),
    kill: (pid) => ipcRenderer.invoke('proc:kill', pid),
    killGroup: (pids) => ipcRenderer.invoke('proc:kill-group', pids),
    start: (cmd) => ipcRenderer.invoke('proc:start', cmd),
    listServices: () => ipcRenderer.invoke('proc:list-services'),
    controlService: (name, action, forceRisk = false) => ipcRenderer.invoke('proc:control-service', { name, action, forceRisk }),
    listRestorePoints: () => ipcRenderer.invoke('proc:list-restore-points'),
    openRestoreWizard: () => ipcRenderer.invoke('proc:open-restore-wizard'),
  },
  installer: {
    getCatalog: () => ipcRenderer.invoke('installer:catalog'),
    getState: () => ipcRenderer.invoke('installer:get-state'),
    addApp: (payload) => ipcRenderer.invoke('installer:add-app', payload),
    removeApp: (appId) => ipcRenderer.invoke('installer:remove-app', appId),
    restoreCatalog: () => ipcRenderer.invoke('installer:restore-catalog'),
    saveProfile: (payload) => ipcRenderer.invoke('installer:save-profile', payload),
    deleteProfile: (profileId) => ipcRenderer.invoke('installer:delete-profile', profileId),
    checkWinget: () => ipcRenderer.invoke('installer:winget-status'),
    getInstalledIds: () => ipcRenderer.invoke('installer:installed-ids'),
    searchWinget: (query) => ipcRenderer.invoke('installer:search-winget', query),
    installWinget: (packageId) => ipcRenderer.invoke('installer:install-winget', packageId),
    scanOffline: (folderPath) => ipcRenderer.invoke('installer:scan-offline', folderPath),
    installOffline: (pkg) => ipcRenderer.invoke('installer:install-offline', pkg),
    cancel: () => ipcRenderer.invoke('task:cancel-active'),
    onLog: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on('installer:log', handler);
      return () => ipcRenderer.removeListener('installer:log', handler);
    },
  },
  updater: {
    getInfo: () => ipcRenderer.invoke('updater:get-info'),
    check: () => ipcRenderer.invoke('updater:check'),
    download: () => ipcRenderer.invoke('updater:download'),
    install: () => ipcRenderer.invoke('updater:install'),
    openReleases: () => ipcRenderer.invoke('updater:open-releases'),
    onStatus: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on('updater:status', handler);
      return () => ipcRenderer.removeListener('updater:status', handler);
    },
  },
});

