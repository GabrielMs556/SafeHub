const fs = require('fs');
const path = require('path');

class HistoryStore {
  constructor(baseDir) {
    this.baseDir = baseDir;
    this.filePath = path.join(baseDir, 'safehub-history.json');
    this.legacyPath = path.join(baseDir, 'apexcare-history.json');
    this.data = this._load();
  }

  _defaultData() {
    return {
      cleaningLogs: [],
      repairLogs: [],
      securityLogs: [],
      hardwareSnapshots: [],
      healthSnapshots: [],
      installerConfig: {
        customApps: [],
        hiddenIds: [],
        customProfiles: [],
      },
      scheduleConfig: {
        runOnAppOpen: true,
        onLogon: {
          enabled: false,
          cleanTemp: true,
          quickMalwareScan: true,
          dismCheckHealth: true,
          lastRunAt: null,
        },
        weekly: {
          enabled: false,
          intervalDays: 7,
          deepClean: true,
          sfcAndDismScan: true,
          fullMalwareScan: true,
          healthSnapshot: true,
          lastRunAt: null,
        },
        customRoutines: [],
      },
      scheduleLogs: [],
      preferences: {
        lastConnectionMode: null,
      },
    };
  }

  _load() {
    try {
      const target = fs.existsSync(this.filePath)
        ? this.filePath
        : (fs.existsSync(this.legacyPath) ? this.legacyPath : null);
      if (target) {
        const raw = fs.readFileSync(target, 'utf8');
        const parsed = JSON.parse(raw);
        const defaults = this._defaultData();
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaults;
        const data = { ...defaults, ...parsed };
        for (const key of ['cleaningLogs', 'repairLogs', 'securityLogs', 'hardwareSnapshots', 'healthSnapshots', 'scheduleLogs']) {
          data[key] = Array.isArray(parsed[key]) ? parsed[key].filter(item => item && typeof item === 'object').slice(0, 60) : [];
        }
        return data;
      }
    } catch {}
    return this._defaultData();
  }

