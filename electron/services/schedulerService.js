const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const systemInfo = require('./systemInfo');
const cleanerService = require('./cleanerService');
const healthService = require('./healthService');

const TASK_LOGON = 'SafeHub_Manutencao_AoLigar';
const TASK_WEEKLY = 'SafeHub_Manutencao_Semanal';
const CUSTOM_TASK_PREFIX = 'SafeHub_Custom_';

const VALID_WEEKDAYS = new Set(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);
const JS_DAY_TO_SCHTASK = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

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

function customTaskName(id) {
  return `${CUSTOM_TASK_PREFIX}${String(id).replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

function sanitizeTime(raw) {
  const m = String(raw || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return '12:00';
  const hh = Math.max(0, Math.min(23, Number(m[1])));
  const mm = Math.max(0, Math.min(59, Number(m[2])));
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function buildRunnerScript(storageDir, config) {
  const runsJsonPath = path.join(storageDir, 'safehub-schedule-runs.json').replace(/'/g, "''");
  const customJsonPath = path.join(storageDir, 'safehub-custom-routines.json').replace(/'/g, "''");

  const logonCleanTemp = config.onLogon?.cleanTemp ? '$true' : '$false';
  const logonQuickScan = config.onLogon?.quickMalwareScan ? '$true' : '$false';
  const logonCheckHealth = config.onLogon?.dismCheckHealth ? '$true' : '$false';

  const weeklyDeepClean = config.weekly?.deepClean ? '$true' : '$false';
  const weeklySfcDism = config.weekly?.sfcAndDismScan ? '$true' : '$false';
  const weeklyFullScan = config.weekly?.fullMalwareScan ? '$true' : '$false';

  return `param(
  [ValidateSet('logon','weekly','custom')][string]$Mode = 'logon',
  [string]$RoutineId = ''
)
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$runsFile = '${runsJsonPath}'
$customFile = '${customJsonPath}'
$stepsDone = @()
$issues = @()
$freedBytes = [int64]0
$routineLabel = $Mode

function Clear-FolderSafe([string]$FolderPath) {
  if (-not $FolderPath -or -not (Test-Path -LiteralPath $FolderPath)) { return [int64]0 }
  $root = [IO.Path]::GetFullPath($FolderPath).TrimEnd('\\')
  $allowed = @($env:TEMP, (Join-Path $env:SystemRoot 'Temp')) | ForEach-Object { [IO.Path]::GetFullPath($_).TrimEnd('\\') }
  if ($root -notin $allowed) { throw 'Cleanup root not allowed' }
  if ((Get-Item -LiteralPath $root -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { return [int64]0 }
  $bytes = [int64]0; $cutoff = [DateTime]::UtcNow.AddHours(-24)
  $pending = New-Object 'System.Collections.Generic.Stack[string]'; $pending.Push($root)
  while ($pending.Count -gt 0) {
    $folder = $pending.Pop()
    Get-ChildItem -LiteralPath $folder -Force -ErrorAction SilentlyContinue | ForEach-Object {
      if (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        if ($_.PSIsContainer) { $pending.Push($_.FullName) }
        elseif ($_.LastWriteTimeUtc -lt $cutoff -and $_.CreationTimeUtc -lt $cutoff) {
          try { $size = $_.Length; Remove-Item -LiteralPath $_.FullName -Force -ErrorAction Stop; $bytes += $size } catch {}
        }
      }
    }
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

$doCleanTemp = $false
$doDeepClean = $false
$doDismCheck = $false
$doSfcDism = $false
$doQuickScan = $false
$doFullScan = $false

if ($Mode -eq 'logon') {
  $doCleanTemp = ${logonCleanTemp}
  $doDismCheck = ${logonCheckHealth}
  $doQuickScan = ${logonQuickScan}
} elseif ($Mode -eq 'weekly') {
  $doDeepClean = ${weeklyDeepClean}
  $doSfcDism = ${weeklySfcDism}
  $doFullScan = ${weeklyFullScan}
} elseif ($Mode -eq 'custom' -and $RoutineId -and (Test-Path -LiteralPath $customFile)) {
  try {
    $allCustom = Get-Content -LiteralPath $customFile -Raw -Encoding UTF8 | ConvertFrom-Json
    $match = $allCustom | Where-Object { $_.id -eq $RoutineId } | Select-Object -First 1
    if ($match) {
      $routineLabel = if ($match.name) { $match.name } else { $RoutineId }
      if ($match.actions) {
        $doCleanTemp = [bool]$match.actions.cleanTemp
        $doDeepClean = [bool]$match.actions.deepClean
        $doDismCheck = [bool]$match.actions.dismCheckHealth
        $doSfcDism = [bool]$match.actions.sfcAndDismScan
        $doQuickScan = [bool]$match.actions.quickMalwareScan
        $doFullScan = [bool]$match.actions.fullMalwareScan
      }
    }
  } catch {}
}

if ($doDeepClean) {
  $freedBytes += Clear-FolderSafe $env:TEMP
  $freedBytes += Clear-FolderSafe "$env:SystemRoot\\Temp"
  $stepsDone += 'Limpeza completa de temporários'
} elseif ($doCleanTemp) {
  $freedBytes += Clear-FolderSafe $env:TEMP
  $freedBytes += Clear-FolderSafe "$env:SystemRoot\\Temp"
  $stepsDone += 'Limpeza rápida de temporários'
}

if ($doDismCheck) {
  & dism.exe /Online /Cleanup-Image /CheckHealth | Out-Null
  if ($LASTEXITCODE -eq 0) { $stepsDone += 'DISM CheckHealth' } else { $issues += 'DISM CheckHealth retornou falha.' }
}

if ($doSfcDism) {
  & dism.exe /Online /Cleanup-Image /ScanHealth | Out-Null
  if ($LASTEXITCODE -ne 0) { $issues += 'DISM ScanHealth retornou falha.' }
  & sfc.exe /scannow | Out-Null
  if ($LASTEXITCODE -eq 0) { $stepsDone += 'SFC /scannow' } else { $issues += 'SFC retornou falha ou exige atenção.' }
}

if ($doFullScan) {
  $mp = Find-DefenderCli
  $defender = Get-MpComputerStatus -ErrorAction SilentlyContinue
  if ($mp -and $defender.AntivirusEnabled -and $defender.AMServiceEnabled) {
    & $mp -Scan -ScanType 2 | Out-Null
    if ($LASTEXITCODE -eq 0) { $stepsDone += 'Defender Verificação Completa' } else { $issues += 'Defender retornou alertas ou falha. Consulte Segurança do Windows.' }
  } else { $issues += 'Varredura não realizada: Microsoft Defender indisponível ou desativado.' }
} elseif ($doQuickScan) {
  $mp = Find-DefenderCli
  $defender = Get-MpComputerStatus -ErrorAction SilentlyContinue
  if ($mp -and $defender.AntivirusEnabled -and $defender.AMServiceEnabled) {
    & $mp -Scan -ScanType 1 | Out-Null
    if ($LASTEXITCODE -eq 0) { $stepsDone += 'Defender Verificação Rápida' } else { $issues += 'Defender retornou alertas ou falha. Consulte Segurança do Windows.' }
  } else { $issues += 'Varredura não realizada: Microsoft Defender indisponível ou desativado.' }
}

$entry = [PSCustomObject]@{
  id = ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds().ToString())
  timestamp = (Get-Date).ToString('o')
  routine = if ($Mode -eq 'custom') { "custom:$RoutineId" } else { $Mode }
  routineName = $routineLabel
  source = 'Agendador do Windows'
  freedBytes = $freedBytes
  steps = @($stepsDone) + @($issues)
  status = if ($issues.Count -eq 0) { 'ok' } else { 'warning' }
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

async function listRegisteredCustomTaskNames() {
  const res = await runSchtasks(['/Query', '/FO', 'CSV', '/NH']);
  if (res.code !== 0 || !res.stdout) return [];
  const found = [];
  for (const line of res.stdout.split(/\r?\n/)) {
    const m = line.match(/^"\\?([^"]+)"/);
    if (m && m[1].startsWith(CUSTOM_TASK_PREFIX)) {
      found.push(m[1]);
    }
  }
  return found;
}

async function getTasksStatus(config = {}) {
  const customList = Array.isArray(config.customRoutines) ? config.customRoutines : [];
  const [logon, weekly, ...customStatuses] = await Promise.all([
    queryTaskStatus(TASK_LOGON),
    queryTaskStatus(TASK_WEEKLY),
    ...customList.map((r) => queryTaskStatus(customTaskName(r.id))),
  ]);

  const customMap = {};
  customList.forEach((r, idx) => {
    customMap[r.id] = customStatuses[idx] || { registered: false };
  });

  return { logon, weekly, custom: customMap };
}

async function syncWindowsTasks(storageDir, config) {
  const routines = Array.isArray(config.customRoutines) ? config.customRoutines : [];
  const ids = new Set();
  for (const routine of routines) {
    if (!routine || typeof routine.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(routine.id) || ids.has(routine.id)) throw new Error('Identificador de rotina inválido ou duplicado.');
    ids.add(routine.id);
  }
  fs.mkdirSync(storageDir, { recursive: true });
  const runnerPath = path.join(storageDir, 'safehub-scheduled-runner.ps1');
  const customPath = path.join(storageDir, 'safehub-custom-routines.json');

  const customList = Array.isArray(config.customRoutines) ? config.customRoutines : [];
  fs.writeFileSync(customPath, JSON.stringify(customList, null, 2), 'utf8');
  fs.writeFileSync(runnerPath, `\uFEFF${buildRunnerScript(storageDir, config)}`, 'utf8');

  const adminInfo = await systemInfo.checkIsAdmin().catch(() => ({ isAdmin: false }));
  const isAdmin = Boolean(adminInfo?.isAdmin);
  const warnings = [];

  // 1. Tarefa ao ligar/login
  if (config.onLogon?.enabled) {
    const cmd = `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "${runnerPath}" -Mode logon`;
    const args = ['/Create', '/TN', TASK_LOGON, '/TR', cmd, '/SC', 'ONLOGON', '/F'];
    args.push('/RL', 'LIMITED');
    const r = await runSchtasks(args);
    if (r.code !== 0) {
      warnings.push(`Ao ligar: ${(r.stderr || r.stdout || 'Falha ao registrar no Windows').trim()}`);
    }
  } else {
    await runSchtasks(['/Delete', '/TN', TASK_LOGON, '/F']);
  }

  // 2. Tarefa semanal/periódica
  if (config.weekly?.enabled) {
    const intervalDays = Math.max(1, Math.min(90, Number(config.weekly.intervalDays) || 7));
    const cmd = `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "${runnerPath}" -Mode weekly`;
    const args = ['/Create', '/TN', TASK_WEEKLY, '/TR', cmd, '/SC', 'DAILY', '/MO', String(intervalDays), '/ST', '12:00', '/F'];
    args.push('/RL', 'LIMITED');
    const r = await runSchtasks(args);
    if (r.code !== 0) {
      warnings.push(`Periódica: ${(r.stderr || r.stdout || 'Falha ao registrar no Windows').trim()}`);
    }
  } else {
    await runSchtasks(['/Delete', '/TN', TASK_WEEKLY, '/F']);
  }

  // 3. Rotinas personalizadas (cria/atualiza as ativas e remove as desativadas ou excluídas)
  const activeTaskNames = new Set();
  for (const r of customList) {
    const tn = customTaskName(r.id);
    if (!r.enabled) {
      await runSchtasks(['/Delete', '/TN', tn, '/F']);
      continue;
    }
    activeTaskNames.add(tn);
    const cmd = `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "${runnerPath}" -Mode custom -RoutineId "${r.id}"`;
    const time = sanitizeTime(r.time);
    let args = ['/Create', '/TN', tn, '/TR', cmd];

    if (r.triggerType === 'onlogon') {
      args.push('/SC', 'ONLOGON');
    } else if (r.triggerType === 'weekdays') {
      const days = (Array.isArray(r.weekdays) ? r.weekdays : [])
        .map((d) => String(d).toUpperCase())
        .filter((d) => VALID_WEEKDAYS.has(d));
      const daysArg = days.length ? days.join(',') : 'MON,WED,FRI';
      args.push('/SC', 'WEEKLY', '/D', daysArg, '/ST', time);
    } else {
      const interval = Math.max(1, Math.min(90, Number(r.intervalDays) || 4));
      args.push('/SC', 'DAILY', '/MO', String(interval), '/ST', time);
    }

    args.push('/F');
    args.push('/RL', 'LIMITED');
    const res = await runSchtasks(args);
    if (res.code !== 0) {
      warnings.push(`${r.name || 'Personalizada'}: ${(res.stderr || res.stdout || 'Falha ao registrar no Windows').trim()}`);
    }
  }

  // Limpa tarefas antigas de rotinas que foram excluídas
  const existingCustomTasks = await listRegisteredCustomTaskNames();
  for (const tn of existingCustomTasks) {
    if (!activeTaskNames.has(tn)) {
      await runSchtasks(['/Delete', '/TN', tn, '/F']);
    }
  }

  const tasks = await getTasksStatus(config);
  return {
    ok: warnings.length === 0,
    isAdmin,
    warnings,
    tasks,
  };
}

function getCombinedLogs(storageDir, historyStore) {
  const appLogs = historyStore.getScheduleLogs();
  let bgLogs = [];
  try {
    const runsFile = path.join(storageDir, 'safehub-schedule-runs.json');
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

function isSameCalendarDay(tsMs, nowDate) {
  if (!tsMs) return false;
  const d = new Date(tsMs);
  return d.getFullYear() === nowDate.getFullYear()
    && d.getMonth() === nowDate.getMonth()
    && d.getDate() === nowDate.getDate();
}

function getDueRoutines(storageDir, historyStore) {
  const cfg = historyStore.getScheduleConfig();
  if (!cfg.runOnAppOpen) return [];
  const logs = getCombinedLogs(storageDir, historyStore);
  const nowDate = new Date();
  const now = nowDate.getTime();
  const todayCode = JS_DAY_TO_SCHTASK[nowDate.getDay()];
  const due = [];

  function latestTimestampFor(routineKey, cfgTs) {
    const logMatch = logs.find((l) => l.routine === routineKey);
    const t1 = cfgTs ? new Date(cfgTs).getTime() : 0;
    const t2 = logMatch?.timestamp ? new Date(logMatch.timestamp).getTime() : 0;
    return Math.max(t1, t2);
  }

  if (cfg.onLogon?.enabled) {
    const last = latestTimestampFor('logon', cfg.onLogon?.lastRunAt);
    if (!last || (now - last) > 8 * 3600 * 1000) {
      due.push({ routine: 'logon', label: 'Rotina Rápida (Ao Ligar)' });
    }
  }

  if (cfg.weekly?.enabled) {
    const last = latestTimestampFor('weekly', cfg.weekly?.lastRunAt);
    const days = Math.max(1, Number(cfg.weekly.intervalDays) || 7);
    if (!last || (now - last) >= days * 24 * 3600 * 1000) {
      due.push({ routine: 'weekly', label: `Verificação Completa (a cada ${days} dias)` });
    }
  }

  for (const r of cfg.customRoutines || []) {
    if (!r.enabled) continue;
    const key = `custom:${r.id}`;
    const last = latestTimestampFor(key, r.lastRunAt);
    if (r.triggerType === 'onlogon') {
      if (!last || (now - last) > 8 * 3600 * 1000) {
        due.push({ routine: key, label: r.name });
      }
    } else if (r.triggerType === 'weekdays') {
      const days = Array.isArray(r.weekdays) ? r.weekdays.map((d) => String(d).toUpperCase()) : [];
      if (days.includes(todayCode) && !isSameCalendarDay(last, nowDate)) {
        due.push({ routine: key, label: r.name });
      }
    } else {
      const interval = Math.max(1, Number(r.intervalDays) || 4);
      if (!last || (now - last) >= interval * 24 * 3600 * 1000) {
        due.push({ routine: key, label: r.name });
      }
    }
  }

  return due;
}

async function executeActions({ actions, historyStore, onLine, onSpawn }) {
  const stepsDone = [];
  let freedBytes = 0;

  async function checked(operation) {
    const result = await operation;
    if (result?.cancelled) throw new Error('Rotina interrompida pelo usuario.');
    if (result?.code !== 0) throw new Error('Uma verificacao falhou ou exige atencao (codigo ' + result?.code + '). Consulte os registros.');
    return result;
  }
  if (actions.deepClean) {
    onLine('--- Limpeza completa de temporários e caches ---', 'info');
    const res = await cleanerService.runCleanTargets(
      ['user_temp', 'windows_temp', 'explorer_thumbs', 'browser_edge', 'browser_chrome', 'browser_brave', 'browser_firefox', 'app_caches'],
      (p) => {
        if (p?.targetName) onLine(`Limpando ${p.targetName}...`, 'stdout');
      }
    );
    freedBytes += Number(res?.totalFreedBytes || 0);
    stepsDone.push('Limpeza completa de temporários e caches');
    onLine(`Limpeza concluída: ${Math.round((freedBytes / (1024 * 1024)) * 10) / 10} MB liberados.`, 'info');
  } else if (actions.cleanTemp) {
    onLine('--- Limpando temporários e miniaturas ---', 'info');
    const res = await cleanerService.runCleanTargets(['user_temp', 'windows_temp', 'explorer_thumbs'], (p) => {
      if (p?.targetName) onLine(`Limpando ${p.targetName}...`, 'stdout');
    });
    freedBytes += Number(res?.totalFreedBytes || 0);
    stepsDone.push('Limpeza rápida de temporários');
    onLine(`Limpeza concluída: ${Math.round((freedBytes / (1024 * 1024)) * 10) / 10} MB liberados.`, 'info');
  }

  if (actions.dismCheckHealth) {
    onLine('--- Verificando integridade rápida (DISM CheckHealth) ---', 'info');
    await checked(cleanerService.runRepairTool('dism_check', onLine, onSpawn));
    stepsDone.push('DISM CheckHealth');
  }

  if (actions.sfcAndDismScan) {
    onLine('--- Verificando imagem do Windows (DISM ScanHealth) ---', 'info');
    await checked(cleanerService.runRepairTool('dism_scan', onLine, onSpawn));
    onLine('--- Verificando arquivos protegidos (SFC /scannow) ---', 'info');
    await checked(cleanerService.runRepairTool('sfc_scan', onLine, onSpawn));
    stepsDone.push('DISM ScanHealth + SFC /scannow');
  }

  if (actions.fullMalwareScan) {
    onLine('--- Executando varredura completa do Microsoft Defender ---', 'info');
    await checked(cleanerService.runMalwareScan({ scanType: 'full' }, onLine, onSpawn));
    stepsDone.push('Defender Verificação Completa');
  } else if (actions.quickMalwareScan) {
    onLine('--- Executando verificação rápida de ameaças (Microsoft Defender) ---', 'info');
    await checked(cleanerService.runMalwareScan({ scanType: 'quick' }, onLine, onSpawn));
    stepsDone.push('Defender Verificação Rápida');
  }

  if (actions.healthSnapshot) {
    const snap = await healthService.getHealthSnapshot();
    if (!snap) throw new Error('Não foi possível coletar a saúde do hardware.');
    historyStore.addHealthSnapshot({ cpuLoad: snap.cpu?.loadPercent ?? null, cpuClockMhz: snap.cpu?.currentClockMhz ?? null, cpuTempC: snap.cpu?.temperatureC ?? null, ramUsagePct: snap.ram?.usagePercent ?? null, disks: snap.disks || [] });
    stepsDone.push('Snapshot de Saúde salvo');
  }

  return { freedBytes, stepsDone };
}

async function runRoutineNow(routineKey, historyStore, onLine = () => {}, onSpawn = null) {
  const cfg = historyStore.getScheduleConfig();
  let actions = {};
  let routineName = routineKey;

  if (routineKey === 'logon') {
    const opt = cfg.onLogon || {};
    actions = {
      cleanTemp: Boolean(opt.cleanTemp),
      dismCheckHealth: Boolean(opt.dismCheckHealth),
      quickMalwareScan: Boolean(opt.quickMalwareScan),
    };
    routineName = 'Rotina Rápida (Ao Ligar)';
    cfg.onLogon.lastRunAt = new Date().toISOString();
  } else if (routineKey === 'weekly') {
    const opt = cfg.weekly || {};
    actions = {
      deepClean: Boolean(opt.deepClean),
      sfcAndDismScan: Boolean(opt.sfcAndDismScan),
      fullMalwareScan: Boolean(opt.fullMalwareScan),
      healthSnapshot: Boolean(opt.healthSnapshot),
    };
    routineName = 'Verificação Completa Periódica';
    cfg.weekly.lastRunAt = new Date().toISOString();
  } else if (String(routineKey).startsWith('custom:')) {
    const id = String(routineKey).slice('custom:'.length);
    const custom = (cfg.customRoutines || []).find((r) => r.id === id);
    if (!custom) throw new Error('Rotina personalizada não encontrada.');
    actions = custom.actions || {};
    routineName = custom.name || 'Rotina Personalizada';
    custom.lastRunAt = new Date().toISOString();
  }

  if (!['logon', 'weekly'].includes(routineKey) && !String(routineKey).startsWith('custom:')) throw new Error('Rotina desconhecida.');
  let outcome;
  try { outcome = await executeActions({ actions, historyStore, onLine, onSpawn }); }
  catch (error) {
    historyStore.addScheduleLog({ routine: routineKey, routineName, source: 'Execução pelo SafeHub', status: 'error', steps: [error.message] });
    throw error;
  }
  const { freedBytes, stepsDone } = outcome;

  historyStore.saveScheduleConfig(cfg);
  historyStore.addScheduleLog({
    routine: routineKey,
    routineName,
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
