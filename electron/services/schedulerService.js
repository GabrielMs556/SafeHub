const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { runPs } = require('./powershell');
const systemInfo = require('./systemInfo');
const cleanerService = require('./cleanerService');
const healthService = require('./healthService');

const TASK_LOGON = 'SafeHub_Manutencao_AoLigar';
const TASK_WEEKLY = 'SafeHub_Manutencao_Semanal';

function runSchtasks(args) {
  return new Promise((resolve) => {
    execFile('schtasks.exe', args, { windowsHide: true }, (err, stdout, stderr) => {
      resolve({
        code: err && typeof err.code === 'number' ? err.code : (err ? 1 : 0),
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
      });
    });
  });
}

function buildRunnerScript(userDataDir, config) {
  const runsJsonPath = path.join(userDataDir, 'safehub-schedule-runs.json').replace(/'/g, "''");
  const logonCleanTemp = config.onLogon?.cleanTemp ? '$true' : '$false';
  const logonQuickScan = config.onLogon?.quickMalwareScan ? '$true' : '$false';
  const logonCheckHealth = config.onLogon?.dismCheckHealth ? '$true' : '$false';

  const weeklyDeepClean = config.weekly?.deepClean ? '$true' : '$false';
  const weeklySfcDism = config.weekly?.sfcAndDismScan ? '$true' : '$false';
  const weeklyFullScan = config.weekly?.fullMalwareScan ? '$true' : '$false';

  return `param([ValidateSet('logon','weekly')][string]$Mode = 'logon')
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$runsFile = '${runsJsonPath}'
$stepsDone = @()
$freedBytes = [int64]0

function Clear-FolderSafe([string]$FolderPath) {
  if (-not (Test-Path -LiteralPath $FolderPath)) { return [int64]0 }
  $bytes = [int64]0
  Get-ChildItem -LiteralPath $FolderPath -Force -ErrorAction SilentlyContinue | ForEach-Object {
    try {
      if ($_.PSIsContainer) {
        $sub = (Get-ChildItem -LiteralPath $_.FullName -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum
        if ($sub) { $bytes += [int64]$sub }
        Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue
      } else {
        $bytes += [int64]$_.Length
        Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue
      }
    } catch {}
  }
  return $bytes
}

function Find-DefenderCli {
  $candidates = @(
    "$env:ProgramFiles\\Windows Defender\\MpCmdRun.exe",
    "$env:ProgramData\\Microsoft\\Windows Defender\\Platform"
  )
  if (Test-Path $candidates[0]) { return $candidates[0] }
  if (Test-Path $candidates[1]) {
    $latest = Get-ChildItem -Path $candidates[1] -Directory | Sort-Object Name -Descending | Select-Object -First 1
    if ($latest) {
      $exe = Join-Path $latest.FullName 'MpCmdRun.exe'
      if (Test-Path $exe) { return $exe }
    }
  }
  return $null
}

if ($Mode -eq 'logon') {
  if (${logonCleanTemp}) {
    $freedBytes += Clear-FolderSafe $env:TEMP
    $freedBytes += Clear-FolderSafe "$env:SystemRoot\\Temp"
    $stepsDone += 'Limpeza rápida de temporários'
  }
  if (${logonCheckHealth}) {
    & dism.exe /Online /Cleanup-Image /CheckHealth | Out-Null
    $stepsDone += 'DISM CheckHealth'
  }
  if (${logonQuickScan}) {
    $mp = Find-DefenderCli
    if ($mp) {
      & $mp -Scan -ScanType 1 | Out-Null
      $stepsDone += 'Defender Verificação Rápida'
    }
  }
} elseif ($Mode -eq 'weekly') {
  if (${weeklyDeepClean}) {
    $freedBytes += Clear-FolderSafe $env:TEMP
    $freedBytes += Clear-FolderSafe "$env:SystemRoot\\Temp"
    $freedBytes += Clear-FolderSafe "$env:LOCALAPPDATA\\CrashDumps"
    $stepsDone += 'Limpeza completa de temporários'
  }
  if (${weeklySfcDism}) {
    & dism.exe /Online /Cleanup-Image /ScanHealth | Out-Null
    & sfc.exe /scannow | Out-Null
    $stepsDone += 'DISM ScanHealth + SFC /scannow'
  }
  if (${weeklyFullScan}) {
    $mp = Find-DefenderCli
    if ($mp) {
      & $mp -Scan -ScanType 2 | Out-Null
      $stepsDone += 'Defender Verificação Completa'
    }
  }
}

$entry = [PSCustomObject]@{
  id = ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds().ToString())
  timestamp = (Get-Date).ToString('o')
  routine = $Mode
  source = 'Agendador do Windows'
  freedBytes = $freedBytes
  steps = $stepsDone
  status = 'ok'
}

$existing = @()
if (Test-Path -LiteralPath $runsFile) {
  try {
    $parsed = Get-Content -LiteralPath $runsFile -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($parsed -is [System.Array]) { $existing = @($parsed) }
    elseif ($parsed) { $existing = @($parsed) }
  } catch {}
}
$updated = @($entry) + $existing | Select-Object -First 30
$updated | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $runsFile -Encoding UTF8
`;
}

async function queryTaskStatus(taskName) {
  const res = await runSchtasks(['/Query', '/TN', taskName, '/FO', 'LIST']);
  if (res.code !== 0) {
    return { registered: false, nextRun: null, lastRun: null };
  }
  const lines = res.stdout.split(/\r?\n/);
  let nextRun = null;
  let lastRun = null;
  for (const line of lines) {
    if (/^(?:Próxima Execução|Next Run Time)\s*:/i.test(line)) {
      nextRun = line.split(':').slice(1).join(':').trim();
    } else if (/^(?:Última Execução|Last Run Time)\s*:/i.test(line)) {
      lastRun = line.split(':').slice(1).join(':').trim();
    }
  }
  return { registered: true, nextRun, lastRun };
}

async function getTasksStatus() {
  const [logon, weekly] = await Promise.all([
    queryTaskStatus(TASK_LOGON),
    queryTaskStatus(TASK_WEEKLY),
  ]);
  return { logon, weekly };
}

async function syncWindowsTasks(userDataDir, config) {
  fs.mkdirSync(userDataDir, { recursive: true });
  const runnerPath = path.join(userDataDir, 'safehub-scheduled-runner.ps1');
  fs.writeFileSync(runnerPath, `\uFEFF${buildRunnerScript(userDataDir, config)}`, 'utf8');

  const adminInfo = await systemInfo.checkIsAdmin().catch(() => ({ isAdmin: false }));
  const isAdmin = Boolean(adminInfo?.isAdmin);
  const warnings = [];

  // 1. Tarefa ao ligar/login
  if (config.onLogon?.enabled) {
    const cmd = `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "${runnerPath}" -Mode logon`;
    const args = ['/Create', '/TN', TASK_LOGON, '/TR', cmd, '/SC', 'ONLOGON', '/F'];
    if (isAdmin) args.push('/RL', 'HIGHEST');
    const r = await runSchtasks(args);
    if (r.code !== 0) {
      warnings.push(`Ao ligar: ${r.stderr || r.stdout || 'Falha ao registrar tarefa no Windows.'}`);
    }
  } else {
    await runSchtasks(['/Delete', '/TN', TASK_LOGON, '/F']);
  }

  // 2. Tarefa semanal (ou intervalo configurado em dias)
  if (config.weekly?.enabled) {
    const intervalDays = Math.max(1, Math.min(30, Number(config.weekly.intervalDays) || 7));
    const cmd = `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "${runnerPath}" -Mode weekly`;
    const args = ['/Create', '/TN', TASK_WEEKLY, '/TR', cmd, '/SC', 'DAILY', '/MO', String(intervalDays), '/ST', '12:00', '/F'];
    if (isAdmin) args.push('/RL', 'HIGHEST');
    const r = await runSchtasks(args);
    if (r.code !== 0) {
      warnings.push(`Periódica: ${r.stderr || r.stdout || 'Falha ao registrar tarefa no Windows.'}`);
    }
  } else {
    await runSchtasks(['/Delete', '/TN', TASK_WEEKLY, '/F']);
  }

  const tasks = await getTasksStatus();
  return {
    ok: warnings.length === 0,
    isAdmin,
    warnings,
    tasks,
  };
}

function getCombinedLogs(userDataDir, historyStore) {
  const appLogs = historyStore.getScheduleLogs();
  let bgLogs = [];
  try {
    const runsFile = path.join(userDataDir, 'safehub-schedule-runs.json');
    if (fs.existsSync(runsFile)) {
      const parsed = JSON.parse(fs.readFileSync(runsFile, 'utf8').replace(/^\uFEFF/, ''));
      bgLogs = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
    }
  } catch {}

  const merged = [...appLogs, ...bgLogs].sort((a, b) => {
    return new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime();
  });
  return merged.slice(0, 30);
}

function getDueRoutines(userDataDir, historyStore) {
  const cfg = historyStore.getScheduleConfig();
  if (!cfg.runOnAppOpen) return [];
  const logs = getCombinedLogs(userDataDir, historyStore);
  const now = Date.now();
  const due = [];

  function latestTimestampFor(routine) {
    const cfgTs = routine === 'logon' ? cfg.onLogon?.lastRunAt : cfg.weekly?.lastRunAt;
    const logMatch = logs.find((l) => l.routine === routine);
    const t1 = cfgTs ? new Date(cfgTs).getTime() : 0;
    const t2 = logMatch?.timestamp ? new Date(logMatch.timestamp).getTime() : 0;
    return Math.max(t1, t2);
  }

  if (cfg.onLogon?.enabled) {
    const last = latestTimestampFor('logon');
    // Se não rodou nas últimas 8 horas
    if (!last || (now - last) > 8 * 3600 * 1000) {
      due.push({ routine: 'logon', label: 'Rotina Rápida (Ao Ligar)' });
    }
  }

  if (cfg.weekly?.enabled) {
    const last = latestTimestampFor('weekly');
    const days = Math.max(1, Number(cfg.weekly.intervalDays) || 7);
    if (!last || (now - last) >= days * 24 * 3600 * 1000) {
      due.push({ routine: 'weekly', label: `Verificação Completa (a cada ${days} dias)` });
    }
  }

  return due;
}

async function runRoutineNow(routine, historyStore, onLine = () => {}, onSpawn = null) {
  const cfg = historyStore.getScheduleConfig();
  const stepsDone = [];
  let freedBytes = 0;

  if (routine === 'logon') {
    const opt = cfg.onLogon || {};
    if (opt.cleanTemp) {
      onLine('--- [1/3] Limpando temporários e miniaturas ---', 'info');
      const res = await cleanerService.runCleanTargets(['user_temp', 'windows_temp', 'thumbnails'], (p) => {
        if (p?.targetName) onLine(`Limpando ${p.targetName}...`, 'stdout');
      });
      freedBytes += Number(res?.totalFreedBytes || 0);
      stepsDone.push('Limpeza rápida de temporários');
      onLine(`Limpeza concluída: ${Math.round(freedBytes / (1024 * 1024) * 10) / 10} MB liberados.`, 'info');
    }
    if (opt.dismCheckHealth) {
      onLine('--- [2/3] Verificando integridade rápida (DISM CheckHealth) ---', 'info');
      await cleanerService.runRepairTool('dism_check', onLine, onSpawn);
      stepsDone.push('DISM CheckHealth');
    }
    if (opt.quickMalwareScan) {
      onLine('--- [3/3] Executando verificação rápida de ameaças (Microsoft Defender) ---', 'info');
      await cleanerService.runMalwareScan({ mode: 'quick' }, onLine, onSpawn);
      stepsDone.push('Defender Verificação Rápida');
    }
    cfg.onLogon.lastRunAt = new Date().toISOString();
  } else {
    const opt = cfg.weekly || {};
    if (opt.deepClean) {
      onLine('--- [1/4] Limpeza completa de temporários e caches ---', 'info');
      const res = await cleanerService.runCleanTargets(
        ['user_temp', 'windows_temp', 'windows_update_cache', 'crash_dumps', 'thumbnails'],
        (p) => {
          if (p?.targetName) onLine(`Limpando ${p.targetName}...`, 'stdout');
        }
      );
      freedBytes += Number(res?.totalFreedBytes || 0);
      stepsDone.push('Limpeza completa de temporários e caches');
      onLine(`Limpeza concluída: ${Math.round(freedBytes / (1024 * 1024) * 10) / 10} MB liberados.`, 'info');
    }
    if (opt.sfcAndDismScan) {
      onLine('--- [2/4] Verificando imagem do Windows (DISM ScanHealth) ---', 'info');
      await cleanerService.runRepairTool('dism_scan', onLine, onSpawn);
      onLine('--- [3/4] Verificando arquivos protegidos (SFC /scannow) ---', 'info');
      await cleanerService.runRepairTool('sfc', onLine, onSpawn);
      stepsDone.push('DISM ScanHealth + SFC /scannow');
    }
    if (opt.fullMalwareScan) {
      onLine('--- [4/4] Executando varredura completa do Microsoft Defender ---', 'info');
      await cleanerService.runMalwareScan({ mode: 'full' }, onLine, onSpawn);
      stepsDone.push('Defender Verificação Completa');
    }
    if (opt.healthSnapshot) {
      try {
        const snap = await healthService.collectHealthSnapshot();
        if (snap) historyStore.addHealthSnapshot(snap);
        stepsDone.push('Snapshot de Saúde salvo');
      } catch {}
    }
    cfg.weekly.lastRunAt = new Date().toISOString();
  }

  historyStore.saveScheduleConfig(cfg);
  historyStore.addScheduleLog({
    routine,
    source: 'Execução pelo SafeHub',
    freedBytes,
    steps: stepsDone,
    status: 'ok',
  });

  return { ok: true, freedBytes, steps: stepsDone };
}

module.exports = {
  getTasksStatus,
  syncWindowsTasks,
  getCombinedLogs,
  getDueRoutines,
  runRoutineNow,
};