  _save() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const temporary = this.filePath + '.tmp';
      fs.writeFileSync(temporary, JSON.stringify(this.data, null, 2), 'utf8');
      fs.renameSync(temporary, this.filePath);
    } catch (err) {
      console.error('Failed to save history:', err);
      throw new Error('Não foi possível salvar os dados do SafeHub. Confira espaço e permissão na pasta de dados.');
    }
  }

  addCleaningLog(entry) {
    this.data.cleaningLogs.unshift({
      id: Date.now().toString(36),
      timestamp: new Date().toISOString(),
      ...entry,
    });
    this.data.cleaningLogs = this.data.cleaningLogs.slice(0, 50);
    this._save();
  }

  addRepairLog(entry) {
    this.data.repairLogs.unshift({
      id: Date.now().toString(36),
      timestamp: new Date().toISOString(),
      ...entry,
    });
    this.data.repairLogs = this.data.repairLogs.slice(0, 50);
    this._save();
  }

  addSecurityLog(entry) {
    this.data.securityLogs.unshift({
      id: Date.now().toString(36),
      timestamp: new Date().toISOString(),
      ...entry,
    });
    this.data.securityLogs = this.data.securityLogs.slice(0, 50);
    this._save();
  }

  addHardwareSnapshot(snapshot) {
    this.data.hardwareSnapshots.unshift({
      id: Date.now().toString(36),
      timestamp: new Date().toISOString(),
      ...snapshot,
    });
    this.data.hardwareSnapshots = this.data.hardwareSnapshots.slice(0, 30);
    this._save();
  }

  addHealthSnapshot(snapshot) {
    if (!Array.isArray(this.data.healthSnapshots)) {
      this.data.healthSnapshots = [];
    }
    this.data.healthSnapshots.unshift({
      id: Date.now().toString(36),
      timestamp: new Date().toISOString(),
      ...snapshot,
    });
    this.data.healthSnapshots = this.data.healthSnapshots.slice(0, 60);
    this._save();
  }

  clearHealthSnapshots() {
    this.data.healthSnapshots = [];
    this._save();
  }

  getInstallerConfig() {
    if (!this.data.installerConfig) {
      this.data.installerConfig = { customApps: [], hiddenIds: [], customProfiles: [] };
    }
    return {
      customApps: Array.isArray(this.data.installerConfig.customApps) ? this.data.installerConfig.customApps : [],
      hiddenIds: Array.isArray(this.data.installerConfig.hiddenIds) ? this.data.installerConfig.hiddenIds : [],
      customProfiles: Array.isArray(this.data.installerConfig.customProfiles) ? this.data.installerConfig.customProfiles : [],
    };
  }

  saveInstallerConfig(cfg) {
    this.data.installerConfig = {
      customApps: Array.isArray(cfg.customApps) ? cfg.customApps : [],
      hiddenIds: Array.isArray(cfg.hiddenIds) ? cfg.hiddenIds : [],
      customProfiles: Array.isArray(cfg.customProfiles) ? cfg.customProfiles : [],
    };
    this._save();
    return this.data.installerConfig;
  }

  getScheduleConfig() {
    const def = this._defaultData().scheduleConfig;
    const cur = this.data.scheduleConfig || {};
    return {
      runOnAppOpen: cur.runOnAppOpen !== undefined ? Boolean(cur.runOnAppOpen) : def.runOnAppOpen,
      onLogon: { ...def.onLogon, ...(cur.onLogon || {}) },
      weekly: { ...def.weekly, ...(cur.weekly || {}) },
      customRoutines: Array.isArray(cur.customRoutines) ? cur.customRoutines : [],
    };
  }

  saveScheduleConfig(cfg) {
    const custom = Array.isArray(cfg?.customRoutines) ? cfg.customRoutines : [];
    const ids = new Set();
    for (const routine of custom) {
      if (!routine || typeof routine.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(routine.id) || ids.has(routine.id)) throw new Error('Identificador de rotina inválido ou duplicado.');
      ids.add(routine.id);
    }
    const def = this._defaultData().scheduleConfig;
    this.data.scheduleConfig = {
      runOnAppOpen: cfg?.runOnAppOpen !== undefined ? Boolean(cfg.runOnAppOpen) : def.runOnAppOpen,
      onLogon: { ...def.onLogon, ...(cfg?.onLogon || {}) },
      weekly: { ...def.weekly, ...(cfg?.weekly || {}) },
      customRoutines: Array.isArray(cfg?.customRoutines) ? cfg.customRoutines : [],
    };
    this._save();
    return this.data.scheduleConfig;
  }

  exportBackupPayload() {
    return {
      app: 'SafeHub',
      exportedAt: new Date().toISOString(),
      installerConfig: this.getInstallerConfig(),
      scheduleConfig: this.getScheduleConfig(),
    };
  }

  importBackupPayload(payload) {
    if (!payload || typeof payload !== 'object' || payload.app !== 'SafeHub') {
      throw new Error('Arquivo de backup inválido.');
    }
    if (payload.installerConfig) {
      this.saveInstallerConfig(payload.installerConfig);
    }
    if (payload.scheduleConfig) {
      const cfg = payload.scheduleConfig;
      this.saveScheduleConfig({ ...cfg, runOnAppOpen: false,
        onLogon: { ...cfg.onLogon, enabled: false }, weekly: { ...cfg.weekly, enabled: false },
        customRoutines: (Array.isArray(cfg.customRoutines) ? cfg.customRoutines : []).map(r => ({ ...r, enabled: false })),
      });
    }
    return {
      installerConfig: this.getInstallerConfig(),
      scheduleConfig: this.getScheduleConfig(),
    };
  }

  addScheduleLog(entry) {
    if (!Array.isArray(this.data.scheduleLogs)) {
      this.data.scheduleLogs = [];
    }
    this.data.scheduleLogs.unshift({
      id: Date.now().toString(36),
      timestamp: new Date().toISOString(),
      ...entry,
    });
    this.data.scheduleLogs = this.data.scheduleLogs.slice(0, 40);
    this._save();
  }

  getScheduleLogs() {
    return Array.isArray(this.data.scheduleLogs) ? this.data.scheduleLogs : [];
  }

  getAll() {
    return this.data;
  }
}

module.exports = HistoryStore;

