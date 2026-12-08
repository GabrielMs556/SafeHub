const fs = require('fs');
const path = require('path');

async function scanBatch({ targets, updateFirst = true, largeFiles = false, operation, onLine = () => {}, onSpawn = () => {}, onItem = () => {} }) {
  if (!Array.isArray(targets) || !targets.length || targets.length > 100) throw new Error('Arraste de 1 a 100 arquivos por vez.');
  const files = [...new Set(targets)];
  for (const file of files) {
    if (typeof file !== 'string' || !path.isAbsolute(file) || /[\0\r\n]/.test(file)) throw new Error('A fila contém um caminho inválido.');
    const stat = await fs.promises.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Arraste somente arquivos regulares. Para pastas, use Verificar pasta ou unidade.');
  }
  let cancelled = false, cancelCurrent = null;
  onSpawn(() => { cancelled = true; cancelCurrent?.(); });
  const results = [];
  for (let index = 0; index < files.length && !cancelled; index++) {
    const file = files[index];
    onItem({ index, file, status: 'running', phase: 'starting' });
    onLine(`Arquivo ${index + 1}/${files.length}: ${file}`, 'info');
    try {
      const result = await operation({ target: file, updateFirst: index === 0 && updateFirst, largeFiles: largeFiles === true }, onLine, cancel => { cancelCurrent = cancel; if (cancelled) cancel(); },
        progress => onItem({ ...progress, index, file, status: 'running' }));
      results.push({ file, ...result });
      onItem({ index, file, status: result.cancelled ? 'cancelled' : result.summary?.tone === 'green' ? 'done' : result.summary?.tone === 'red' ? 'danger' : 'warn' });
      if (result.cancelled) cancelled = true;
    } catch (error) {
      onItem({ index, file, status: 'warn', message: 'Não foi possível verificar' });
      results.push({ file, code: 2, error: error.message, summary: { tone: 'amber', title: 'Não foi possível analisar este arquivo', detail: error.message } });
      // Setup/update failure must not silently continue using outdated definitions.
      if (index === 0 && updateFirst) break;
    } finally { cancelCurrent = null; }
  }
  for (let index = results.length; index < files.length; index++) onItem({ index, file: files[index], status: 'skipped' });
  const incomplete = results.length !== files.length || results.some(r => !r.report || r.summary?.tone === 'amber');
  const detectionCount = results.reduce((sum, r) => sum + (r.report?.detectionCount || 0), 0);
  const report = {
    scannedFiles: results.reduce((sum, r) => sum + (r.report?.scannedFiles || 0), 0), detectionCount,
    detections: results.flatMap(r => r.report?.detections || []).slice(0, 200),
    trustedDetections: results.flatMap(r => r.report?.trustedDetections || []).slice(0, 200),
    warningCount: results.reduce((sum, r) => sum + (r.report?.warningCount || (r.error ? 1 : 0)), 0),
    warnings: results.flatMap(r => r.report?.warnings || (r.error ? [`${r.file}: ${r.error}`] : [])).slice(0, 100),
  };
  const tone = cancelled ? 'amber' : detectionCount ? 'red' : incomplete ? 'amber' : 'green';
  return { code: cancelled ? null : tone === 'green' ? 0 : detectionCount ? 1 : 2, cancelled, report, results, pendingFiles: files.slice(results.length),
    summary: {
      tone, title: cancelled ? 'Fila cancelada — resultados parciais' : detectionCount ? `Fila finalizada: ${detectionCount} possível(is) ameaça(s)` : incomplete ? 'Fila finalizada com limitações' : 'Fila concluída: nenhuma ameaça detectada',
      detail: `${results.length} de ${files.length} arquivo(s) processado(s). Cada arquivo tem seu próprio resultado abaixo. Nenhum arquivo foi apagado pelo SafeHub. Ausência de detecções não comprova segurança.`,
      nextStep: 'Confira o resultado de cada arquivo e os avisos. Não abra itens sinalizados antes de revisar com seu antivírus principal.',
    },
  };
}
module.exports = { scanBatch };
