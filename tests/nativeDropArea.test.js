const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('partially visible native drop zone stays enabled within viewport and scrolling container', () => {
  const parent = { parentElement: null, getBoundingClientRect: () => ({ left: 10, top: 100, right: 900, bottom: 650 }) };
  const element = { parentElement: parent, closest: () => null, contains: () => false,
    getBoundingClientRect: () => ({ left: 20, top: 600, right: 850, bottom: 710 }),
  };
  let covering = element;
  const context = {
    document: { elementFromPoint: () => covering },
    getComputedStyle: () => ({ overflowX: 'hidden', overflowY: 'auto' }),
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('src/renderer/views/nativeDropArea.js', 'utf8').replace(/export function /g, 'function '), context);
  const clipped = context.visibleDropBounds(element, 1000, 680);
  assert.equal(clipped.top, 600);
  assert.equal(clipped.height, 50);
  assert.equal(clipped.width, 830);
  covering = {};
  assert.equal(context.visibleDropBounds(element, 1000, 680), null);
  covering = element;
  element.getBoundingClientRect = () => ({ left: 20, top: 700, right: 850, bottom: 810 });
  assert.equal(context.visibleDropBounds(element, 1000, 680), null);
});

test('rounded corners do not incorrectly disable a fully visible drop zone', () => {
  const rect = { left: 100, top: 200, right: 900, bottom: 300 };
  const behind = {};
  const element = { parentElement: null, closest: () => null, contains: () => false, getBoundingClientRect: () => rect };
  const hit = (x, y) => {
    const corner = (x < rect.left + 10 || x > rect.right - 10) && (y < rect.top + 10 || y > rect.bottom - 10);
    return corner ? behind : element;
  };
  assert.equal(hit(rect.left + 2, rect.top + 2), behind);
  const context = { document: { elementFromPoint: hit } };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('src/renderer/views/nativeDropArea.js', 'utf8').replace(/export function /g, 'function '), context);
  assert.equal(context.visibleDropBounds(element, 1000, 800).width, 800);
});

test('receiver reset clears cached bounds and reactivates the same field after cancellation', async () => {
  const calls = [], frames = new Map();
  const statuses = [];
  let nativeEvent;
  const retries = [];
  let backendBlocked = false;
  let frameId = 0, enabled = true;
  const card = {};
  const scrolls = [];
  const scroller = { scrollBy: value => scrolls.push(value) };
  const element = { isConnected: true, parentElement: null, contains: () => false,
    closest: selector => selector === '.card' ? card : selector === '.view-container' ? scroller : null,
    getBoundingClientRect: () => ({ left: 100, top: 200, right: 900, bottom: 300 }),
  };
  const context = {
    document: { body: {}, documentElement: {}, elementFromPoint: () => element, addEventListener() {}, removeEventListener() {} },
    window: { innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1, addEventListener() {}, removeEventListener() {}, apexAPI: { security: {
      onNativeDrop: callback => { nativeEvent = callback; return () => {}; }, updateNativeDropArea: async value => { calls.push(value); return { supported: true, blocked: backendBlocked }; },
    } } },
    getComputedStyle: () => ({ backgroundColor: 'rgb(22, 30, 46)', color: 'rgb(255, 255, 255)' }),
    requestAnimationFrame: callback => { frames.set(++frameId, callback); return frameId; }, cancelAnimationFrame: id => frames.delete(id),
    ResizeObserver: class { observe() {} disconnect() {} }, MutationObserver: class { observe() {} disconnect() {} },
    setTimeout: callback => { retries.push(callback); return retries.length; }, clearTimeout() {},
  };
  const flush = async () => { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback()); await Promise.resolve(); };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('src/renderer/views/nativeDropArea.js', 'utf8').replace(/export function /g, 'function '), context);
  const receiver = context.mountNativeDropArea({ element, enabled: () => enabled, onFiles() {}, onStatus: event => statuses.push(event.type) });
  await flush();
  assert.equal(calls.at(-1).enabled, true);
  nativeEvent({ type: 'wheel', deltaX: 0, deltaY: 120 });
  assert.equal(scrolls.length, 1);
  assert.equal(scrolls[0].top, 120);
  assert.equal(scrolls[0].behavior, 'instant');
  enabled = false; receiver.refresh(); await flush();
  nativeEvent({ type: 'wheel', deltaX: 0, deltaY: 120 });
  assert.equal(scrolls.length, 1);
  assert.equal(calls.at(-1).enabled, false);
  await receiver.reset(); await flush();
  assert.ok(calls.some(call => call.dispose));
  enabled = true; receiver.refresh(); await flush();
  assert.equal(calls.at(-1).enabled, true);
  assert.equal(calls.at(-1).x, 100);
  const previous = calls.length;
  receiver.resume(); await flush();
  assert.equal(calls.length, previous + 1);
  assert.equal(calls.at(-1).enabled, true);
  assert.equal(calls.at(-1).dispose, undefined);
  backendBlocked = true;
  receiver.resume(); await flush();
  assert.equal(retries.length, 1);
  backendBlocked = false;
  retries.shift()(); await flush();
  assert.equal(calls.at(-1).enabled, true);
  const previousDisposals = calls.filter(call => call.dispose).length;
  nativeEvent({ type: 'error', message: 'receiver disconnected' });
  assert.equal(statuses.at(-1), 'reconnecting');
  await retries.shift()(); await flush();
  assert.equal(calls.filter(call => call.dispose).length, previousDisposals + 1);
  assert.equal(calls.at(-1).enabled, true);
  receiver.dispose();
});
