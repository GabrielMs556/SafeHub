const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createIpcPolicy } = require('../electron/services/ipcPolicy');

test('all handlers check sender before reaching the service', async () => {
  let called = false;
  const policy = createIpcPolicy({ assertSender() { throw Error('Origem inválida'); } });
  await assert.rejects(policy.wrap('system:overview', () => { called = true; })({}), /Origem/);
  assert.equal(called, false);
});

test('tasks reserve the slot before spawning and release it after failures', async () => {
  let release;
  const policy = createIpcPolicy({ assertSender() {} });
  const first = policy.wrap('apps:uninstall', () => new Promise(resolve => { release = resolve; }))({});
  assert.equal(policy.isBusy(), true);
  await assert.rejects(policy.wrap('cleaner:run', () => {})({}), /andamento/);
  assert.equal(await policy.wrap('system:overview', () => 123)({}), 123);
  release(); await first;
  await assert.rejects(policy.wrap('drivers:install-offline', () => { throw Error('failed'); })({}), /failed/);
  assert.equal(policy.isBusy(), false);
  await policy.wrap('installer:install-winget', () => {})({});
});
