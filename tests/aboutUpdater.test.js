const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup({ online = true, fakeTime = false, check = async () => ({ state: 'not-available', message: 'Atualizado', currentVersion: '1.0.2' }) } = {}) {
  const status = { setAttribute() {} };
  const button = { setAttribute() {}, addEventListener(type, cb) { this[type] = cb; } };
  const overlays = [];
  const background = { inert: false };
  const document = {
    activeElement: null,
    querySelectorAll: () => [background],
    createElement: () => ({ setAttribute() {}, addEventListener() {}, focus() {}, isConnected: true, remove() { this.isConnected = false; } }),
    body: { appendChild(element) { overlays.push(element); } },
  };
  let connected = true, callback, unsubscribed = false;
  let now = 0;
  const timers = [];
  const container = { contains: () => connected, querySelector: selector => selector === '#about-upd-status' ? status : button };
  const context = {
    escapeHtml: String, triggerAutoUpdateCheck: check, document,
    Date: { now: () => now },
    setTimeout(cb, ms) { if (fakeTime) timers.push({ cb, at: now + ms }); else queueMicrotask(cb); },
    onUpdaterChange(cb) { callback = cb; return () => { unsubscribed = true; }; },
  };
  const source = fs.readFileSync('src/renderer/views/aboutUpdater.js', 'utf8').replace(/^import .*;\r?\n/gm, '').replace('export function', 'function');
  vm.runInNewContext(source, context);
  context.bindAboutUpdater(container, { isOnline: online, initialStatus: { state: 'idle', currentVersion: '1.0.2' } });
  return { status, button, overlays, background, publish: s => callback(s), detach() { connected = false; }, get unsubscribed() { return unsubscribed; },
    advance(ms) { now += ms; for (const timer of timers.splice(0)) { if (timer.at <= now) timer.cb(); else timers.push(timer); } } };
}

test('the About button shows the SVG immediately and renders its returned result without events', async () => {
  let complete;
  const ui = setup({ check: () => new Promise(resolve => { complete = resolve; }) });
  const pending = ui.button.click();
  assert.equal(ui.button.disabled, true);
  assert.match(ui.overlays[0].innerHTML, /artes\/loading.svg/);
  assert.equal(ui.overlays[0].className, 'app-loading-overlay');
  assert.equal(ui.background.inert, true);
  complete({ state: 'not-available', message: 'Atualizado', currentVersion: '1.0.2' });
  await pending;
  assert.equal(ui.button.disabled, false);
  assert.match(ui.status.innerHTML, /está atualizado/);
  assert.equal(ui.overlays[0].isConnected, false);
  assert.equal(ui.background.inert, false);
});

test('the animation remains visible for 1.8 seconds despite fast results and status events', async () => {
  const ui = setup({ fakeTime: true });
  const pending = ui.button.click();
  const loadingMarkup = ui.overlays[0].innerHTML;
  ui.publish({ state: 'not-available', message: 'Atualizado' });
  assert.equal(ui.overlays[0].innerHTML, loadingMarkup);
  await Promise.resolve();
  ui.advance(1799);
  await Promise.resolve();
  assert.equal(ui.button.disabled, true);
  assert.equal(ui.overlays[0].innerHTML, loadingMarkup);
  assert.equal(ui.overlays[0].isConnected, true);
  ui.advance(1);
  await pending;
  assert.equal(ui.button.disabled, false);
  assert.match(ui.status.innerHTML, /está atualizado/);
  assert.equal(ui.overlays[0].isConnected, false);
});

test('a slower request is not followed by an extra animation delay', async () => {
  let complete;
  const ui = setup({ fakeTime: true, check: () => new Promise(resolve => { complete = resolve; }) });
  const pending = ui.button.click();
  ui.advance(4000);
  complete({ state: 'not-available', message: 'Atualizado' });
  await pending;
  assert.equal(ui.button.disabled, false);
});

test('failed calls stop loading and enable trying again', async () => {
  const ui = setup({ check: async () => { throw new Error('Falha de rede'); } });
  await ui.button.click();
  assert.equal(ui.button.disabled, false);
  assert.equal(ui.button.textContent, 'Tentar novamente');
  assert.match(ui.status.innerHTML, /Falha de rede/);
  assert.equal(ui.overlays[0].isConnected, false);
  assert.equal(ui.background.inert, false);
});

test('the About panel differentiates available, unsupported, and offline states', () => {
  const ui = setup();
  ui.publish({ state: 'available', availableVersion: '1.1.0', currentVersion: '1.0.2' });
  assert.match(ui.status.innerHTML, /Nova versão disponível/);
  assert.match(ui.status.innerHTML, /1.1.0/);
  ui.publish({ state: 'unsupported', message: 'Modo de desenvolvimento' });
  assert.match(ui.status.innerHTML, /indisponível/);
  const offline = setup({ online: false });
  assert.equal(offline.button.disabled, true);
  assert.match(offline.status.innerHTML, /Modo Offline/);
});

test('navigation away unsubscribes without touching the new view', () => {
  const ui = setup();
  ui.detach(); ui.publish({ state: 'checking' });
  assert.equal(ui.unsubscribed, true);
});
