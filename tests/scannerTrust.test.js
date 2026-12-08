const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const trust = require('../electron/services/scannerTrust');

test('approval is tied to path and contents, can be revoked, and rejects changed files', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'safehub-trust-'));
  const file = path.join(base, 'sample.txt');
  try {
    fs.writeFileSync(file, 'harmless test content');
    const hash = await trust.fingerprint(file);
    await trust.approve(base, file, hash);
    const report = () => ({ detectionCount: 1, detections: [{ file, signature: 'Simulated.Test' }] });
    let result = report();
    await trust.classify(base, result);
    assert.equal(result.detectionCount, 0);
    assert.equal(result.trustedDetections.length, 1);
    fs.writeFileSync(file, 'different harmless content');
    result = report();
    await trust.classify(base, result);
    assert.equal(result.detectionCount, 1);
    await assert.rejects(trust.approve(base, file, hash), /mudou/);
    trust.revoke(base, hash);
    assert.equal(trust.list(base).length, 0);
  } finally {
    fs.unlinkSync(file);
    const store = path.join(base, 'security-scanner', 'trusted-files.json');
    if (fs.existsSync(store)) fs.unlinkSync(store);
    const folder = path.dirname(store);
    if (fs.existsSync(folder)) fs.rmdirSync(folder);
    fs.rmdirSync(base);
  }
});
