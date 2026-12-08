const fs = require('fs');
const path = require('path');
const { runScannerTool } = require('./scannerRunner');
const scannerTrust = require('./scannerTrust');
let busy = false;
const SCAN_LIMITS = {
  standard: { maxFileMb: 1024, maxScanMb: 2048, maxTimeMs: 300000 },
  large: { maxFileMb: 2047, maxScanMb: 4096, maxTimeMs: 600000 },
};

function limitationReason(signature) {
  if (/MaxFileSize/i.test(signature)) return 'O arquivo ou um item dentro dele ultrapassou o limite de tamanho por arquivo.';
  if (/MaxScanSize/i.test(signature)) return 'O pacote ultrapassou o limite total de dados analisados, incluindo o conteúdo descompactado.';
  if (/Time/i.test(signature)) return 'A análise atingiu o tempo máximo permitido para este arquivo.';
  if (/Recursion/i.test(signature)) return 'O pacote contém mais níveis de arquivos compactados do que o limite permitido.';
  if (/MaxFiles/i.test(signature)) return 'O pacote ultrapassou o limite de quantidade de arquivos internos.';
  if (/Encrypted/i.test(signature)) return 'O conteúdo está protegido por senha ou criptografia e não pôde ser totalmente analisado.';
  return 'Um limite do mecanismo impediu a análise completa deste conteúdo.';
}

