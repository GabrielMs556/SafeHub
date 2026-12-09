const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAdminRelaunch } = require('../electron/services/relaunchService');

function setup(launch) {
  const events = []; let exit;
  const app = {
    isPackaged: true, getAppPath: () => 'C:\\SafeHub',
    releaseSingleInstanceLock: () => events.push('release'),
    requestSingleInstanceLock: () => { events.push('restore'); return true; },
    exit: () => events.push('exit'),
  };
  const restart = createAdminRelaunch({ app, launch: async (...args) => { events.push('launch'); return launch(...args); },
    prepareExit: () => events.push('cleanup'), schedule: fn => { exit = fn; events.push('scheduled'); },
  });
  return { restart, events, exit: () => exit?.() };
}

test('replacement starts after releasing the lock; old process exits only after successful launch', async () => {
  const s = setup(async () => true);
  await s.restart();
  assert.deepEqual(s.events, ['release', 'launch', 'scheduled']);
  s.exit();
  assert.deepEqual(s.events, ['release', 'launch', 'scheduled', 'cleanup', 'exit']);
});

test('cancelled or failed UAC restores the lock and keeps the old app running; retry works', async () => {
  let attempts = 0;
  const s = setup(async () => { if (++attempts === 1) throw Error('UAC cancelled'); return true; });
  await assert.rejects(s.restart(), /UAC cancelled/);
  s.exit();
  assert.deepEqual(s.events, ['release', 'launch', 'restore']);
  await s.restart(); s.exit();
  assert.equal(s.events.at(-1), 'exit');
});

test('duplicate restart requests do not launch twice while UAC is pending', async () => {
  let approve;
  const s = setup(() => new Promise(resolve => { approve = resolve; }));
  const pending = s.restart();
  await assert.rejects(s.restart(), /reiniciando/);
  assert.equal(s.events.filter(e => e === 'launch').length, 1);
  approve(true); await pending;
});

test('an unconfirmed launch never closes the current app', async () => {
  const s = setup(async () => false);
  await assert.rejects(s.restart(), /confirmar/);
  s.exit(); assert.ok(!s.events.includes('exit'));
});

test('elevation uses the portable launcher or installed executable and waits for UAC without a timeout', async () => {
  const fs = require('node:fs'); const vm = require('node:vm');
  for (const packaged of [true, false]) {
    const calls = []; const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync('electron/services/systemInfo.js', 'utf8'), {
      module, process: { env: { PORTABLE_EXECUTABLE_FILE: "D:\\User's apps\\SafeHub-Portable.exe" } },
      require: name => name === './powershell' ? { runPs: async (script, options) => { calls.push({ script, options }); return { code: 0 }; } } : require(name),
    });
    await module.exports.relaunchElevated('C:\\SafeHub Dev', packaged, 'C:\\Electron\\electron.exe');
    assert.match(calls[0].script, packaged ? /D:\\User''s apps\\SafeHub-Portable.exe/ : /C:\\Electron\\electron.exe/);
    assert.match(calls[0].script, /-ErrorAction Stop/);
    assert.match(calls[0].script, /catch/);
    assert.equal(calls[0].options.timeoutMs, 0);
  }
});
