const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createNativeDropSurface, normalizeBounds } = require('../electron/services/nativeDropSurface');

test('native drop bridge uses only its own child process, gates files by visibility and disposes', () => {
  const events = [], writes = [], calls = [];
  const child = new EventEmitter();
  child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.stdin = new EventEmitter();
  child.stdin.writable = true;
  child.stdin.write = value => writes.push(JSON.parse(value));
  child.stdin.end = () => calls.push('end'); child.kill = () => calls.push('kill');
  const bridge = createNativeDropSurface({ platform: 'win32', onEvent: event => events.push(event), spawnProcess: (exe, args, options) => {
    assert.match(exe, /WindowsPowerShell/); assert.ok(args.includes('-STA')); assert.equal(options.windowsHide, true);
    assert.equal(args.at(-1), '1234'); return child;
  } });
  const handle = Buffer.alloc(8); handle.writeBigUInt64LE(1234n);
  const window = { getNativeWindowHandle: () => handle };
  try {
    bridge.update(window, { enabled: true, x: 20, y: 30, width: 400, height: 70 });
    child.stdout.emit('data', Buffer.from('{"type":"ready"}\n'));
    assert.equal(writes[0].enabled, true);
    const message = Buffer.from(JSON.stringify({ type: 'files', files: ['C:\\ação.zip'] }) + '\n');
    const split = message.indexOf(Buffer.from('ç')) + 1;
    child.stdout.emit('data', message.subarray(0, split));
    child.stdout.emit('data', message.subarray(split));
    assert.equal(events.at(-1).files[0], 'C:\\ação.zip');
    bridge.update(window, { enabled: false });
    const count = events.length;
    child.stdout.emit('data', message);
    assert.equal(events.length, count);
    bridge.update(window, { dispose: true });
    assert.deepEqual(calls, ['end', 'kill']);
  } finally { bridge.stop(); }
});

test('native drop area rejects invalid geometry and untrusted color strings', () => {
  assert.throws(() => normalizeBounds({ enabled: true, x: -1, y: 0, width: 40, height: 40 }), /limites/);
  assert.throws(() => normalizeBounds({ enabled: true, x: 1, y: NaN, width: 40, height: 40 }), /inválida/);
  assert.equal(normalizeBounds({ enabled: true, x: 1, y: 2, width: 40, height: 40, background: 'bad' }).background, '#161e2e');
});
