const path = require('path').win32;

const token = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const normalizedPath = value => String(value || '').trim().replace(/^"|"$/g, '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
const asList = value => Array.isArray(value) ? value : value ? [value] : [];

function applicationFolder(value) {
  const folder = normalizedPath(value);
  if (!/^[a-z]:\\/i.test(folder)) return '';
  // Shared install roots are not evidence that every process belongs to an app.
  if (/^[a-z]:\\(?:windows(?:\\(?:system32|syswow64))?|program files(?: \(x86\))?|programdata|users)$/i.test(folder)) return '';
  return folder;
}

function inside(file, folder) {
  return Boolean(folder && (file === folder || file.startsWith(folder + '\\')));
}

function assessUsage(app, signals = {}, now = Date.now()) {
  const folder = applicationFolder(app.installLocation);
  const icon = String(app.displayIcon || '').match(/^"?([^"\r\n]+?\.exe)(?:"|,|$)/i)?.[1];
  const executable = normalizedPath(app.exePath || icon);
  const appToken = token(app.name);
  const generic = new Set(['setup', 'update', 'installer', 'helper', 'service', 'client', 'runtime', 'uninstall', 'msiexec']);
  function matches(file, name = '') {
    const target = normalizedPath(file);
    if (inside(target, folder)) return true;
    if (executable && target === executable && !generic.has(token(path.basename(executable, '.exe')))) return true;
    // Never use fragments such as "code", "studio" or "game" to join apps.
    const base = token(path.basename(name || target).replace(/\.exe$/i, ''));
    return !folder && !executable && appToken.length >= 4 && !generic.has(base) && base === appToken;
  }
  const running = asList(signals.runningNames).some(proc => matches(proc.path, proc.name));
  let latest = null;
  let count = 0;
  let source = '';
  for (const entry of asList(signals.userAssistEntries)) {
    if (!matches(entry.decoded)) continue;
    count = Math.max(count, Number(entry.runs) || 0);
    const date = new Date(entry.lastDate || NaN);
    if (Number.isFinite(date.getTime()) && date.getTime() <= now && (!latest || date > latest)) {
      latest = date; source = 'Registro de execução do usuário';
    }
  }
  // Prefetch has no full executable path. Only use a specific, known basename.
  const exeName = executable ? path.basename(executable).toLowerCase() : '';
  if (exeName && !generic.has(token(path.basename(exeName, '.exe')))) {
    for (const entry of asList(signals.prefetchNames)) {
      if (!String(entry.name || '').toLowerCase().startsWith(exeName + '-')) continue;
      const date = new Date(entry.mtime || NaN);
      if (Number.isFinite(date.getTime()) && date.getTime() <= now && (!latest || date > latest)) {
        latest = date; source = 'Indício de execução no Prefetch';
      }
    }
  }
  const recent = latest && now - latest.getTime() <= 7 * 86400000;
  return {
    usage: running ? 'running' : recent ? 'recent' : latest || count ? 'historical' : 'unknown',
    usageLabel: running ? 'Em execução' : recent ? 'Registro recente' : latest || count ? 'Registro de execução' : 'Uso não identificado',
    usageReason: running ? 'Processo correspondente encontrado agora; isso não mede frequência de uso.'
      : source ? `${source}. Estes registros são parciais e não medem frequência de uso.`
        : 'Não há evidência suficiente nos registros consultados. Isso não significa que você não usa este app.',
    runCount: count, isRunningNow: running, lastUsed: latest ? latest.toISOString().slice(0, 10) : null,
  };
}

function assessRemoval(app, usage, technical = {}) {
  if (technical.safety === 'critical' || app.nonRemovable || app.isFramework) return { ...technical, safety: 'critical', safetyLabel: 'Manter componente', safetyReason: technical.safetyReason || 'Componente protegido ou dependência de outros aplicativos.' };
  const hay = `${app.name} ${app.rawId || ''}`;
  if (/antivirus|anti-virus|endpoint|crowdstrike|sentinelone|malwarebytes|mcafee|norton|avast|\bavg\b|bitdefender|kaspersky|eset/i.test(hay)) {
    return { safety: 'caution', safetyLabel: 'Proteção do computador', safetyReason: 'Pode fornecer proteção de segurança. A ausência de uso manual não indica que deva ser removido.' };
  }
  if (usage.isRunningNow || usage.usage === 'recent') return {
    safety: 'caution', safetyLabel: usage.isRunningNow ? 'Em uso — revisar antes' : 'Uso recente — revisar antes',
    safetyReason: 'Há indício de uso. Só desinstale se você reconhece o aplicativo e decidiu que não precisa mais dele.',
  };
  return {
    safety: 'caution', safetyLabel: 'Avaliar antes de remover',
    safetyReason: 'O SafeHub não confirmou se este aplicativo é necessário para você ou para outros programas. Não é uma recomendação de remoção.',
  };
}

module.exports = { assessUsage, assessRemoval, asList };
