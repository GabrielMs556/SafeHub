const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

function cleaner({ stopFails = false, cleanFails = false } = {}) {
  const calls = [], scripts = [];
  const context = { module: { exports: {} }, process, require(name) {
    if (name === 'fs') return { existsSync: () => false };
    if (name === 'path') return path;
    if (name === 'os') return os;
    if (name === './cleaningFs') return { cleanContents(file, result, options) { calls.push({ file, options }); if (cleanFails) throw Error('cleanup refused'); } };
    if (name === './powershell') return {
      runPsJson: async script => { scripts.push(script); if (stopFails) throw Error('servicing active'); return { wasRunning: true }; },
      runPs: async script => { scripts.push(script); return { code: 0 }; },
      streamExecutable: async (exe, args) => { calls.push({ exe, args }); return { code: 0 }; },
    };
    throw Error(name);
  } };
  vm.runInNewContext(fs.readFileSync('electron/services/cleanerService.js', 'utf8'), context);
  return { service: context.module.exports, calls, scripts };
}

function scheduler({ failure = false, healthFailure = false } = {}) {
  const calls = [];
  let saved = false;
  const context = { module: { exports: {} }, process, require(name) {
    if (['fs', 'path', 'child_process'].includes(name)) return require(name);
    if (name === './systemInfo') return {};
    if (name === './healthService') return { getHealthSnapshot: async () => { if (healthFailure) throw Error('sensor error'); return { cpu: { loadPercent: 42 }, ram: { usagePercent: 20 } }; } };
    if (name === './cleanerService') return {
      runRepairTool: async id => { calls.push(id); return { code: failure ? 2 : 0 }; },
      runMalwareScan: async options => { calls.push(options); return { code: 0 }; },
    };
    throw Error(name);
  } };
  vm.runInNewContext(fs.readFileSync('electron/services/schedulerService.js', 'utf8') + '\nmodule.exports.buildRunnerScript = buildRunnerScript;', context);
  const cfg = { customRoutines: [{ id: 'test', actions: { sfcAndDismScan: true, fullMalwareScan: true } }] };
  const store = { getScheduleConfig: () => cfg, saveScheduleConfig() { saved = true; }, addScheduleLog() {}, addHealthSnapshot(value) { calls.push(value); } };
  return { service: context.module.exports, store, calls, get saved() { return saved; } };
}

test('temporary cleanup uses a 24-hour minimum age and optional targets are not preselected', async () => {
  const s = cleaner();
  const targets = await s.service.scanCleanTargets();
  assert.equal(targets.find(t => t.id === 'windows_update_cache').defaultChecked, false);
  assert.equal(targets.find(t => t.id === 'crash_dumps').defaultChecked, false);
  await s.service.runCleanTargets(['user_temp']);
  assert.equal(s.calls[0].options.minAgeHours, 24);
});

test('a failed service stop prevents cleaning the update cache', async () => {
  const s = cleaner({ stopFails: true });
  const result = await s.service.runCleanTargets(['windows_update_cache']);
  assert.equal(s.calls.length, 0);
  assert.equal(result.errors.length, 1);
});

test('a cleanup failure still attempts to restore a service that was running', async () => {
  const s = cleaner({ cleanFails: true });
  const result = await s.service.runCleanTargets(['windows_update_cache']);
  assert.match(s.scripts.at(-1), /Start-Service/);
  assert.equal(result.errors.length, 1);
});

test('read-only SFC diagnosis uses verifyonly', async () => {
  const s = cleaner();
  await s.service.runRepairTool('sfc_verify');
  assert.equal(s.calls[0].args[0], '/verifyonly');
});

test('maintenance queues use the registered SFC id and real full-scan parameter', async () => {
  const s = scheduler();
  await s.service.runRoutineNow('custom:test', s.store);
  assert.equal(s.calls[0], 'dism_scan');
  assert.equal(s.calls[1], 'sfc_scan');
  assert.equal(s.calls[2].scanType, 'full');
  assert.equal(s.saved, true);
});

test('maintenance health snapshots use the current API and do not swallow failures', async () => {
  const s = scheduler();
  s.store.getScheduleConfig().customRoutines[0].actions = { healthSnapshot: true };
  await s.service.runRoutineNow('custom:test', s.store);
  assert.equal(s.calls[0].cpuLoad, 42);
  const failed = scheduler({ healthFailure: true });
  failed.store.getScheduleConfig().customRoutines[0].actions = { healthSnapshot: true };
  await assert.rejects(failed.service.runRoutineNow('custom:test', failed.store), /sensor error/);
  assert.equal(failed.saved, false);
});

test('failed maintenance steps stop the queue before antivirus and do not record success', async () => {
  const s = scheduler({ failure: true });
  await assert.rejects(s.service.runRoutineNow('custom:test', s.store), /falhou/);
  assert.equal(s.calls.length, 1);
  assert.equal(s.saved, false);
});

test('the generated Windows task avoids recursive deletion and checks allowed roots and recent files', () => {
  const script = scheduler().service.buildRunnerScript('C:\\SafeHubData', {});
  assert.match(script, /\$root -notin \$allowed/);
  assert.match(script, /ReparsePoint/);
  assert.match(script, /AddHours\(-24\)/);
  assert.doesNotMatch(script, /Remove-Item[^\n]*-Recurse/);
  assert.doesNotMatch(script, /Clear-FolderSafe[^\n]*CrashDumps/);
});

test('generated PowerShell scripts parse without executing maintenance or scans', { skip: process.platform !== 'win32' }, async () => {
  const scripts = [scheduler().service.buildRunnerScript('C:\\SafeHubData', {})];
  const c = cleaner(); await c.service.runCleanTargets(['windows_update_cache']); scripts.push(...c.scripts);
  const context = { module: { exports: {} }, process, require(name) {
    if (name === 'fs') return fs;
    if (name === 'path') return path;
    if (name === 'electron') return { shell: {} };
    if (name === './securityProviders') return require('../electron/services/securityProviders');
    if (name === './powershell') return { runPsJson: async script => { scripts.push(script); return {}; } };
    throw Error(name);
  } };
  vm.runInNewContext(fs.readFileSync('electron/services/securityService.js', 'utf8'), context);
  await context.module.exports.getStatus(); await context.module.exports.auditPersistence();
  const parser = '$items = [Console]::In.ReadToEnd() | ConvertFrom-Json; foreach ($source in $items) { $tokens = $null; $issues = $null; $null = [System.Management.Automation.Language.Parser]::ParseInput($source, [ref]$tokens, [ref]$issues); if ($issues.Count) { $issues | ForEach-Object { [Console]::Error.WriteLine($_.Message) }; exit 1 } }; Write-Output "PowerShell syntax OK"';
  const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', parser], { input: JSON.stringify(scripts), encoding: 'utf8', windowsHide: true });
  assert.match(output, /syntax OK/);
});
