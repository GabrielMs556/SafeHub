const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { cleanContents } = require('../electron/services/cleaningFs');

test('recent files are preserved and old files are removed only inside the specified target', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'safehub-clean-test-'));
  const old = path.join(root, 'old.tmp'), recent = path.join(root, 'recent.tmp');
  const now = Date.now() + 25 * 3600000;
  fs.writeFileSync(old, 'old'); fs.writeFileSync(recent, 'recent');
  fs.utimesSync(recent, now / 1000, now / 1000);
  try {
    const result = { freedBytes: 0, deletedFiles: 0, skippedFiles: 0 };
    cleanContents(root, result, { minAgeHours: 24, now });
    assert.equal(fs.existsSync(old), false);
    assert.equal(fs.existsSync(recent), true);
    assert.equal(fs.existsSync(root), true);
    assert.equal(result.deletedFiles, 1);
    assert.equal(result.skippedFiles, 1);
  } finally {
    // Remove only the exact test files created above; never recurse into a computed root.
    for (const file of [old, recent]) if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(root);
  }
});

test('filesystem and profile roots are rejected before walking or deleting', () => {
  const result = { freedBytes: 0, deletedFiles: 0, skippedFiles: 0 };
  assert.throws(() => cleanContents(path.parse(process.cwd()).root, result), /recusada/);
  assert.throws(() => cleanContents(os.homedir(), result), /recusada/);
});

test('a directory junction is not followed or removed', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'safehub-junction-test-'));
  const source = path.join(root, 'source'), outside = path.join(root, 'outside'), link = path.join(source, 'link');
  fs.mkdirSync(source); fs.mkdirSync(outside);
  const file = path.join(outside, 'keep.txt'); fs.writeFileSync(file, 'keep');
  try {
    fs.symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
    cleanContents(source, { freedBytes: 0, deletedFiles: 0, skippedFiles: 0 });
    assert.equal(fs.readFileSync(file, 'utf8'), 'keep');
  } finally {
    if (fs.existsSync(link)) fs.unlinkSync(link);
    fs.unlinkSync(file); fs.rmdirSync(source); fs.rmdirSync(outside); fs.rmdirSync(root);
  }
});
