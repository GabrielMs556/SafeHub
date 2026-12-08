const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
function setup(extra = {}) {
  const context = { escapeHtml: value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])), ...extra };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('src/renderer/views/scanResults.js', 'utf8').replace(/^import .*\n/, '').replace(/export function /g, 'function '), context);
  return context;
}

test('scan log translates clean results, threats, limits, and counts without declaring files safe', () => {
  const { readableScanLine: line } = setup();
  assert.equal(line('C:\\file.zip: OK'), 'Nenhuma ameaça detectada: C:\\file.zip');
  assert.match(line('C:\\file.exe: Test.Signature FOUND'), /Possível ameaça encontrada/);
  assert.match(line('C:\\file.zip: Heuristics.Encrypted.Zip FOUND'), /Análise limitada/);
  assert.equal(line('Infected files: 0'), 'Resultado: nenhuma ameaça detectada nesta análise.');
  assert.match(line('Scanned files: 4'), /contabilizados.*4/);
  assert.match(line('Scanning C:\\file.zip'), /^Analisando:/);
  assert.doesNotMatch(line('C:\\file.zip: Virus(es) detected ERROR'), /Virus\(es\)/);
});

test('a size-limited archive explains the exact reason instead of suggesting a confirmed virus', () => {
  const rows = setup().scanResultRows({ results: [{ file: 'large.zip', report: {
    detectionCount: 0, warningCount: 1,
    limitations: [{ code: 'Heuristics.Limits.ExceededMaxFileSize', reason: 'O arquivo ultrapassou o limite de tamanho.' }],
  } }] });
  assert.equal(rows[0].label, 'Limite de tamanho atingido');
  assert.match(rows[0].detail, /não confirma vírus/);
  assert.equal(rows[0].tone, 'amber');
});

test('per-file results distinguish clean, detection, warning, cancellation and files never analyzed', () => {
  const { scanResultRows } = setup();
  const rows = scanResultRows({ results: [
    { file: 'clean.zip', summary: { tone: 'green' } },
    { file: 'detected.exe', report: { detectionCount: 1 } },
    { file: 'limited.zip', report: { warningCount: 1 } },
    { file: 'approved.exe', report: { trustedDetections: [{}] } },
    { file: 'cancelled.txt', cancelled: true },
  ], pendingFiles: ['pending.zip'] });
  assert.equal(rows.map(row => row.tone).join(','), 'green,red,amber,amber,amber,gray');
  assert.equal(rows[5].label, 'Não analisado');
  assert.match(rows[0].detail, /não garante/);
});

test('directory report keeps detections outside the capped detailed file list and treats stale scans cautiously', () => {
  const { scanResultRows } = setup();
  const rows = scanResultRows({ code: 1, report: {
    fileResults: [{ file: 'first.zip', status: 'ok' }], warningCount: 1,
    detections: [{ file: 'last.exe', signature: 'Test.Detection' }],
  } });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].tone, 'amber');
  assert.equal(rows[1].tone, 'red');
});

test('results dialog escapes filenames and original technical logs', () => {
  const listeners = {};
  const button = { addEventListener(name, fn) { listeners[name] = fn; }, focus() {} };
  const root = { innerHTML: '', querySelector: () => button, addEventListener() {}, remove() { this.removed = true; } };
  const { openScanResults } = setup({ document: {
    getElementById: () => null, activeElement: null, createElement: () => root,
    body: { appendChild() {} },
  } });
  let closed = false;
  openScanResults({ result: { target: '<img src=x>.zip', summary: { tone: 'green', title: 'Done' } }, log: ['<script>technical text</script>'], onClose: () => { closed = true; } });
  assert.doesNotMatch(root.innerHTML, /<img|<script>/);
  assert.match(root.innerHTML, /&lt;img/);
  assert.match(root.innerHTML, /Nenhuma ameaça detectada/);
  listeners.click();
  assert.equal(root.removed, true);
  assert.equal(closed, true);
});
