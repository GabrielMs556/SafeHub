const fs = require('fs');
const path = require('path');
const os = require('os');
const { runPsJson, runPs, streamExecutable } = require('./powershell');
const { cleanContents } = require('./cleaningFs');

const LOCAL_APP_DATA = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const ROAMING_APP_DATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const SYSTEM_ROOT = process.env.SystemRoot || 'C:\\Windows';
const TEMP_DIR = os.tmpdir();

/*
 * Defines all cleanable targets (like Kudu's categorized cleaner).
 * Never deletes user passwords, bookmarks, cookies, or personal documents.
 */
function getCleanTargetsDefinition() {
  return [
    {
      id: 'user_temp',
      minAgeHours: 24,
      name: 'Arquivos Temporários do Usuário',
      category: 'Sistema',
      safety: 'safe',
      requiresAdmin: false,
      description: 'Arquivos temporários em %TEMP% criados por programas e instaladores.',
      paths: [TEMP_DIR],
      defaultChecked: true,
    },
    {
      id: 'windows_temp',
      minAgeHours: 24,
      name: 'Temporários do Windows',
      category: 'Sistema',
      safety: 'safe',
      requiresAdmin: true,
      description: 'Temporários globais do sistema em C:\\Windows\\Temp.',
      paths: [path.join(SYSTEM_ROOT, 'Temp')],
      defaultChecked: true,
    },
    {
      id: 'prefetch',
      name: 'Cache de Pré-carregamento (Prefetch)',
      category: 'Sistema',
      safety: 'moderate',
      requiresAdmin: true,
      description: 'Dados antigos de inicialização rápida (o Windows recria conforme o uso).',
      paths: [path.join(SYSTEM_ROOT, 'Prefetch')],
      defaultChecked: false,
    },
    {
      id: 'windows_update_cache',
      name: 'Cache do Windows Update',
      category: 'Sistema',
      safety: 'moderate',
      requiresAdmin: true,
      description: 'Arquivos de instalação de atualizações antigas em SoftwareDistribution\\Download.',
      paths: [path.join(SYSTEM_ROOT, 'SoftwareDistribution', 'Download')],
      stopService: 'wuauserv',
      defaultChecked: false,
    },
    {
      id: 'crash_dumps',
      name: 'Relatórios de Erro & Crash Dumps',
      category: 'Logs & Despejos',
      safety: 'safe',
      requiresAdmin: true,
      description: 'Minidumps de tela azul (BSOD), filas do Windows Error Reporting (WER) e logs CBS antigos.',
      paths: [
        path.join(SYSTEM_ROOT, 'Minidump'),
        path.join(LOCAL_APP_DATA, 'CrashDumps'),
        path.join(LOCAL_APP_DATA, 'Microsoft', 'Windows', 'WER', 'ReportArchive'),
        path.join(LOCAL_APP_DATA, 'Microsoft', 'Windows', 'WER', 'ReportQueue'),
        'C:\\ProgramData\\Microsoft\\Windows\\WER\\ReportArchive',
        'C:\\ProgramData\\Microsoft\\Windows\\WER\\ReportQueue',
      ],
      defaultChecked: false,
    },
    {
      id: 'explorer_thumbs',
      name: 'Cache de Miniaturas e Ícones',
      category: 'Sistema',
      safety: 'safe',
      requiresAdmin: false,
      description: 'Cache de miniaturas (thumbcache_*.db) do Explorador de Arquivos.',
      globParent: path.join(LOCAL_APP_DATA, 'Microsoft', 'Windows', 'Explorer'),
      globPrefix: 'thumbcache_',
      defaultChecked: true,
    },
    {
      id: 'shader_cache',
      name: 'Cache de Shaders (DirectX / NVIDIA / AMD)',
      category: 'Aplicativos & Jogos',
      safety: 'safe',
      requiresAdmin: false,
      description: 'Caches compilados de shaders gráficos (útil após atualizar driver de vídeo).',
      paths: [
        path.join(LOCAL_APP_DATA, 'D3DSCache'),
        path.join(LOCAL_APP_DATA, 'NVIDIA', 'DXCache'),
        path.join(LOCAL_APP_DATA, 'NVIDIA', 'GLCache'),
        path.join(LOCAL_APP_DATA, 'AMD', 'DxCache'),
        path.join(LOCAL_APP_DATA, 'AMD', 'GLCache'),
      ],
      defaultChecked: false,
    },
    {
      id: 'browser_edge',
      name: 'Cache do Microsoft Edge',
      category: 'Navegadores',
      safety: 'safe',
      requiresAdmin: false,
      description: 'Cache de navegação, Code Cache e GPUCache (mantém senhas, favoritos e histórico).',
      paths: [
        path.join(LOCAL_APP_DATA, 'Microsoft', 'Edge', 'User Data', 'Default', 'Cache'),
        path.join(LOCAL_APP_DATA, 'Microsoft', 'Edge', 'User Data', 'Default', 'Code Cache'),
        path.join(LOCAL_APP_DATA, 'Microsoft', 'Edge', 'User Data', 'Default', 'GPUCache'),
      ],
      defaultChecked: true,
    },
    {
      id: 'browser_chrome',
      name: 'Cache do Google Chrome',
      category: 'Navegadores',
      safety: 'safe',
      requiresAdmin: false,
      description: 'Cache de navegação, Code Cache e GPUCache (mantém senhas, favoritos e histórico).',
      paths: [
        path.join(LOCAL_APP_DATA, 'Google', 'Chrome', 'User Data', 'Default', 'Cache'),
        path.join(LOCAL_APP_DATA, 'Google', 'Chrome', 'User Data', 'Default', 'Code Cache'),
        path.join(LOCAL_APP_DATA, 'Google', 'Chrome', 'User Data', 'Default', 'GPUCache'),
      ],
      defaultChecked: true,
    },
    {
      id: 'browser_brave',
      name: 'Cache do Brave',
      category: 'Navegadores',
      safety: 'safe',
      requiresAdmin: false,
      description: 'Cache de mídia/web do Brave (mantém senhas e favoritos).',
      paths: [
        path.join(LOCAL_APP_DATA, 'BraveSoftware', 'Brave-Browser', 'User Data', 'Default', 'Cache'),
        path.join(LOCAL_APP_DATA, 'BraveSoftware', 'Brave-Browser', 'User Data', 'Default', 'Code Cache'),
      ],
      defaultChecked: true,
    },
    {
      id: 'browser_firefox',
      name: 'Cache do Mozilla Firefox',
      category: 'Navegadores',
      safety: 'safe',
      requiresAdmin: false,
      description: 'Pasta cache2 dos perfis do Firefox (mantém senhas e favoritos).',
      firefoxProfilesRoot: path.join(LOCAL_APP_DATA, 'Mozilla', 'Firefox', 'Profiles'),
      defaultChecked: true,
    },
    {
      id: 'app_caches',
      name: 'Caches de Apps (Discord, Steam, VS Code, Spotify)',
      category: 'Aplicativos & Jogos',
      safety: 'safe',
      requiresAdmin: false,
      description: 'Arquivos de cache web/temporários de Discord, Steam, Epic, Spotify e VS Code.',
      paths: [
        path.join(ROAMING_APP_DATA, 'discord', 'Cache'),
        path.join(ROAMING_APP_DATA, 'discord', 'Code Cache'),
        path.join(ROAMING_APP_DATA, 'discord', 'GPUCache'),
        path.join(LOCAL_APP_DATA, 'Steam', 'htmlcache'),
        path.join(LOCAL_APP_DATA, 'EpicGamesLauncher', 'Saved', 'webcache'),
        path.join(LOCAL_APP_DATA, 'Spotify', 'Storage'),
        path.join(ROAMING_APP_DATA, 'Code', 'Cache'),
        path.join(ROAMING_APP_DATA, 'Code', 'CachedData'),
      ],
      defaultChecked: true,
    },
    {
      id: 'recycle_bin',
      name: 'Lixeira do Windows',
      category: 'Sistema',
      safety: 'moderate',
      requiresAdmin: false,
      description: 'Esvazia permanentemente todos os arquivos atualmente na Lixeira.',
      isRecycleBin: true,
      defaultChecked: false,
    },
  ];
}

