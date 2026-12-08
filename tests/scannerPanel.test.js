const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

async function panel(ready, isAdmin = false, cancelled = false, limited = false) {
  const elements = new Map(), batches = [], nativeAreas = [], reports = [];
  let resumes = 0;
  function element(selector) {
    if (!elements.has(selector)) elements.set(selector, {
      innerHTML: '', textContent: '', disabled: false, checked: false, open: false, events: {},
      classList: { add() {}, remove() {} }, setAttribute() {},
      addEventListener(name, fn) { this.events[name] = fn; }, querySelectorAll: () => [],
    });
    return elements.get(selector);
  }
  const container = { innerHTML: '', querySelector: element, contains: () => true };
  const context = {
    escapeHtml: value => String(value), showToast() {}, hasActiveBackgroundTask: () => false,
    openExecutionModal: () => ({ pushLine() {}, finish(options) { options.resultView?.(); } }),
    openScanResults: options => reports.push(options), readableScanLine: line => line,
    mountNativeDropArea: options => { nativeAreas.push(options); return { refresh() {}, resume() { resumes++; } }; },
    window: { apexAPI: { security: {
      independentState: async () => ({ engineInstalled: true, bundled: true, databaseReady: ready, definitionsRecent: ready }),
      trustedFiles: async () => [], droppedFilePath: file => file.path,
      pickFiles: async () => ['C:\\one.zip', 'C:\\two.txt'],
      scanIndependentBatch: async options => { batches.push(options); return { code: cancelled ? null : limited ? 2 : 0, cancelled, summary: { tone: cancelled || limited ? 'amber' : 'green', title: cancelled ? 'Cancelled' : limited ? 'Size limit' : 'Done', detail: 'Done' } }; },
      onLog: () => () => {},
    } } },
  };
  vm.createContext(context);
  const source = fs.readFileSync('src/renderer/views/independentScanner.js', 'utf8').replace(/^import .*\n/gm, '').replace('export async function', 'async function');
  vm.runInContext(source, context);
  await context.renderIndependentScanner(container, { isOnline: false, isAdmin });
  return { element, batches, nativeAreas, reports, resumes: () => resumes };
}

test('unprepared ClamAV collapses, reports unavailable, and keeps local import accessible offline', async () => {
  const ui = await panel(false);
  assert.equal(ui.element('[data-clamav-panel]').open, false);
  assert.match(ui.element('[data-clamav-availability]').textContent, /Indisponível.*internet.*importar/);
  assert.equal(ui.element('[data-independent-import]').disabled, false);
  assert.equal(ui.element('[data-independent-file]').disabled, true);
  assert.equal(ui.element('[data-clamav-select-files]').disabled, true);
});

test('file selection stays available beside the drop zone, including administrator mode', async () => {
  const ui = await panel(true, true);
  assert.equal(ui.element('[data-clamav-select-files]').disabled, false);
  await ui.element('[data-clamav-select-files]').events.click();
  assert.equal(ui.batches.length, 1);
  assert.equal(ui.batches[0].targets.length, 2);
  assert.equal(ui.reports.length, 1);
});

test('ready ClamAV expands and a local drop creates one batch with all files, no offline update', async () => {
  const ui = await panel(true);
  assert.equal(ui.element('[data-clamav-panel]').open, true);
  assert.equal(ui.element('[data-clamav-availability]').textContent, 'Disponível');
  let prevented = false;
  await ui.element('[data-clamav-panel]').events.drop({
    preventDefault() { prevented = true; }, stopPropagation() {},
    dataTransfer: { types: ['Files'], files: [{ path: 'C:\\one.zip' }, { path: 'C:\\two.txt' }] },
  });
  assert.equal(prevented, true);
  assert.equal(ui.batches.length, 1);
  assert.equal(ui.batches[0].targets.join('|'), 'C:\\one.zip|C:\\two.txt');
  assert.equal(ui.batches[0].updateFirst, false);
  assert.equal(ui.reports.length, 1);
});

test('dragover accepts file items and requests the copy cursor when ready', async () => {
  const ui = await panel(true);
  const transfer = { types: [], items: [{ kind: 'file' }], dropEffect: 'none' };
  let prevented = false;
  ui.element('[data-clamav-panel]').events.dragover({ dataTransfer: transfer, preventDefault() { prevented = true; }, stopPropagation() {} });
  assert.equal(prevented, true);
  assert.equal(transfer.dropEffect, 'copy');
});

test('elevated mode mounts a native receiving area and routes files into the scan queue', async () => {
  const ui = await panel(true, true);
  assert.equal(ui.nativeAreas.length, 1);
  assert.equal(ui.nativeAreas[0].enabled(), true);
  assert.equal(ui.nativeAreas[0].element, ui.element('[data-clamav-drop]'));
  await ui.nativeAreas[0].onFiles(['C:\\one.zip', 'C:\\two.txt']);
  assert.equal(ui.batches.length, 1);
  assert.equal(ui.batches[0].targets.length, 2);
});

test('cancelled scan releases controls and resumes the receiver before another drop or selection', async () => {
  const ui = await panel(true, true, true);
  await ui.nativeAreas[0].onFiles(['C:\\one.zip']);
  assert.equal(ui.resumes(), 1);
  assert.equal(ui.nativeAreas[0].enabled(), true);
  assert.equal(ui.element('[data-clamav-select-files]').disabled, false);
  await ui.nativeAreas[0].onFiles(['C:\\two.txt']);
  await ui.element('[data-clamav-select-files]').events.click();
  assert.equal(ui.batches.length, 3);
  assert.equal(ui.resumes(), 3);
  assert.equal(ui.reports.length, 3);
});

test('after a size warning, closing results resumes the same receiver and the next scan needs no manual limits', async () => {
  const ui = await panel(true, true, false, true);
  await ui.nativeAreas[0].onFiles(['C:\\one.zip']);
  ui.reports[0].onClose();
  assert.equal(ui.element('[data-clamav-select-files]').disabled, false);
  await ui.nativeAreas[0].onFiles(['C:\\two.zip']);
  assert.equal(ui.batches.length, 2);
  assert.equal(ui.batches[0].largeFiles, undefined);
  assert.equal(ui.batches[1].largeFiles, undefined);
  assert.equal(ui.nativeAreas.length, 1);
});
