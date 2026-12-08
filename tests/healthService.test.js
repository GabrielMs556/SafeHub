const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup(powerResult) {
  let idle = 900, user = 100, free = 800, calls = 0, now = 100000;
  const module = { exports: {} };
  class Clock extends Date { static now() { return now; } }
  vm.runInNewContext(fs.readFileSync(require.resolve('../electron/services/healthService'), 'utf8'), {
    module, Date: Clock, require: name => {
      if (name === 'os') return {
        cpus: () => [{ model: 'Test CPU', speed: 2000, times: { idle, user, nice: 0, sys: 0, irq: 0 } }],
        totalmem: () => 1000, freemem: () => free,
      };
      if (name === 'fs') return { existsSync: () => false };
      if (name === 'child_process') return {};
      if (name === './launchTool') return {};
      if (name === './powershell') return { runPsJson: async script => { calls++; if (script.includes('powercfg /setactive')) return powerResult; return { cimAvailable: true, cpu: { loadPercent: 99 }, ram: { totalBytes: 9999, freeBytes: 1 }, disks: [] }; } };
      throw new Error(name);
    },
  });
  return { service: module.exports, sample(i, u, f) { idle = i; user = u; free = f; now += 2000; }, calls: () => calls, advance() { now += 31000; } };
}

test('CPU uses interval deltas and RAM stays current while hardware queries are cached', async () => {
  const s = setup();
  s.sample(950, 150, 700);
  const first = await s.service.getHealthSnapshot();
  assert.equal(first.cpu.loadPercent, 50);
  assert.equal(first.ram.usagePercent, 30);
  s.sample(1040, 160, 500);
  const next = await s.service.getHealthSnapshot();
  assert.equal(next.cpu.loadPercent, 10);
  assert.equal(next.ram.usagePercent, 50);
  assert.equal(s.calls(), 1);
  s.advance();
  await s.service.getHealthSnapshot();
  assert.equal(s.calls(), 2);
});

test('unchanged CPU counters are unavailable rather than a fabricated zero or lifetime average', async () => {
  const s = setup();
  const result = await s.service.getHealthSnapshot();
  assert.equal(result.cpu.loadPercent, null);
});

test('simultaneous readers share the hardware query', async () => {
  const s = setup();
  await Promise.all([s.service.getHealthSnapshot(), s.service.getHealthSnapshot()]);
  assert.equal(s.calls(), 1);
});

test('power changes reject invalid identifiers before executing anything', async () => {
  const s = setup();
  await assert.rejects(s.service.setPowerPlan("invalid; command"), /inválido/);
  assert.equal(s.calls(), 0);
});

test('power changes require a confirmed matching plan and invalidate cached hardware', async () => {
  const guid = '381b4222-f694-41f0-9685-ff5bb260df2e';
  for (const result of [{ ok: false }, { ok: true, guid: 'other' }, null]) {
    await assert.rejects(setup(result).service.setPowerPlan(guid), /não confirmou/);
  }
  const s = setup({ ok: true, guid });
  await s.service.getHealthSnapshot();
  await s.service.setPowerPlan('balanced');
  await s.service.getHealthSnapshot();
  assert.equal(s.calls(), 3);
});
