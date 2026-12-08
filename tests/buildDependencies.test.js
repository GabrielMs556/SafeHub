const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

test('patched glob respects ignored files under a path containing braces', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'safehub-glob-{a,b}-'));
  fs.writeFileSync(path.join(root, 'private.key'), 'fixture only');
  fs.writeFileSync(path.join(root, 'public.txt'), 'public fixture');
  const files = await require('glob').glob('**/*', { cwd: root, root, nodir: true, ignore: ['/private.key'] });
  assert.ok(files.includes('public.txt'));
  assert.ok(!files.includes('private.key'));
});

test('patched minimatch keeps leading negation and comment characters literal', () => {
  const fromBuilder = require('node:module').createRequire(require.resolve('app-builder-lib'));
  const { minimatch, escape } = fromBuilder('minimatch');
  for (const literal of ['!secret.txt', '#notes.md']) {
    const pattern = escape(literal);
    assert.equal(minimatch(literal, pattern), true);
    assert.equal(minimatch('another.txt', pattern), false);
  }
});

test('legacy temp cleanup works with maintained rimraf for sync and callback calls', async () => {
  const temp = require('temp');
  temp.track(true);
  const syncRoot = temp.mkdirSync('safehub-temp-{a,b}-');
  fs.writeFileSync(path.join(syncRoot, 'fixture.txt'), 'fixture');
  temp.cleanupSync();
  assert.equal(fs.existsSync(syncRoot), false);
  const asyncRoot = temp.mkdirSync('safehub-temp-[literal]-');
  fs.writeFileSync(path.join(asyncRoot, 'fixture.txt'), 'fixture');
  await new Promise((resolve, reject) => temp.cleanup(error => error ? reject(error) : resolve()));
  assert.equal(fs.existsSync(asyncRoot), false);
});

test('patched asar packages files and preserves exclusions', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'safehub-asar-'));
  const input = path.join(root, 'input'); fs.mkdirSync(input);
  fs.writeFileSync(path.join(input, 'app.txt'), 'fixture');
  fs.writeFileSync(path.join(input, 'private.key'), 'excluded fixture');
  const archive = path.join(root, 'app.asar');
  const asar = require('@electron/asar');
  await asar.createPackageWithOptions(input, archive, { globOptions: { ignore: ['**/private.key'] } });
  assert.equal(asar.extractFile(archive, 'app.txt').toString(), 'fixture');
  assert.ok(!asar.listPackage(archive).some(item => item.endsWith('private.key')));
});

test('patched tar supports the archive API used by the builder', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'safehub-tar-'));
  const input = path.join(root, 'input'); const output = path.join(root, 'output');
  fs.mkdirSync(input); fs.mkdirSync(output);
  fs.writeFileSync(path.join(input, 'fixture.txt'), 'archive fixture');
  const archive = path.join(root, 'fixture.tar');
  const tar = require('tar');
  await tar.create({ cwd: input, file: archive }, ['fixture.txt']);
  await tar.extract({ cwd: output, file: archive });
  assert.equal(fs.readFileSync(path.join(output, 'fixture.txt'), 'utf8'), 'archive fixture');
});
