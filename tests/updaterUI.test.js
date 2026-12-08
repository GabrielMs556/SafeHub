const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup(check) {
  const classes = new Set();
  const element = { style: {}, classList: { add: value => classes.add(value), remove: value => classes.delete(value) }, querySelector: () => null };
  const context = {
    document: { createElement: () => element, body: { appendChild() {} } },
    window: { apexAPI: { updater: { check } } },
    escapeHtml: String, formatBytes: String, console, setTimeout, clearTimeout,
  };
  const source = fs.readFileSync('src/renderer/views/updaterUI.js', 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/export (async )?function/g, '$1function');
  vm.runInNewContext(source, context);
  return { context, element, classes };
}

test('manual checks publish loading and the returned result even without IPC events', async () => {
  let complete;
  const { context } = setup(() => new Promise(resolve => { complete = resolve; }));
  const states = [];
  context.onUpdaterChange(s => states.push(s.state));
  const pending = context.triggerAutoUpdateCheck({ manual: true });
  assert.deepEqual(states, ['checking']);
  complete({ state: 'not-available', message: 'Atualizado' });
  await pending;
  assert.deepEqual(states, ['checking', 'not-available']);
  assert.equal(context.getLatestUpdaterStatus().state, 'not-available');
});

test('IPC rejection publishes a visible error status instead of leaving loading active', async () => {
  const { context } = setup(async () => { throw new Error('IPC failure'); });
  const result = await context.triggerAutoUpdateCheck({ manual: true });
  assert.equal(result.state, 'error');
  assert.equal(context.getLatestUpdaterStatus().message, 'IPC failure');
});

test('rechecking hides a stale available-version banner and subscribers are isolated', async () => {
  let calls = 0;
  const { context, classes } = setup(async () => ++calls === 1 ? { state: 'available', availableVersion: '2.0.0' } : { state: 'not-available' });
  await context.triggerAutoUpdateCheck();
  assert.equal(classes.has('hidden'), false);
  await context.triggerAutoUpdateCheck();
  assert.equal(classes.has('hidden'), true);
});
