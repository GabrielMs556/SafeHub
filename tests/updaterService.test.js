const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

function setup({ packaged = true, portable = false, fakeTimers = false } = {}) {
  const updater = new EventEmitter();
  let calls = 0;
  let behavior = async () => {
    updater.emit('update-not-available');
    return { updateInfo: { version: '1.0.2' } };
  };
  updater.checkForUpdates = () => { calls++; return behavior(); };
  const timers = [];
  const context = {
    module: { exports: {} }, process: { env: portable ? { PORTABLE_EXECUTABLE_FILE: 'SafeHub.exe' } : {} },
    require(name) {
      if (name === 'electron') return { app: { getVersion: () => '1.0.2', isPackaged: packaged }, shell: {} };
      if (name === 'electron-updater') return { autoUpdater: updater };
      throw new Error(name);
    },
    setTimeout: fakeTimers ? cb => { timers.push(cb); return timers.length; } : setTimeout,
    clearTimeout: fakeTimers ? () => {} : clearTimeout, setImmediate,
  };
  vm.runInNewContext(fs.readFileSync('electron/services/updaterService.js', 'utf8'), context);
  const service = context.module.exports;
  const statuses = [];
  service.initUpdater(status => statuses.push(status));
  return { service, updater, statuses, timers, get calls() { return calls; }, setBehavior(fn) { behavior = fn; } };
}

test('checking publishes loading and a conclusive up-to-date result', async () => {
  const s = setup();
  const result = await s.service.checkForUpdates();
  assert.equal(s.statuses[0].state, 'checking');
  assert.equal(result.state, 'not-available');
  assert.equal(result.currentVersion, '1.0.2');
});

test('development mode does not pretend the app is up to date', async () => {
  const s = setup({ packaged: false });
  const result = await s.service.checkForUpdates();
  assert.equal(result.state, 'unsupported');
  assert.equal(s.calls, 0);
});

test('new versions have distinct installed and portable states', async () => {
  for (const portable of [false, true]) {
    const s = setup({ portable });
    s.setBehavior(async () => { s.updater.emit('update-available', { version: '1.1.0' }); return { updateInfo: {} }; });
    const result = await s.service.checkForUpdates();
    assert.equal(result.state, portable ? 'portable-available' : 'available');
    assert.equal(result.availableVersion, '1.1.0');
  }
});

test('connection and missing release failures do not become up-to-date results', async () => {
  for (const message of ['ENOTFOUND github.com', 'Cannot find latest.yml (404)']) {
    const s = setup();
    s.setBehavior(async () => { throw new Error(message); });
    const result = await s.service.checkForUpdates();
    assert.equal(result.state, 'error');
    assert.ok(result.message);
  }
});

test('inactive updater and inconclusive results are reported explicitly', async () => {
  const s = setup();
  s.setBehavior(async () => null);
  assert.equal((await s.service.checkForUpdates()).state, 'unsupported');
  s.setBehavior(async () => ({}));
  assert.equal((await s.service.checkForUpdates()).state, 'error');
});

test('concurrent checks share a request and retries work after a failure', async () => {
  const s = setup();
  let reject;
  s.setBehavior(() => new Promise((_, no) => { reject = no; }));
  const first = s.service.checkForUpdates(), second = s.service.checkForUpdates();
  assert.equal(first, second);
  assert.equal(s.calls, 1);
  reject(new Error('connection failed'));
  await first;
  s.setBehavior(async () => { s.updater.emit('update-not-available'); return {}; });
  assert.equal((await s.service.checkForUpdates()).state, 'not-available');
  assert.equal(s.calls, 2);
});

test('a stalled check exits loading after its timeout', async () => {
  const s = setup({ fakeTimers: true });
  s.setBehavior(() => new Promise(() => {}));
  const pending = s.service.checkForUpdates();
  s.timers[0]();
  assert.equal((await pending).state, 'error');
  assert.match(s.service.getUpdaterInfo().message, /30 segundos/);
});
