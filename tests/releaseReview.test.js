const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function service(file, overrides = {}) {
  const calls = [];
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(`electron/services/${file}.js`, 'utf8'), {
    module, process, Buffer, TextDecoder, console, setTimeout, clearTimeout,
    require: name => overrides[name] || (name === './launchTool' ? {} : name === './powershell' ? {
      runPs: async script => { calls.push(script); return { code: 0, stdout: '' }; },
      runPsJson: async script => { calls.push(script); return null; },
      streamExecutable: async (exe, args) => { calls.push({ exe, args }); return { code: 0 }; },
    } : require(name)),
  });
  return { api: module.exports, calls };
}

test('WinGet searches keep PowerShell expressions inside a literal string', async () => {
  const s = service('installerService');
  await s.api.searchWingetCatalog("$(Get-Secret)' ; command");
  assert.match(s.calls[0], /winget search '\$\(Get-Secret\)'' ; command'/);
});

test('a single offline executable metadata object is accepted as a list', async () => {
  const root = 'C:\\Installers';
  const target = path.join(root, 'setup.exe');
  const s = service('installerService', {
    fs: { existsSync: () => true, readdirSync: () => [{ name: 'setup.exe', isDirectory: () => false, isFile: () => true }], statSync: () => ({ size: 1 }) },
    './powershell': { runPsJson: async () => ({ FullPath: target, ProductName: 'One installer' }) },
  });
  const result = await s.api.scanOfflineInstallers(root);
  assert.equal(result.length, 1);
  assert.equal(result[0].productName, 'One installer');
});

test('offline installers reject spoofed extensions and directories', async () => {
  for (const [name, method] of [['installerService', 'runOfflineInstaller'], ['driverService', 'installOfflineDriver']]) {
    const s = service(name, { fs: { existsSync: () => true, statSync: () => ({ isFile: () => false }) } });
    await assert.rejects(s.api[method]({ fullPath: 'C:\\example.cmd', ext: '.exe' }), /válido/);
    await assert.rejects(s.api[method]({ fullPath: 'C:\\directory.exe', ext: '.exe' }), /válido/);
    assert.equal(s.calls.length, 0);
  }
});

test('vendor driver installers wait for completion instead of claiming immediate success', async () => {
  const s = service('driverService', { fs: { existsSync: () => true, statSync: () => ({ isFile: () => true }) } });
  await s.api.installOfflineDriver({ fullPath: 'C:\\driver.exe' });
  assert.equal(s.calls[0].exe, 'C:\\driver.exe');
});

test('Windows Update driver failures and required restarts produce distinct exit codes', async () => {
  const s = service('driverService');
  await s.api.installOnlineDriverUpdates(['id']);
  assert.match(s.calls[0].args, /\$dlRes.ResultCode -ne 2/);
  assert.match(s.calls[0].args, /\$instRes.ResultCode -ne 2/);
  assert.match(s.calls[0].args, /exit 3010/);
});

test('recovery reboot does not force applications closed', async () => {
  const s = service('systemToolsService');
  await s.api.launchWindowsReset('winre');
  assert.equal(s.calls[0], 'shutdown.exe /r /o /t 0');
});

test('service controls reject wildcard names before running PowerShell', async () => {
  const s = service('processService');
  for (const name of ['*', 'Win*', 'service?', '[ab]', 'name\nother']) {
    await assert.rejects(s.api.controlService(name, 'disabled', true), /inválido/);
  }
  assert.equal(s.calls.length, 0);
});

test('revised health, driver, user and search scripts parse without executing them', { skip: process.platform !== 'win32' }, async () => {
  const sources = [];
  const health = service('healthService'); await health.api.getHealthSnapshot(); sources.push(...health.calls);
  const drivers = service('driverService'); await drivers.api.installOnlineDriverUpdates(['test-id']); sources.push(drivers.calls[0].args);
  const users = service('systemToolsService'); await assert.rejects(users.api.createLocalUser({ username: 'test', password: 'not-a-real-password' })); sources.push(...users.calls);
  const installer = service('installerService'); await installer.api.searchWingetCatalog("$(literal)' quoted"); sources.push(...installer.calls);
  const parser = '$items = [Console]::In.ReadToEnd() | ConvertFrom-Json; foreach ($source in $items) { $tokens = $null; $issues = $null; $null = [System.Management.Automation.Language.Parser]::ParseInput($source, [ref]$tokens, [ref]$issues); if ($issues.Count) { $issues | ForEach-Object { [Console]::Error.WriteLine($_.Message) }; exit 1 } }; Write-Output "syntax OK"';
  const output = require('node:child_process').execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', parser], { input: JSON.stringify(sources), encoding: 'utf8', windowsHide: true });
  assert.match(output, /syntax OK/);
});
