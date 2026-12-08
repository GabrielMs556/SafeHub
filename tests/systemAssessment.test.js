const { test } = require('node:test');
const assert = require('node:assert/strict');
const { assessUsage, assessRemoval } = require('../electron/services/appAssessment');
const now = Date.parse('2026-12-07T12:00:00Z');
const app = { name: 'DailyApp', installLocation: 'C:\\Apps\\DailyApp' };
const day = 86400000;

test('an app running now is not automatically classified as frequently used or safe to remove', () => {
  const usage = assessUsage(app, { runningNames: [{ name: 'DailyApp', path: 'C:\\Apps\\DailyApp\\main.exe' }] }, now);
  assert.equal(usage.usage, 'running');
  const removal = assessRemoval(app, usage);
  assert.equal(removal.safety, 'caution');
  assert.match(removal.safetyLabel, /Em uso/);
});

test('unknown history never becomes unused or safe to remove', () => {
  const usage = assessUsage(app, {}, now);
  assert.equal(usage.usage, 'unknown');
  assert.match(usage.usageReason, /não significa/);
  assert.equal(assessRemoval(app, usage).safety, 'caution');
});

test('directory prefixes and shared words do not cross-associate applications', () => {
  const usage = assessUsage(app, { runningNames: [
    { name: 'DailyApp', path: 'C:\\Apps\\DailyAppOther\\main.exe' },
    { name: 'DailyAppHelper', path: 'C:\\Unrelated\\helper.exe' },
  ], userAssistEntries: [{ decoded: 'C:\\Apps\\DailyAppOther\\main.exe', runs: 900 }] }, now);
  assert.equal(usage.usage, 'unknown');
  assert.equal(assessUsage({ name: 'Code Studio' }, { runningNames: [{ name: 'CodecStudio' }] }, now).usage, 'unknown');
});

test('high lifetime launch counts are historical, not evidence of recent frequent use', () => {
  const usage = assessUsage(app, { userAssistEntries: [{ decoded: 'C:\\Apps\\DailyApp\\main.exe', runs: 999, lastDate: new Date(now - 400 * day) }] }, now);
  assert.equal(usage.usage, 'historical');
  assert.notEqual(usage.usageLabel, 'Usa muito');
});

test('recent evidence and future or invalid timestamps are handled separately', () => {
  const signals = date => ({ userAssistEntries: [{ decoded: 'C:\\Apps\\DailyApp\\main.exe', runs: 1, lastDate: date }] });
  assert.equal(assessUsage(app, signals(new Date(now - day)), now).usage, 'recent');
  assert.equal(assessUsage(app, signals(new Date(now + day)), now).lastUsed, null);
  assert.equal(assessUsage(app, signals('not-a-date'), now).lastUsed, null);
});

test('security software and protected libraries are not suggested for removal', () => {
  assert.equal(assessRemoval({ name: 'Norton Security' }, { usage: 'unknown' }).safety, 'caution');
  assert.match(assessRemoval({ name: 'Norton Security' }, {}).safetyLabel, /Proteção/);
  assert.equal(assessRemoval({ name: 'Framework', isFramework: true }, {}).safety, 'critical');
});

test('prefetch only matches the exact known executable basename', () => {
  const usage = assessUsage({ name: 'Code', exePath: 'C:\\Apps\\Code\\Code.exe' }, { prefetchNames: [
    { name: 'codec.exe-1234', mtime: new Date(now - day) },
  ] }, now);
  assert.equal(usage.usage, 'unknown');
  const actual = assessUsage({ name: 'Code', exePath: 'C:\\Apps\\Code\\Code.exe' }, {
    prefetchNames: [{ name: 'code.exe-1234', mtime: new Date(now - day) }],
  }, now);
  assert.equal(actual.usage, 'recent');
});

// No real PowerShell execution: inspect scripts and supply recorded fixtures.
const ps = require('../electron/services/powershell');
let inventory = {};
const calls = [];
ps.runPsJson = async script => { calls.push(script); return inventory; };
ps.runPs = async script => { calls.push(script); return { code: 0, stdout: '' }; };
ps.streamExecutable = async (exe, args) => { calls.push({ exe, args }); return { code: 0 }; };
const apps = require('../electron/services/appsService');
const processes = require('../electron/services/processService');

test('inventory handles singleton records and unknown software conservatively', async () => {
  inventory = { win32: { id: 'daily', type: 'win32', name: 'DailyApp', uninstallString: 'remove.exe' }, procs: { name: 'OtherApp' } };
  const list = await apps.listInstalledApps();
  assert.equal(list.length, 1);
  assert.equal(list[0].safety, 'caution');
  assert.equal(list[0].usage, 'unknown');
});

test('uninstallation re-reads installed metadata and blocks protected targets', async () => {
  inventory = { uwp: [{ id: 'protected', type: 'uwp', name: 'Framework', isFramework: true }] };
  await assert.rejects(apps.uninstallApp({ id: 'protected', type: 'uwp', isFramework: false, name: 'Spoofed' }), /bloqueada/);
});

test('Store removal targets only the current user and reports failures', async () => {
  inventory = { uwp: [{ id: 'daily_1', rawId: 'DailyApp', type: 'uwp', name: 'DailyApp' }] };
  await apps.uninstallApp({ id: 'daily_1', type: 'uwp' });
  const script = calls.at(-1).args;
  assert.match(script, /Remove-AppxPackage/);
  assert.doesNotMatch(script, /-AllUsers|Remove-AppxProvisionedPackage/);
  assert.match(script, /exit 1/);
});

test('unknown processes and optional services carry no safe-to-stop guarantee', () => {
  assert.equal(processes.classifyProcessSafety('UnknownAgent').safety, 'caution');
  assert.equal(processes.classifyProcessSafety('Editor', 'C:\\Apps\\Editor.exe', 'Document').safetyLabel, 'Aplicativo com janela');
  for (const name of ['SysMain', 'WSearch', 'XblGameSave', 'Fax']) assert.equal(processes.classifyServiceSafety(name).safety, 'caution');
});

test('groups preserve the greatest risk and do not merge different executable paths', async () => {
  inventory = [
    { pid: 100, name: 'Editor', path: 'C:\\A\\Editor.exe', title: 'File' },
    { pid: 101, name: 'Editor', path: 'C:\\A\\Editor.exe', title: '' },
    { pid: 102, name: 'Editor', path: 'C:\\B\\Editor.exe', title: 'Other' },
  ];
  const groups = await processes.listRunningProcesses();
  assert.equal(groups.length, 2);
  assert.equal(groups.find(p => p.pids.includes(100)).safety, 'caution');
});

test('protected services cannot be stopped even with an override', async () => {
  const before = calls.length;
  await assert.rejects(processes.controlService('RpcSs', 'disable_stop', true), /não pode/);
  assert.equal(calls.length, before);
  await assert.rejects(processes.controlService('Spooler', 'disable_stop', false), /Confirme/);
});

test('service changes check active dependencies and never force-stop them', async () => {
  await processes.controlService('Spooler', 'disable_stop', true);
  const script = calls.at(-1);
  assert.match(script, /DependentServices/);
  assert.doesNotMatch(script, /-Force|SilentlyContinue/);
});

test('process termination validates the full group and rechecks protected names before stopping', async () => {
  await assert.rejects(processes.killProcessGroup([123, 4]), /protegido/);
  await processes.killProcessGroup([123, 124]);
  const script = calls.at(-1);
  assert.ok(script.indexOf('$protectedNames -contains') < script.indexOf('Stop-Process'));
  assert.doesNotMatch(script, /SilentlyContinue/);
});
