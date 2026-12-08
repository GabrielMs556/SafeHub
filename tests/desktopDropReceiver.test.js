const { test } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { EventEmitter, once } = require('node:events');
const { createDesktopDropReceiver } = require('../electron/services/desktopDropReceiver');

test('desktop receiver authenticates its loopback channel, requires standard user and forwards only enabled file drops', async () => {
  let connection, wrong, launchArgs;
  const events = new EventEmitter(), messages = [];
  const bridge = createDesktopDropReceiver({ platform: 'win32', onEvent: value => { messages.push(value); events.emit(value.type, value); }, spawnProcess: (_exe, args, options) => {
    launchArgs = args;
    assert.equal(options.windowsHide, true);
    const port = Number(args[args.indexOf('-Port') + 1]);
    const token = args[args.indexOf('-Token') + 1];
    assert.match(token, /^[a-f0-9]{64}$/);
    wrong = net.connect(port, '127.0.0.1', () => wrong.write('{"token":"wrong"}\n'));
    wrong.on('error', () => {});
    wrong.on('close', () => {
      connection = net.connect(port, '127.0.0.1', () => {
        connection.write(JSON.stringify({ token }) + '\n');
        connection.write('{"type":"ready","elevated":false}\n');
      });
      connection.on('error', () => {});
    });
    const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.kill = () => {};
    return child;
  } });
  const handle = Buffer.alloc(8); handle.writeBigUInt64LE(1234n);
  const window = { getNativeWindowHandle: () => handle };
  try {
    const ready = once(events, 'ready');
    await bridge.update(window, { enabled: true, x: 1, y: 2, width: 100, height: 60 });
    await ready;
    assert.ok(launchArgs.includes('-LaunchDesktopUser'));
    assert.equal(messages.at(-1).elevated, false);
    const received = once(events, 'files');
    connection.write(JSON.stringify({ type: 'files', files: ['C:\\ação.zip'] }) + '\n');
    assert.equal((await received)[0].files[0], 'C:\\ação.zip');
    const wheel = once(events, 'wheel');
    connection.write('{"type":"wheel","deltaX":0,"deltaY":120}\n');
    assert.equal((await wheel)[0].deltaY, 120);
    await bridge.update(window, { enabled: false });
    const previous = messages.length;
    connection.write('{"type":"files","files":["C:\\\\ignored.txt"]}\n');
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(messages.length, previous);
  } finally { bridge.stop(); connection?.destroy(); wrong?.destroy(); }
});

test('an elevated receiver is rejected instead of silently restoring the Windows drag restriction', async () => {
  let connection;
  const events = new EventEmitter();
  const bridge = createDesktopDropReceiver({ platform: 'win32', onEvent: event => events.emit(event.type, event), spawnProcess: (_exe, args) => {
    const port = Number(args[args.indexOf('-Port') + 1]);
    const token = args[args.indexOf('-Token') + 1];
    connection = net.connect(port, '127.0.0.1', () => {
      connection.write(JSON.stringify({ token }) + '\n');
      connection.write('{"type":"ready","elevated":true}\n');
    });
    connection.on('error', () => {});
    const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.kill = () => {};
    return child;
  } });
  const handle = Buffer.alloc(8); handle.writeBigUInt64LE(1234n);
  try {
    const failed = once(events, 'error');
    await bridge.update({ getNativeWindowHandle: () => handle }, { enabled: true, x: 1, y: 2, width: 100, height: 60 });
    assert.match((await failed)[0].message, /usuário padrão/);
  } finally { bridge.stop(); connection?.destroy(); }
});