function getDirStats(dirPath, stats = { bytes: 0, files: 0 }) {
  try {
    if (!fs.existsSync(dirPath)) return stats;
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      try {
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
          getDirStats(fullPath, stats);
        } else if (entry.isFile()) {
          const st = fs.statSync(fullPath);
          stats.bytes += st.size;
          stats.files += 1;
        }
      } catch {
        // Locked/inaccessible file
      }
    }
  } catch {}
  return stats;
}

function resolveTargetPaths(target) {
  const paths = [...(target.paths || [])];
  if (target.globParent && fs.existsSync(target.globParent)) {
    try {
      const files = fs.readdirSync(target.globParent);
      for (const f of files) {
        if (f.startsWith(target.globPrefix)) {
          paths.push(path.join(target.globParent, f));
        }
      }
    } catch {}
  }
  if (target.firefoxProfilesRoot && fs.existsSync(target.firefoxProfilesRoot)) {
    try {
      const profiles = fs.readdirSync(target.firefoxProfilesRoot, { withFileTypes: true });
      for (const p of profiles) {
        if (p.isDirectory()) {
          paths.push(path.join(target.firefoxProfilesRoot, p.name, 'cache2'));
        }
      }
    } catch {}
  }
  return paths;
}

async function getRecycleBinStats() {
  const script = `
    $shell = New-Object -ComObject Shell.Application
    $bin = $shell.NameSpace(0x0a)
    $items = @($bin.Items())
    $total = 0L
    foreach ($it in $items) {
      try { $total += [int64]$it.Size } catch {}
    }
    [PSCustomObject]@{ count = $items.Count; bytes = $total } | ConvertTo-Json -Compress
  `;
  try {
    return (await runPsJson(script, { timeoutMs: 12000 })) || { count: 0, bytes: 0 };
  } catch {
    return { count: 0, bytes: 0 };
  }
}

