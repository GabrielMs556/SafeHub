const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function location(base) { return path.join(base, 'security-scanner', 'trusted-files.json'); }
function list(base) {
  try {
    const entries = JSON.parse(fs.readFileSync(location(base), 'utf8'));
    return Array.isArray(entries) ? entries.filter(e => typeof e.file === 'string' && /^[a-f0-9]{64}$/.test(e.sha256)) : [];
  } catch (error) { if (error.code === 'ENOENT') return []; throw new Error('Não foi possível ler as exceções. Nenhuma aprovação será aplicada.'); }
}
async function fingerprint(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file) || /[\0\r\n]/.test(file)) throw new Error('Arquivo inválido.');
  const before = await fs.promises.lstat(file);
  if (!before.isFile() || before.isSymbolicLink()) throw new Error('Selecione um arquivo regular, sem link.');
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  const after = await fs.promises.lstat(file);
  if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ino !== after.ino) throw new Error('O arquivo mudou durante a leitura. Tente novamente.');
  return hash.digest('hex');
}
function save(base, entries) {
  const file = location(base);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(entries, null, 2), 'utf8');
  fs.renameSync(temporary, file);
}
async function approve(base, file, expectedHash) {
  const sha256 = await fingerprint(file);
  if (sha256 !== expectedHash) throw new Error('O arquivo mudou desde a detecção. Faça uma nova varredura antes de aprovar.');
  const entries = list(base).filter(e => e.file.toLowerCase() !== file.toLowerCase());
  entries.push({ file, sha256, approvedAt: new Date().toISOString() });
  save(base, entries);
}
function revoke(base, sha256) { save(base, list(base).filter(e => e.sha256 !== sha256)); }
async function classify(base, report) {
  const entries = list(base);
  report.trustedDetections = [];
  for (const item of report.detections) {
    try {
      item.sha256 = await fingerprint(item.file);
      item.trusted = entries.some(e => e.sha256 === item.sha256 && e.file.toLowerCase() === item.file.toLowerCase());
    } catch { item.trusted = false; }
    if (item.trusted) report.trustedDetections.push(item);
  }
  report.detections = report.detections.filter(item => !item.trusted);
  report.detectionCount -= report.trustedDetections.length;
}
module.exports = { list, fingerprint, approve, revoke, classify };
