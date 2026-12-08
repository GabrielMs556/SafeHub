const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const HistoryStore = require('../electron/services/historyStore');

test('corrupt record shapes cannot break history operations; saves replace atomically', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'safehub-history-test-'));
  const file = path.join(root, 'safehub-history.json');
  fs.writeFileSync(file, JSON.stringify({ cleaningLogs: null, repairLogs: 'bad', hardwareSnapshots: {} }));
  const store = new HistoryStore(root);
  store.addCleaningLog({ freedBytes: 1 });
  store.addRepairLog({ exitCode: 1 });
  store.addHardwareSnapshot({ cpu: 'test' });
  assert.equal(JSON.parse(fs.readFileSync(file)).cleaningLogs.length, 1);
  assert.equal(fs.existsSync(file + '.tmp'), false);
});

test('imported schedules remain disabled until explicitly enabled', () => {
  const store = new HistoryStore(fs.mkdtempSync(path.join(os.tmpdir(), 'safehub-history-test-')));
  const result = store.importBackupPayload({ app: 'SafeHub', scheduleConfig: {
    runOnAppOpen: true, onLogon: { enabled: true }, weekly: { enabled: true }, customRoutines: [{ id: 'one', enabled: true }],
  } });
  assert.equal(result.scheduleConfig.runOnAppOpen, false);
  assert.equal(result.scheduleConfig.onLogon.enabled, false);
  assert.equal(result.scheduleConfig.weekly.enabled, false);
  assert.equal(result.scheduleConfig.customRoutines[0].enabled, false);
  assert.throws(() => store.importBackupPayload({ other: 'data' }), /inválido/);
  assert.throws(() => store.saveScheduleConfig({ customRoutines: [{ id: '" -Command malicious' }] }), /inválido/);
});