async function scanCleanTargets() {
  const defs = getCleanTargetsDefinition();
  const results = [];

  for (const def of defs) {
    if (def.isRecycleBin) {
      const rb = await getRecycleBinStats();
      results.push({
        id: def.id,
        name: def.name,
        category: def.category,
        safety: def.safety,
        requiresAdmin: def.requiresAdmin,
        description: def.description,
        defaultChecked: def.defaultChecked,
        bytes: rb.bytes || 0,
        files: rb.count || 0,
      });
      continue;
    }

    const resolvedPaths = resolveTargetPaths(def);
    const agg = { bytes: 0, files: 0 };
    for (const p of resolvedPaths) {
      try {
        if (!fs.existsSync(p)) continue;
        const st = fs.statSync(p);
        if (st.isDirectory()) {
          getDirStats(p, agg);
        } else if (st.isFile()) {
          agg.bytes += st.size;
          agg.files += 1;
        }
      } catch {}
    }

    results.push({
      id: def.id,
      name: def.name,
      category: def.category,
      safety: def.safety,
      requiresAdmin: def.requiresAdmin,
      description: def.description,
      defaultChecked: def.defaultChecked,
      bytes: agg.bytes,
      files: agg.files,
    });
  }

  return results;
}

async function runCleanTargets(targetIds = [], onProgress = () => {}) {
  const defs = getCleanTargetsDefinition();
  const selected = defs.filter((d) => targetIds.includes(d.id));
  const summary = {
    totalFreedBytes: 0,
    totalDeletedFiles: 0,
    totalSkippedFiles: 0,
    details: [],
    errors: [],
  };

  for (let i = 0; i < selected.length; i++) {
    const def = selected[i];
    onProgress({ index: i + 1, total: selected.length, name: def.name, id: def.id });

    if (def.isRecycleBin) {
      const before = await getRecycleBinStats();
      try {
        await runPs('Clear-RecycleBin -Force -ErrorAction SilentlyContinue', { timeoutMs: 30000 });
      } catch {}
      const after = await getRecycleBinStats();
      const freed = Math.max(0, (before.bytes || 0) - (after.bytes || 0));
      const deleted = Math.max(0, (before.count || 0) - (after.count || 0));
      summary.totalFreedBytes += freed;
      summary.totalDeletedFiles += deleted;
      summary.details.push({ id: def.id, name: def.name, freedBytes: freed, deletedFiles: deleted, skippedFiles: 0 });
      continue;
    }

    let serviceStopped = false;
    if (def.stopService) {
      try {
        const state = await runPsJson(`
          $ErrorActionPreference = 'Stop'
          if (Get-Process -Name TiWorker,TrustedInstaller,MoUsoCoreWorker -ErrorAction SilentlyContinue) { throw 'Windows servicing is active. Try again after updates finish.' }
          $svc = Get-Service -Name '${def.stopService}' -ErrorAction Stop
          $running = $svc.Status -eq 'Running'
          if ($running) { Stop-Service -Name '${def.stopService}' -ErrorAction Stop }
          [PSCustomObject]@{ wasRunning = $running } | ConvertTo-Json -Compress
        `, { timeoutMs: 15000 });
        serviceStopped = state?.wasRunning === true;
      } catch (error) {
        summary.errors.push(def.name + ': ' + error.message);
        summary.details.push({ id: def.id, name: def.name, freedBytes: 0, deletedFiles: 0, skippedFiles: 0, skipped: true });
        continue;
      }
    }

    const resObj = { freedBytes: 0, deletedFiles: 0, skippedFiles: 0 };
    const paths = resolveTargetPaths(def);
    for (const p of paths) {
      try { cleanContents(p, resObj, { minAgeHours: def.minAgeHours || 0 }); }
      catch (error) { summary.errors.push(def.name + ': ' + error.message); }
    }

    if (serviceStopped && def.stopService) {
      try {
        const restored = await runPs(`Start-Service -Name '${def.stopService}' -ErrorAction Stop`, { timeoutMs: 15000 });
        if (restored.code !== 0) summary.errors.push(def.name + ': nao foi possivel reiniciar o servico.');
      } catch (error) { summary.errors.push(def.name + ': ' + error.message); }
    }

    summary.totalFreedBytes += resObj.freedBytes;
    summary.totalDeletedFiles += resObj.deletedFiles;
    summary.totalSkippedFiles += resObj.skippedFiles;
    summary.details.push({
      id: def.id,
      name: def.name,
      freedBytes: resObj.freedBytes,
      deletedFiles: resObj.deletedFiles,
      skippedFiles: resObj.skippedFiles,
    });
  }

  return summary;
}

