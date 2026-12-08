const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const vm = require('node:vm');

test('JSON output cannot hide a failed PowerShell exit', async () => {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync('electron/services/powershell.js', 'utf8'), {
    module, Buffer, TextDecoder, setTimeout, clearTimeout, process,
    require: name => name === 'child_process' ? { spawn() {
      const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
      queueMicrotask(() => { child.stdout.emit('data', Buffer.from('{"ok":true}')); child.emit('close', 1); });
      return child;
    } } : require(name),
  });
  await assert.rejects(module.exports.runPsJson('test'), /código 1/);
});
