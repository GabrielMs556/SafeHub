const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createTaskNotifier } = require('../electron/services/taskNotifications');

test('native completion notification contains result and reopens matching report on click', () => {
  let notice, opened;
  const calls = [];
  class Notification extends EventEmitter {
    static isSupported() { return true; }
    constructor(options) { super(); this.options = options; notice = this; }
    show() { calls.push('notification'); }
  }
  const notify = createTaskNotifier({ Notification, getWindow: () => ({
    isDestroyed: () => false, isMinimized: () => true,
    restore: () => calls.push('restore'), show: () => calls.push('show'), focus: () => calls.push('focus'),
  }), onOpen: id => { opened = id; } });
  assert.equal(notify({ task: 'Scan', result: 'Analysis limited', sessionId: 'scan-123' }).shown, true);
  assert.match(notice.options.body, /Analysis limited/);
  assert.deepEqual(calls, ['notification']);
  notice.emit('click');
  assert.equal(opened, 'scan-123');
  assert.deepEqual(calls, ['notification', 'restore', 'show', 'focus']);
});

test('unsupported notifications and native failures never break completed tasks', () => {
  const args = { getWindow: () => null, onOpen() {} };
  const unavailable = createTaskNotifier({ ...args, Notification: { isSupported: () => false } });
  assert.equal(unavailable({ task: 'Task', result: 'Done' }).shown, false);
  class Broken { static isSupported() { return true; } constructor() { throw Error('native error'); } }
  assert.equal(createTaskNotifier({ ...args, Notification: Broken })({ task: 'Task', result: 'Done' }).shown, false);
  assert.equal(unavailable(null).shown, false);
});
