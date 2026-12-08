const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { scanBatch } = require('../electron/services/scannerBatch');

test('dropped files scan sequentially, update only once, retain per-file results and stop on cancellation', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'safehub-batch-'));
  const targets = ['one.zip', 'two.txt', 'three.pdf'].map(name => path.join(root, name));
  for (const file of targets) fs.writeFileSync(file, 'harmless simulated file');
  try {
    const calls = [], items = [];
    let running = 0, cancel;
    const operation = async (options, _line, _spawn, onProgress) => {
      assert.equal(running++, 0);
      calls.push(options);
      onProgress?.({ phase: 'scanning' });
      await Promise.resolve();
      running--;
      return { code: 0, summary: { tone: 'green', title: 'Done' }, report: { scannedFiles: 1, detectionCount: 0, detections: [], trustedDetections: [], warningCount: 0, warnings: [] } };
    };
    const result = await scanBatch({ targets, operation, largeFiles: true, onItem: item => items.push(item) });
    assert.equal(result.results.length, 3);
    assert.equal(result.summary.tone, 'green');
    assert.deepEqual(calls.map(c => c.updateFirst), [true, false, false]);
    assert.ok(calls.every(c => c.largeFiles === true));
    assert.deepEqual(items.map(item => `${item.index}:${item.status}`), ['0:running', '0:running', '0:done', '1:running', '1:running', '1:done', '2:running', '2:running', '2:done']);
    assert.equal(items[1].phase, 'scanning');
    calls.length = 0;
    const stopped = await scanBatch({ targets, updateFirst: false, onSpawn: callback => { cancel = callback; }, operation: async options => { const r = await operation(options); cancel(); return r; } });
    assert.equal(stopped.cancelled, true);
    assert.equal(stopped.results.length, 1);
    assert.equal(stopped.pendingFiles.length, 2);
    assert.equal(stopped.summary.tone, 'amber');
    await assert.rejects(scanBatch({ targets: [root], operation }), /somente arquivos/);
    assert.equal(calls.length, 1);
    await assert.rejects(scanBatch({ targets: Array(101).fill(targets[0]), operation }), /100/);
    const failed = await scanBatch({ targets, operation: async () => { throw Error('Update failed'); } });
    assert.equal(failed.results.length, 1);
    assert.equal(failed.summary.tone, 'amber');
  } finally {
    for (const file of targets) fs.unlinkSync(file);
    fs.rmdirSync(root);
  }
});
