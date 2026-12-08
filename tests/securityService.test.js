const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync('electron/services/securityService.js', 'utf8');

function setup({ raw = {}, resultCode = 0, updateCode = 0 } = {}) {
  const calls = [], scripts = [];
  const context = {
    module: { exports: {} }, process: { env: { ProgramData: 'C:\\ProgramData', ProgramFiles: 'C:\\Program Files' } },
    require(name) {
      if (name === 'fs') return { existsSync: () => true, readdirSync: () => [] };
      if (name === 'path') return path.win32;
      if (name === 'electron') return { shell: { openExternal: async uri => calls.push(uri) } };
      if (name === './securityProviders') return require('../electron/services/securityProviders');
      if (name === './powershell') return {
        runPsJson: async script => { scripts.push(script); return raw; },
        streamExecutable: async (exe, args, onLine, options) => {
          calls.push({ exe, args });
          options?.onSpawn?.(() => {});
          return { code: args.includes('-SignatureUpdate') ? updateCode : resultCode, cancelled: false };
        },
      };
      throw new Error(name);
    },
  };
  vm.runInNewContext(source, context);
  return { service: context.module.exports, calls, scripts };
}
const activeRaw = () => ({ isAdmin: true, status: { serviceEnabled: true, antivirusEnabled: true, runningMode: 'Normal' }, threatsRead: true, historyRead: true, threats: [], detections: [] });
const history = detections => ({ historyRead: true, threatsRead: true, activeThreats: [], detections });

test('code 0 with new detections reports treatment/history, never a clean guarantee', () => {
  const s = setup();
  const result = s.service.summarizeScan({ code: 0 }, history([]), history([{ id: 'new', detectedAt: '2026-01-01' }]), Date.now());
  assert.equal(result.tone, 'amber');
  assert.match(result.title, /Detecções/);
});

test('old detections are distinguished from new ones', () => {
  const s = setup();
  const previous = [{ id: 'old', detectedAt: '2020-01-01' }];
  const result = s.service.summarizeScan({ code: 0 }, history(previous), history(previous), Date.now());
  assert.equal(result.tone, 'green');
  assert.match(result.detail, /não garante/);
});

test('active threats, code 2, unreadable history and cancellation are not green results', () => {
  const s = setup();
  const scenarios = [
    [{ code: 0 }, { ...history([]), activeThreats: [{ id: 'active' }] }],
    [{ code: 2 }, history([])],
    [{ code: 0 }, null],
    [{ code: null, cancelled: true }, null],
  ];
  for (const [result, after] of scenarios) assert.notEqual(s.service.summarizeScan(result, history([]), after, Date.now()).tone, 'green');
});

test('unreadable Defender metadata is unknown and cannot start a scan', async () => {
  const s = setup();
  const report = await s.service.getStatus();
  assert.equal(report.canScan, false);
  assert.equal(report.status, null);
  assert.equal(report.threatsRead, false);
  await assert.rejects(s.service.scan({ scanType: 'quick' }));
  assert.equal(s.calls.length, 0);
});

test('Kaspersky is identified separately from unavailable Defender scanning', async () => {
  const s = setup({ raw: { products: ['Kaspersky', 'Windows Defender'], productsRead: true, status: { antivirusEnabled: false }, securityHealth: { result: 0, health: 0 } } });
  const status = await s.service.getStatus();
  assert.equal(status.canScan, false);
  assert.equal(status.providerContext.mode, 'third-party');
  assert.equal(status.providerContext.health, 'good');
  assert.match(status.scanUnavailableReason, /Kaspersky/);
});

test('invalid custom paths or scan types are rejected instead of silently running a quick scan', async () => {
  const s = setup({ raw: activeRaw() });
  await assert.rejects(s.service.scan({ scanType: 'bad' }), /inválido/);
  await assert.rejects(s.service.scan({ scanType: 'custom', customPath: '' }), /Selecione/);
  assert.equal(s.calls.length, 0);
});

test('a full scan uses ScanType 2 and signature update failure prevents scanning', async () => {
  const s = setup({ raw: activeRaw() });
  await s.service.scan({ scanType: 'full' });
  assert.equal(s.calls[0].args.join(' '), '-Scan -ScanType 2');
  const failed = setup({ raw: activeRaw(), updateCode: 1 });
  await assert.rejects(failed.service.scan({ scanType: 'full', updateFirst: true }), /não foi iniciada/);
  assert.equal(failed.calls.length, 1);
  assert.equal(failed.calls[0].args[0], '-SignatureUpdate');
});

test('file scan passes the literal file path as one argument without executing the file', async () => {
  const s = setup({ raw: activeRaw() });
  const file = "C:\\Test files\\example's file.exe";
  await s.service.scan({ scanType: 'custom', customPath: file });
  assert.equal(s.calls[0].args.at(-1), file);
  assert.match(s.calls[0].exe, /MpCmdRun\.exe$/);
});

test('early cancellation does not start the scan', async () => {
  const s = setup({ raw: activeRaw() });
  const result = await s.service.scan({}, () => {}, cancel => cancel());
  assert.equal(result.cancelled, true);
  assert.equal(s.calls.length, 0);
});

test('native offline scan shortcut only opens Windows Security', async () => {
  const s = setup();
  await s.service.openWindowsSecurity();
  assert.equal(s.calls[0], 'windowsdefender://threat');
});

test('persistence audit stays read-only and marks incomplete queries', async () => {
  const s = setup();
  await s.service.auditPersistence();
  assert.match(s.scripts[0], /Get-ScheduledTask/);
  assert.match(s.scripts[0], /RunOnce/);
  assert.match(s.scripts[0], /errors = \$issues/);
  assert.doesNotMatch(s.scripts[0], /Remove-|Set-|Stop-|Disable-ScheduledTask/);
});