/**
 * Runs Windows system integrity / repair tools with live streamed logs.
 */
async function runRepairTool(toolId, onLine = () => {}, onSpawn = null) {
  const opts = { onSpawn };
  switch (toolId) {
    case 'dism_check':
      return streamExecutable('dism.exe', ['/Online', '/Cleanup-Image', '/CheckHealth'], onLine, opts);
    case 'dism_scan':
      return streamExecutable('dism.exe', ['/Online', '/Cleanup-Image', '/ScanHealth'], onLine, opts);
    case 'dism_restore':
      return streamExecutable('dism.exe', ['/Online', '/Cleanup-Image', '/RestoreHealth'], onLine, opts);
    case 'sfc_verify':
      return streamExecutable('sfc.exe', ['/verifyonly'], onLine, opts);
    case 'sfc_scan':
      return streamExecutable('sfc.exe', ['/scannow'], onLine, opts);
    case 'chkdsk_read':
      return streamExecutable('chkdsk.exe', [process.env.SystemDrive || 'C:'], onLine, opts);
    case 'flush_dns':
      return streamExecutable('ipconfig.exe', ['/flushdns'], onLine, opts);
    default:
      throw new Error(`Ferramenta de reparo desconhecida: ${toolId}`);
  }
}

// Compatibility for scheduled routines: use the same validated Defender flow.
async function runMalwareScan(options, onLine, onSpawn) {
  return require('./securityService').scan(options, onLine, onSpawn);
}
async function runLocalSecurityAudit() {
  return require('./securityService').auditPersistence();
}

module.exports = { scanCleanTargets, runCleanTargets, runRepairTool, runMalwareScan, runLocalSecurityAudit };
