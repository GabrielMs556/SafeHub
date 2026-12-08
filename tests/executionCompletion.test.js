const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('completion explains result and sends one notification; clicking restores only its report', () => {
  const elements = new Map(), sent = [];
  let onOpen;
  function element(id) {
    if (!elements.has(id)) elements.set(id, {
      innerHTML: '', textContent: '', style: {},
      classList: { hidden: false, add(value) { if (value === 'hidden') this.hidden = true; }, remove(value) { if (value === 'hidden') this.hidden = false; } },
      events: {}, addEventListener(name, callback) { this.events[name] = callback; }, appendChild() {}, querySelector() { return null; },
    });
    return elements.get(id);
  }
  const context = {
    document: { getElementById: element, createElement: () => element(Math.random()), body: { appendChild() {} } },
    window: { apexAPI: { tasks: { notifyComplete: payload => { sent.push(payload); return Promise.resolve(); }, onNotificationOpen: callback => { onOpen = callback; } } } },
    escapeHtml: value => String(value), showToast() {}, setInterval: () => 1, clearInterval() {},
  };
  const source = fs.readFileSync('src/renderer/views/executionModal.js', 'utf8').replace(/^import .*\n/, '').replace(/export function /g, 'function ');
  vm.createContext(context);
  vm.runInContext(source, context);
  const modal = context.openExecutionModal({ title: 'File scan', description: 'Test' });
  modal.finish({ code: 0, resultSummary: { tone: 'amber', title: 'Analysis limited', detail: 'Some files could not be checked.' } });
  modal.finish({ code: 0 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].result, 'Analysis limited');
  assert.match(element('modal-summary-box').innerHTML, /Some files could not be checked/);
  assert.match(element('modal-summary-box').innerHTML, /Próximo passo/);
  const backdrop = element('exec-modal-backdrop');
  backdrop.classList.add('hidden');
  onOpen({ sessionId: 'old-session' });
  assert.equal(backdrop.classList.hidden, true);
  onOpen({ sessionId: sent[0].sessionId });
  assert.equal(backdrop.classList.hidden, false);
  let opened = 0;
  const foreground = context.openExecutionModal({ title: 'Foreground scan', description: 'Test' });
  foreground.finish({ resultView: () => { opened++; } });
  assert.equal(opened, 1);
  const background = context.openExecutionModal({ title: 'Background scan', description: 'Test' });
  element('modal-btn-bg').events.click();
  background.finish({ resultView: () => { opened++; } });
  assert.equal(opened, 1);
  onOpen({ sessionId: sent.at(-1).sessionId });
  assert.equal(opened, 2);
  let reportControls;
  const cancelled = context.openExecutionModal({ title: 'Cancelled scan', description: 'Test' });
  cancelled.finish({ cancelled: true, resultView: controls => { reportControls = controls; } });
  assert.equal(backdrop.classList.hidden, true);
  reportControls.close();
  assert.equal(element('execution-modal-root').innerHTML, '');
  assert.equal(context.hasActiveBackgroundTask(), false);
  const queue = context.openExecutionModal({ title: 'Multiple files', description: 'Test', itemProgress: true,
    steps: [{ title: 'one.zip', file: 'C:\\one.zip' }, { title: 'two.exe', file: 'C:\\two.exe' }, { title: 'three.txt', file: 'C:\\three.txt' }],
  });
  const rows = element('modal-steps-wrap');
  queue.updateItem({ index: 0, file: 'C:\\one.zip', status: 'running', phase: 'scanning' });
  assert.equal((rows.innerHTML.match(/role="progressbar"/g) || []).length, 1);
  assert.doesNotMatch(rows.innerHTML, /✓ Verificado/);
  queue.updateItem({ index: 0, file: 'C:\\one.zip', status: 'done' });
  assert.doesNotMatch(rows.innerHTML, /role="progressbar"/);
  assert.match(rows.innerHTML, /✓ Verificado/);
  queue.updateItem({ index: 1, file: 'C:\\two.exe', status: 'running', phase: 'scanning-large' });
  assert.equal((rows.innerHTML.match(/role="progressbar"/g) || []).length, 1);
  assert.match(rows.innerHTML, /limites ampliados/);
  queue.finish({ cancelled: true });
  assert.doesNotMatch(rows.innerHTML, /role="progressbar"/);
  assert.match(rows.innerHTML, /Análise cancelada/);
  assert.match(rows.innerHTML, /Não analisado/);
  assert.equal((rows.innerHTML.match(/✓ Verificado/g) || []).length, 1);
});
