const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const scanner = require('../electron/services/independentScanner');

test('offline import copies only base files and never claims a fresh update', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'safehub-import-'));
  const source = path.join(root, 'usb', 'database');
  const base = path.join(root, 'data');
  const destination = path.join(base, 'security-scanner', 'database');
  try {
    fs.mkdirSync(source, { recursive: true });
    for (const name of ['main.cvd', 'daily.cld', 'bytecode.cvd', 'unrelated.exe']) fs.writeFileSync(path.join(source, name), 'harmless simulated base');
    const state = await scanner.importDefinitions(base, path.dirname(source));
    assert.equal(state.databaseReady, true);
    assert.equal(state.definitionsRecent, false);
    assert.equal(state.updatedAt, null);
    assert.equal(fs.existsSync(path.join(destination, 'unrelated.exe')), false);
    fs.unlinkSync(path.join(source, 'daily.cld'));
    await assert.rejects(scanner.importDefinitions(base, source), /main, daily e bytecode/);
    assert.equal(fs.existsSync(path.join(destination, 'daily.cld')), true);
  } finally {
    for (const folder of [source, destination]) {
      if (fs.existsSync(folder)) { for (const file of fs.readdirSync(folder)) fs.unlinkSync(path.join(folder, file)); fs.rmdirSync(folder); }
    }
    const scannerDir = path.dirname(destination);
    const stamp = path.join(scannerDir, 'definitions-update.json');
    if (fs.existsSync(stamp)) fs.unlinkSync(stamp);
    for (const folder of [scannerDir, base, path.dirname(source), root]) if (fs.existsSync(folder)) fs.rmdirSync(folder);
  }
});
