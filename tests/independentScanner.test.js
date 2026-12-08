const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path').win32;
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

function setup({ fileSize = 0, passes = null, bundled = false, installed = true, database = true, updatedAt = new Date().toISOString(), code = 0, updateCode = 0, lines = ['Scanned files: 3', 'Infected files: 0'] } = {}) {
  const calls = [], writes = [];
  let engine = installed, db = database, stamp = updatedAt, scanIndex = 0;
  const context = { __dirname: 'C:\\Project\\electron\\services', module: { exports: {} }, process: { env: { ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\User\\Local' } }, require(name) {
    if (name === 'path') return path;
    if (name === './scannerTrust') return { classify: async (_base, report) => { report.trustedDetections = []; } };
    if (name === 'fs') return {
      existsSync(file) {
        if (file.includes('vendor')) return bundled && /clamscan\.exe$|freshclam\.exe$/.test(file);
        if (/clamscan\.exe$|freshclam\.exe$/.test(file)) return engine;
        if (/\.(cvd|cld)$/.test(file)) return db;
        return file === 'C:\\Samples\\file.exe' || file === 'C:\\Samples';
      },
      readFileSync() { return JSON.stringify({ updatedAt: stamp }); },
      statSync(file) { return { isFile: () => file.endsWith('.exe'), size: fileSize }; },
      mkdirSync() {},
      writeFileSync(file, data) { writes.push({ file, data }); if (file.endsWith('.json')) stamp = JSON.parse(data).updatedAt; },
    };
    if (name === './scannerRunner') return { runScannerTool: async (exe, args, onLine, onSpawn) => {
      calls.push({ exe, args });
      onSpawn?.(() => {});
      if (exe === 'winget.exe') { engine = true; return { code: 0 }; }
      if (/freshclam\.exe$/.test(exe)) { if (!updateCode) db = true; return { code: updateCode }; }
      const pass = passes?.[scanIndex++] || { lines, code };
      pass.lines.forEach(line => onLine(line, 'stdout'));
      return { code: pass.code, cancelled: Boolean(pass.cancelled) };
    } };
    throw Error(name);
  } };
  vm.runInNewContext(fs.readFileSync('electron/services/independentScanner.js', 'utf8'), context);
  return { service: context.module.exports, calls, writes };
}
const base = 'C:\\SafeHubData';

test('per-file report records clean files, threats and errors with bounded memory', () => {
  const { service } = setup();
  const report = { detectionCount: 0, detections: [], warningCount: 0, warnings: [] };
  service.parseScanLine('C:\\Samples\\one.zip: OK', report);
  service.parseScanLine('C:\\Samples\\two.exe: Test.Signature FOUND', report);
  service.parseScanLine('C:\\Samples\\locked.zip: Access denied ERROR', report);
  assert.equal(report.fileResults.map(item => item.status).join(','), 'ok,detected,error');
  for (let i = 0; i < 1001; i++) service.parseScanLine(`C:\\Samples\\file${i}.txt: OK`, report);
  assert.equal(report.fileResults.length, 1000);
  assert.equal(report.fileResultsTruncated, true);
});

test('bundled engine prepares definitions without installing any separate app', async () => {
  const s = setup({ bundled: true, installed: false });
  assert.equal(s.service.getState(base).bundled, true);
  await s.service.operation(base, { prepare: true });
  assert.equal(s.calls.length, 1);
  assert.match(s.calls[0].exe, /vendor.*freshclam\.exe$/);
  assert.ok(s.calls[0].args.some(arg => arg.startsWith('--config-file=')));
});

test('independent scanning works without querying or enabling Defender', async () => {
  const s = setup();
  const result = await s.service.operation(base, { target: 'C:\\Samples\\file.exe', updateFirst: false });
  assert.equal(result.code, 0);
  assert.equal(result.report.scannedFiles, 3);
  assert.equal(result.summary.tone, 'green');
  assert.match(s.calls[0].exe, /clamscan\.exe$/);
  assert.doesNotMatch(s.calls[0].args.join(' '), /--remove|--move|--copy|Defender/);
  assert.equal(s.calls[0].args.at(-1), 'C:\\Samples\\file.exe');
});

test('preparation installs only the fixed ClamAV package and updates official definitions', async () => {
  const s = setup({ installed: false, database: false, updatedAt: null });
  const result = await s.service.operation(base, { prepare: true });
  assert.equal(result.code, 0);
  assert.equal(result.state.busy, false);
  assert.equal(s.calls[0].args[s.calls[0].args.indexOf('--id') + 1], 'Cisco.ClamAV');
  assert.equal(s.calls[0].args[s.calls[0].args.indexOf('--source') + 1], 'winget');
  assert.match(s.calls[1].exe, /freshclam\.exe$/);
  assert.ok(s.writes.some(write => /DatabaseMirror database.clamav.net/.test(write.data)));
  assert.equal(s.calls.length, 2);
});

test('stale local definitions scan offline with a limited result; missing engine and invalid paths are rejected', async () => {
  const stale = setup({ updatedAt: '2020-01-01T00:00:00Z' });
  const result = await stale.service.operation(base, { target: 'C:\\Samples', updateFirst: false });
  assert.equal(result.summary.tone, 'amber');
  assert.equal(result.report.warningCount, 1);
  assert.equal(stale.calls.length, 1);
  const missing = setup({ installed: false });
  await assert.rejects(missing.service.operation(base, { target: 'C:\\Samples', updateFirst: false }), /não instalado/);
  await assert.rejects(missing.service.operation(base, { target: '--remove=yes' }), /Escolha/);
});

test('a definition update failure never falls through to an outdated scan', async () => {
  const s = setup({ updateCode: 1, updatedAt: new Date(Date.now() - 2 * 3600000).toISOString() });
  await assert.rejects(s.service.operation(base, { target: 'C:\\Samples' }), /não foi iniciada/);
  assert.equal(s.calls.length, 1);
  assert.match(s.calls[0].exe, /freshclam\.exe$/);
});

test('recent definitions are reused across scans; manual refresh and stale bases still run freshclam', async () => {
  const recent = setup();
  await recent.service.operation(base, { target: 'C:\\Samples', updateFirst: true });
  await recent.service.operation(base, { target: 'C:\\Samples', updateFirst: true });
  assert.equal(recent.calls.length, 2);
  assert.ok(recent.calls.every(call => /clamscan\.exe$/.test(call.exe)));
  await recent.service.operation(base, { updateOnly: true });
  assert.match(recent.calls[2].exe, /freshclam\.exe$/);
  const stale = setup({ updatedAt: new Date(Date.now() - 2 * 3600000).toISOString() });
  await stale.service.operation(base, { target: 'C:\\Samples', updateFirst: true });
  assert.match(stale.calls[0].exe, /freshclam\.exe$/);
  assert.match(stale.calls[1].exe, /clamscan\.exe$/);
  const missing = setup({ database: false });
  await missing.service.operation(base, { target: 'C:\\Samples', updateFirst: true });
  assert.match(missing.calls[0].exe, /freshclam\.exe$/);
});

test('detections retain file paths and signature names without file actions', async () => {
  const s = setup({ code: 1, lines: ['C:\\Samples\\file.exe: Win.Test.Signature FOUND', 'Scanned files: 1'] });
  const result = await s.service.operation(base, { target: 'C:\\Samples', updateFirst: false });
  assert.equal(result.summary.tone, 'red');
  assert.equal(result.report.detections[0].file, 'C:\\Samples\\file.exe');
  assert.equal(result.report.detections[0].signature, 'Win.Test.Signature');
  assert.equal(result.report.detectionCount, 1);
});

test('encrypted or oversized files are limitations, not confirmed malware', async () => {
  const s = setup({ code: 1, lines: ['C:\\Samples\\file.exe: Heuristics.Limits.ExceededMaxFileSize FOUND', 'Scanned files: 1'] });
  const result = await s.service.operation(base, { target: 'C:\\Samples', updateFirst: false });
  assert.equal(result.report.detectionCount, 0);
  assert.equal(result.report.warningCount, 1);
  assert.equal(result.summary.tone, 'amber');
});

test('size limit plus generic virus error stays a limitation, while actual signatures remain detections', async () => {
  const lines = ['C:\\Samples\\file.exe: Heuristics.Limits.ExceededMaxFileSize FOUND', 'C:\\Samples\\file.exe: Virus(es) detected ERROR', 'Scanned files: 1'];
  const s = setup({ code: 2, lines });
  const result = await s.service.operation(base, { target: 'C:\\Samples', updateFirst: false });
  assert.equal(result.report.detectionCount, 0);
  assert.equal(result.report.warningCount, 1);
  assert.doesNotMatch(result.report.warnings.join(' '), /Virus\(es\)|Heuristics/);
  assert.match(result.summary.detail, /limite de tamanho/);
  assert.equal(result.report.fileResults.length, 1);
  const actual = setup({ code: 1, lines: [...lines, 'C:\\Samples\\file.exe: Win.Actual.Signature FOUND'] });
  const detected = await actual.service.operation(base, { target: 'C:\\Samples', updateFirst: false });
  assert.equal(detected.summary.tone, 'red');
  assert.equal(detected.report.detectionCount, 1);
});

test('expanded limits are explicit and remain bounded for large archives', async () => {
  const s = setup();
  const result = await s.service.operation(base, { target: 'C:\\Samples', updateFirst: false, largeFiles: true });
  assert.ok(s.calls[0].args.includes('--max-filesize=2047M'));
  assert.ok(s.calls[0].args.includes('--max-scansize=4096M'));
  assert.ok(s.calls[0].args.includes('--max-scantime=600000'));
  assert.equal(result.report.limits.maxFileMb, 2047);
});

test('large files automatically start with expanded limits without a manual choice', async () => {
  const s = setup({ fileSize: 1536 * 1024 * 1024 });
  await s.service.operation(base, { target: 'C:\\Samples\\file.exe', updateFirst: false });
  assert.equal(s.calls.length, 1);
  assert.ok(s.calls[0].args.includes('--max-filesize=2047M'));
});

test('archive size limit triggers exactly one automatic retry and only the final result is counted', async () => {
  const s = setup({ passes: [
    { code: 1, lines: ['C:\\Samples\\file.exe: Heuristics.Limits.ExceededMaxScanSize FOUND', 'Scanned files: 1'] },
    { code: 0, lines: ['C:\\Samples\\file.exe: OK', 'Scanned files: 1'] },
  ] });
  const result = await s.service.operation(base, { target: 'C:\\Samples\\file.exe', updateFirst: false });
  assert.equal(s.calls.length, 2);
  assert.ok(s.calls[0].args.includes('--max-filesize=1024M'));
  assert.ok(s.calls[1].args.includes('--max-filesize=2047M'));
  assert.equal(result.report.autoExpanded, true);
  assert.equal(result.report.scannedFiles, 1);
  assert.equal(result.summary.tone, 'green');
});

test('automatic expansion does not repeat cancelled scans or discard actual detections', async () => {
  for (const variant of [
    { cancelled: true, lines: ['C:\\Samples\\file.exe: Heuristics.Limits.ExceededMaxFileSize FOUND'] },
    { cancelled: false, lines: ['C:\\Samples\\file.exe: Heuristics.Limits.ExceededMaxFileSize FOUND', 'C:\\Samples\\file.exe: Win.Test FOUND'] },
  ]) {
    const s = setup({ passes: [{ ...variant, code: 1 }] });
    const result = await s.service.operation(base, { target: 'C:\\Samples\\file.exe', updateFirst: false });
    assert.equal(s.calls.length, 1);
    assert.equal(result.summary.tone, variant.cancelled ? 'amber' : 'red');
  }
});

test('errors, absent scan counts and cancellation never yield a clean result', () => {
  const { service } = setup();
  const report = { scannedFiles: 3, detectionCount: 0, warningCount: 0 };
  assert.equal(service.summaryFor({ code: 2 }, report).tone, 'amber');
  assert.equal(service.summaryFor({ code: 0 }, { ...report, scannedFiles: null }).tone, 'amber');
  assert.equal(service.summaryFor({ code: 0, cancelled: true }, report).tone, 'amber');
});

test('detailed detections are capped while total counts remain accurate', () => {
  const { service } = setup();
  const report = { detectionCount: 0, detections: [], warnings: [], warningCount: 0 };
  for (let i = 0; i < 250; i++) service.parseScanLine(`C:\\Samples\\file${i}: Win.Test FOUND`, report);
  assert.equal(report.detectionCount, 250);
  assert.equal(report.detections.length, 200);
});

test('streaming runner preserves UTF-8 filenames across chunks without retaining the full output', async () => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.kill = () => {};
  const context = { module: { exports: {} }, process: { platform: 'linux' }, require(name) {
    if (name === 'child_process') return { spawn: () => child };
    if (name === 'string_decoder') return require('string_decoder');
    throw Error(name);
  } };
  vm.runInNewContext(fs.readFileSync('electron/services/scannerRunner.js', 'utf8'), context);
  const lines = [];
  const pending = context.module.exports.runScannerTool('fake', [], line => lines.push(line));
  const input = Buffer.from('C:\\ação.exe: OK\r\nScanned files: 1');
  const split = input.indexOf(Buffer.from('ç')) + 1;
  child.stdout.emit('data', input.subarray(0, split));
  child.stdout.emit('data', input.subarray(split));
  child.emit('close', 0);
  const result = await pending;
  assert.equal(result.code, 0);
  assert.equal(lines[0], 'C:\\ação.exe: OK');
  assert.equal(lines[1], 'Scanned files: 1');
  assert.equal(result.stdout, undefined);
});