function locations(storageDir) {
  if (!path.isAbsolute(storageDir)) throw new Error('Pasta de dados inválida.');
  const root = path.join(storageDir, 'security-scanner');
  return { root, database: path.join(root, 'database'), config: path.join(root, 'freshclam.conf'), stamp: path.join(root, 'definitions-update.json') };
}
function findEngine() {
  const packaged = process.resourcesPath && !process.defaultApp;
  const bundled = packaged ? path.join(process.resourcesPath, 'clamav') : path.join(__dirname, '../../vendor/clamav/clamav-1.5.5.win.x64');
  if (fs.existsSync(path.join(bundled, 'clamscan.exe')) && fs.existsSync(path.join(bundled, 'freshclam.exe'))) return { scan: path.join(bundled, 'clamscan.exe'), update: path.join(bundled, 'freshclam.exe'), bundled: true };
  const roots = [...new Set([process.env.ProgramFiles || 'C:\\Program Files', process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'])];
  for (const root of roots) {
    const directory = path.join(root, 'ClamAV');
    const scan = path.join(directory, 'clamscan.exe'), update = path.join(directory, 'freshclam.exe');
    if (fs.existsSync(scan) && fs.existsSync(update)) return { scan, update };
  }
  return null;
}
function getState(storageDir) {
  const dirs = locations(storageDir);
  const engine = findEngine();
  const has = name => ['cvd', 'cld'].some(extension => fs.existsSync(path.join(dirs.database, `${name}.${extension}`)));
  let updatedAt = null;
  try { updatedAt = JSON.parse(fs.readFileSync(dirs.stamp, 'utf8')).updatedAt || null; } catch {}
  const ageMs = updatedAt ? Date.now() - Date.parse(updatedAt) : NaN;
  return {
    engineInstalled: Boolean(engine), databaseReady: has('main') && has('daily') && has('bytecode'),
    updatedAt, definitionsRecent: Number.isFinite(ageMs) && ageMs >= 0 && ageMs <= 7 * 86400000,
    definitionsCheckedRecently: Number.isFinite(ageMs) && ageMs >= 0 && ageMs < 3600000,
    busy, databaseDirectory: dirs.database, bundled: Boolean(engine?.bundled),
  };
}

async function importDefinitions(storageDir, selected) {
  if (busy) throw new Error('Aguarde a operação em andamento.');
  if (typeof selected !== 'string' || !path.isAbsolute(selected)) throw new Error('Pasta inválida.');
  const source = [selected, path.join(selected, 'database')].find(folder => ['main', 'daily', 'bytecode'].every(name => ['cvd', 'cld'].some(ext => fs.existsSync(path.join(folder, `${name}.${ext}`)))));
  if (!source) throw new Error('Não foram encontradas as bases main, daily e bytecode (.cvd ou .cld). Selecione a pasta database da cópia do ClamAV. Apenas os executáveis não são suficientes.');
  const dirs = locations(storageDir);
  if (path.resolve(source).toLowerCase() === path.resolve(dirs.database).toLowerCase()) return getState(storageDir);
  busy = true;
  const staging = `${dirs.database}-import-${Date.now()}`;
  try {
    await fs.promises.mkdir(staging, { recursive: true });
    for (const name of ['main', 'daily', 'bytecode']) {
      const filename = ['cld', 'cvd'].map(ext => `${name}.${ext}`).find(file => fs.existsSync(path.join(source, file)));
      const from = path.join(source, filename);
      const stat = await fs.promises.lstat(from);
      if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('A base precisa ser um arquivo regular, sem link.');
      await fs.promises.copyFile(from, path.join(staging, filename));
    }
    // Invalidate the online freshness stamp before replacing any existing base.
    await fs.promises.mkdir(dirs.database, { recursive: true });
    await fs.promises.writeFile(dirs.stamp, JSON.stringify({ updatedAt: null, importedAt: new Date().toISOString() }), 'utf8');
    for (const name of ['main', 'daily', 'bytecode']) for (const ext of ['cvd', 'cld']) {
      const destination = path.join(dirs.database, `${name}.${ext}`);
      try { await fs.promises.unlink(destination); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    for (const filename of await fs.promises.readdir(staging)) await fs.promises.rename(path.join(staging, filename), path.join(dirs.database, filename));
    return getState(storageDir);
  } finally {
    for (const filename of await fs.promises.readdir(staging).catch(() => [])) await fs.promises.unlink(path.join(staging, filename)).catch(() => {});
    await fs.promises.rmdir(staging).catch(() => {});
    busy = false;
  }
}

function parseScanLine(line, report) {
  const genericAlert = line.match(/^(.*): Virus\(es\) detected ERROR$/i);
  if (genericAlert && report.limitations?.some(item => item.file === genericAlert[1])) return;
  const fileStatus = line.match(/^(.*): (OK|(.+) FOUND|(.+) ERROR)$/);
  if (fileStatus) {
    report.fileResults ||= [];
    if (report.fileResults.length < 1000) report.fileResults.push({ file: fileStatus[1],
      status: fileStatus[2] === 'OK' ? 'ok' : fileStatus[4] ? 'error' : /Heuristics\.(Limits\.Exceeded|Encrypted)/i.test(fileStatus[3]) ? 'limited' : 'detected',
      ...(fileStatus[3] ? { signature: fileStatus[3] } : {}), ...(fileStatus[4] ? { error: fileStatus[4] } : {}),
    });
    else report.fileResultsTruncated = true;
  }
  const detection = line.match(/^(.*): (.+) FOUND$/);
  if (detection) {
    const [, file, signature] = detection;
    if (/Heuristics\.(Limits\.Exceeded|Encrypted)/i.test(signature)) {
      report.limitations ||= [];
      const reason = limitationReason(signature);
      if (report.limitations.length < 1000) report.limitations.push({ file, code: signature, reason });
      report.warningCount++;
      if (report.warnings.length < 100) report.warnings.push(`${file}: ${reason} Este aviso, por si só, não é uma detecção de vírus.`);
    } else {
      report.detectionCount++;
      if (report.detections.length < 200) report.detections.push({ file, signature });
    }
  }
  if (/\b(?:ERROR|WARNING)\b|access.*denied|permission.*denied/i.test(line)) {
    report.warningCount++;
    if (report.warnings.length < 100) report.warnings.push(genericAlert ? `${genericAlert[1]}: o mecanismo retornou um alerta. Consulte as detecções e os avisos; esse retorno isolado não permite concluir se há malware.` : line);
  }
  const scanned = line.match(/^Scanned files:\s*(\d+)/i);
  if (scanned) report.scannedFiles = Number(scanned[1]);
  const errors = line.match(/^Total errors:\s*(\d+)/i);
  if (errors) report.warningCount = Math.max(report.warningCount, Number(errors[1]));
}

function summaryFor(result, report) {
  if (result.cancelled) return { tone: 'amber', title: 'Análise cancelada — resultado parcial', detail: 'A verificação parou antes do fim. Ainda podem existir arquivos que não foram analisados. O SafeHub não apagou nenhum arquivo.', nextStep: 'Faça uma nova verificação para analisar o restante.' };
  if (report.detectionCount) return { tone: 'red', title: `Atenção: ${report.detectionCount} possível(is) ameaça(s) encontrada(s)`, detail: 'O ClamAV identificou conteúdo suspeito. O SafeHub não removeu nem colocou os arquivos em quarentena. Uma detecção também pode ser um falso positivo.', nextStep: 'Não abra os arquivos sinalizados. Confira a lista de detecções e use seu antivírus principal para revisar e tratar os arquivos. Só aprove uma exceção após confirmar o falso positivo.' };
  if (report.trustedDetections?.length && result.code === 1 && !report.warningCount) return { tone: 'amber', title: 'Detecções correspondem a exceções aprovadas', detail: 'O ClamAV sinalizou arquivos que você aprovou pelo SHA-256. A aprovação é uma decisão sua, não uma garantia de segurança. Confira as exceções no relatório.' };
  if (report.limitations?.length) return { tone: 'amber', title: 'Análise incompleta: limite do verificador atingido', detail: `${report.limitations[0].reason} Este aviso não confirma vírus e também não permite considerar o arquivo seguro.`, nextStep: 'Os limites são ajustados automaticamente quando aplicável. Como a limitação persistiu, use seu antivírus principal para uma avaliação adicional deste arquivo.' };
  if (result.code !== 0 || report.warningCount || report.scannedFiles === null || report.scannedFiles === 0) return { tone: 'amber', title: 'Análise com limitações — confira os avisos', detail: 'Não foi possível confirmar uma verificação completa. Pode haver arquivos inacessíveis, conteúdo protegido, bases antigas ou erro na análise. O SafeHub não apagou nenhum arquivo.', nextStep: 'Confira os avisos no relatório. Atualize as bases quando possível e repita a análise dos itens que não puderam ser verificados.' };
  return { tone: 'green', title: 'Análise concluída: nenhuma ameaça detectada', detail: `O ClamAV terminou a análise e não identificou ameaças no conteúdo que conseguiu verificar. O relatório contabilizou ${report.scannedFiles} arquivo(s); em ZIPs e outros pacotes, essa contagem não detalha todos os itens internos. Isso não comprova que o arquivo seja totalmente seguro.`, nextStep: 'Não é necessária uma ação de remoção com base neste resultado. Se você não confia na origem do arquivo, evite abri-lo e confira também com seu antivírus principal.' };
}

async function operation(storageDir, { prepare = false, updateOnly = false, target = '', updateFirst = true, largeFiles = false } = {}, onLine = () => {}, onSpawn = null, onProgress = () => {}) {
  if (busy) throw new Error('Já existe uma operação do verificador independente em andamento.');
  if (!prepare && !updateOnly && (typeof target !== 'string' || /[\0\r\n]/.test(target) || !path.isAbsolute(target) || !fs.existsSync(target))) throw new Error('Escolha um arquivo ou pasta existente.');
  busy = true;
  let cancelled = false, cancelCurrent = null;
  onSpawn?.(() => { cancelled = true; cancelCurrent?.(); });
  const execute = async (exe, args, emit = onLine) => {
    if (cancelled) return { code: null, cancelled: true };
    try { return await runScannerTool(exe, args, emit, cancel => { cancelCurrent = cancel; if (cancelled) cancel(); }); }
    finally { cancelCurrent = null; }
  };
  try {
    const dirs = locations(storageDir);
    let engine = findEngine();
    if (!engine && prepare) {
      onLine('Instalando o componente ClamAV pelo pacote Cisco.ClamAV da fonte winget...', 'info');
      const alias = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WindowsApps', 'winget.exe');
      const install = await execute(fs.existsSync(alias) ? alias : 'winget.exe', ['install', '--id', 'Cisco.ClamAV', '--exact', '--source', 'winget', '--silent', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity']);
      if (install.cancelled || cancelled) return { ...install, cancelled: true };
      if (install.code !== 0) throw new Error(`A instalação do ClamAV falhou (código ${install.code}). Confira o WinGet, a conexão e a autorização do Windows. Você também pode instalar o pacote oficial manualmente em Program Files\\ClamAV.`);
      engine = findEngine();
    }
    if (!engine) throw new Error('ClamAV não instalado no caminho padrão. Use Preparar verificador ou instale o pacote oficial em Program Files\\ClamAV.');
    const beforeUpdate = getState(storageDir);
    const needsUpdate = prepare || updateOnly || (updateFirst && (!beforeUpdate.databaseReady || !beforeUpdate.definitionsCheckedRecently));
    if (needsUpdate) {
      onProgress({ phase: 'updating' });
      fs.mkdirSync(dirs.database, { recursive: true });
      // Never modify the installed engine's shared configuration or start a service.
      fs.writeFileSync(dirs.config, `DatabaseDirectory "${dirs.database.replace(/\\/g, '/')}"\nDatabaseMirror database.clamav.net\nScriptedUpdates yes\nConnectTimeout 30\nReceiveTimeout 120\n`, 'utf8');
      onLine(beforeUpdate.databaseReady ? 'Conferindo novidades nas definições do ClamAV. Serão baixadas atualizações apenas se estiverem disponíveis.' : 'Baixando as bases iniciais de detecção do ClamAV. A primeira preparação pode consumir centenas de MB e vários minutos.', 'info');
      const update = await execute(engine.update, [`--config-file=${dirs.config}`, '--stdout']);
      if (update.cancelled || cancelled) return { ...update, cancelled: true };
      if (update.code !== 0) throw new Error(`Falha ao atualizar definições (código ${update.code}). A varredura não foi iniciada. O servidor pode impor espera entre tentativas; confira o registro antes de repetir.`);
      fs.writeFileSync(dirs.stamp, JSON.stringify({ updatedAt: new Date().toISOString() }), 'utf8');
    } else if (updateFirst) {
      onLine('As definições foram conferidas há menos de 1 hora. Usando a base local, sem consultar ou baixar novamente. Para conferir agora, use Atualizar definições.', 'info');
    }
    const state = getState(storageDir);
    if (!state.databaseReady) throw new Error('As bases oficiais ainda não estão completas. Execute Preparar verificador/Atualizar definições.');
    if (prepare || updateOnly) return { code: 0, cancelled: false, state: { ...state, busy: false }, summary: { tone: 'green', title: 'Verificador preparado', detail: 'Mecanismo e definições disponíveis. Nenhuma varredura foi iniciada.' } };
    let useLargeLimits = largeFiles === true;
    try { const stat = fs.statSync(target); if (stat.isFile() && stat.size > SCAN_LIMITS.standard.maxFileMb * 1024 * 1024) useLargeLimits = true; } catch {}
    const scanPass = async limits => {
    const report = { scannedFiles: null, detectionCount: 0, detections: [], warningCount: 0, warnings: [], target, limits };
    onLine(limits === SCAN_LIMITS.large
      ? 'Análise ampliada ativada automaticamente para conteúdo grande ou demorado. Esta etapa pode levar até 10 minutos por arquivo.'
      : 'Analisando o conteúdo do arquivo. Arquivos de até 1 GB já são aceitos nesta etapa; se necessário, o SafeHub amplia a análise automaticamente.', 'info');
    if (!state.definitionsRecent) {
      const warning = 'Base local com atualização antiga ou não confirmada. A análise offline pode deixar de reconhecer ameaças recentes.';
      report.warningCount++; report.warnings.push(warning); onLine(warning, 'warning');
    }
    let lastLog = 0;
    onProgress({ phase: limits === SCAN_LIMITS.large ? 'scanning-large' : 'scanning' });
    const result = await execute(engine.scan, [
      '--recursive', '--verbose', '--stdout', `--database=${dirs.database}`, '--official-db-only=yes',
      `--exclude-dir=^${dirs.root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:[\\\\/]|$)`,
      '--follow-dir-symlinks=0', '--follow-file-symlinks=0', '--max-dir-recursion=100',
      '--alert-exceeds-max=yes', '--alert-encrypted=yes', `--max-filesize=${limits.maxFileMb}M`, `--max-scansize=${limits.maxScanMb}M`, `--max-scantime=${limits.maxTimeMs}`, target,
    ], (line, type) => {
      parseScanLine(line, report);
      // The scan still reads every eligible file; throttle only UI log traffic.
      const important = /FOUND$|ERROR|WARNING|^[- ]*SCAN SUMMARY|^Scanned files:|^Infected files:|^Total errors:/i.test(line);
      if (important || Date.now() - lastLog >= 150) { onLine(line, type); lastLog = Date.now(); }
    });
    result.cancelled = Boolean(result.cancelled || cancelled);
    return { result, report };
    };
    let { result, report } = await scanPass(useLargeLimits ? SCAN_LIMITS.large : SCAN_LIMITS.standard);
    if (!useLargeLimits && !result.cancelled && !report.detectionCount && report.limitations?.some(item => /MaxFileSize|MaxScanSize|Time/i.test(item.code))) {
      onLine('O conteúdo atingiu um limite da primeira análise. Repetindo automaticamente com limites ampliados, sem baixar as definições novamente.', 'info');
      ({ result, report } = await scanPass(SCAN_LIMITS.large));
      report.autoExpanded = true;
    }
    await scannerTrust.classify(storageDir, report);
    return { code: result.code, cancelled: result.cancelled, summary: summaryFor(result, report), report, engine: 'ClamAV' };
  } finally { busy = false; }
}
module.exports = { getState, operation, parseScanLine, summaryFor, importDefinitions };
