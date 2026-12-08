const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

test('failed taskkill falls back to terminating the scanner and a new scan can start', async () => {
  const children = [];
  let killCount = 0, taskkillCount = 0;
  const context = { module: { exports: {} }, process: { platform: 'win32' }, require(name) {
    if (name === 'string_decoder') return require(name);
    if (name === 'child_process') return {
      spawn() {
        const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.pid = 1234; child.exitCode = null;
        child.kill = () => { killCount++; queueMicrotask(() => child.emit('close', null)); };
        children.push(child); return child;
      },
      execFile(_exe, _args, _options, callback) { taskkillCount++; callback(Error('taskkill failed')); },
    };
    throw Error(name);
  } };
  vm.runInNewContext(fs.readFileSync('electron/services/scannerRunner.js', 'utf8'), context);
  const run = context.module.exports.runScannerTool;
  let cancel;
  const first = run('scanner.exe', [], () => {}, callback => { cancel = callback; });
  cancel(); cancel();
  assert.equal((await first).cancelled, true);
  assert.equal(killCount, 1); assert.equal(taskkillCount, 1);
  const second = run('scanner.exe', [], () => {}, () => {});
  children[1].exitCode = 0; children[1].emit('close', 0);
  assert.equal((await second).cancelled, false);
});
