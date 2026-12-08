const os = require('os');
const fs = require('fs');
const { spawn } = require('child_process');
const { runPsJson } = require('./powershell');
const { launchTool } = require('./launchTool');

const POWER_PLANS_SCRIPT = `
  $activeOutput = powercfg /getactivescheme
  if ($LASTEXITCODE -ne 0) { throw 'Não foi possível consultar o plano ativo.' }
  $active = [regex]::Match("$activeOutput", '[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}').Value.ToLower()
  $lines = powercfg /list
  if ($LASTEXITCODE -ne 0) { throw 'Não foi possível listar os planos de energia.' }
  $plans = @($lines | ForEach-Object {
    if ($_ -match '([0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})\\s+\\((.*)\\)') {
      $id = $Matches[1].ToLower()
      [PSCustomObject]@{ guid = $id; name = $Matches[2]; active = ($id -eq $active) }
    }
  })
`;

let previousCpu = null;
let hardwareCache = null;
let hardwareCheckedAt = 0;
let hardwarePending = null;
function getNodeCpuLoadEstimate() {
  const cpus = os.cpus() || [];
  let idle = 0;
  let total = 0;
  for (const c of cpus) {
    const t = c.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.irq + t.idle;
  }
  const deltaTotal = previousCpu ? total - previousCpu.total : 0;
  const deltaIdle = previousCpu ? idle - previousCpu.idle : 0;
  const load = previousCpu && previousCpu.cores === cpus.length && deltaTotal > 0 && deltaIdle >= 0
    ? Math.max(0, Math.min(100, Math.round((1 - deltaIdle / deltaTotal) * 100))) : null;
  previousCpu = { total, idle, cores: cpus.length };
  return {
    name: cpus[0]?.model?.trim() || 'Processador',
    cores: cpus.length,
    speedMhz: cpus[0]?.speed || 0,
    avgLoadPct: load,
  };
}

function detectInstalledOcTools() {
  const candidates = [
    { name: 'MSI Afterburner', path: 'C:\\Program Files (x86)\\MSI Afterburner\\MSIAfterburner.exe' },
    { name: 'Intel XTU', path: 'C:\\Program Files\\Intel\\Intel(R) Extreme Tuning Utility\\Client\\XtuUiLauncher.exe' },
    { name: 'AMD Ryzen Master', path: 'C:\\Program Files\\AMD\\RyzenMaster\\bin\\AMD Ryzen Master.exe' },
    { name: 'CPU-Z', path: 'C:\\Program Files\\CPUID\\CPU-Z\\cpuz.exe' },
    { name: 'HWiNFO64', path: 'C:\\Program Files\\HWiNFO64\\HWiNFO64.EXE' },
  ];
  return candidates.map((c) => ({
    name: c.name,
    path: c.path,
    installed: fs.existsSync(c.path),
  }));
}

getNodeCpuLoadEstimate(); // Establish an interval baseline; never display lifetime averages.

async function getHealthSnapshot() {

  const script = `
    $ErrorActionPreference = 'SilentlyContinue'

    $cimOk = $false
    try {
      $probe = Get-CimInstance Win32_ComputerSystem -OperationTimeoutSec 3 -ErrorAction Stop
      if ($probe) { $cimOk = $true }
    } catch {}

    # 1. CPU & Clock / Perf Counter
    $cpuName = $null; $cores = 0; $threads = 0; $maxMhz = 0; $curMhz = 0; $loadPct = $null; $perfPct = $null
    if ($cimOk) {
      $c = Get-CimInstance Win32_Processor -OperationTimeoutSec 3 | Select-Object -First 1
      if ($c) {
        $cpuName = ($c.Name -replace '\\s+', ' ').Trim()
        $cores = [int]$c.NumberOfCores
        $threads = [int]$c.NumberOfLogicalProcessors
        $maxMhz = [int]$c.MaxClockSpeed
        $curMhz = [int]$c.CurrentClockSpeed
        $loadPct = if ($null -ne $c.LoadPercentage) { [int]$c.LoadPercentage } else { $null }
      }
      $perf = Get-CimInstance Win32_PerfFormattedData_Counters_ProcessorInformation -OperationTimeoutSec 3 |
        Where-Object { $_.Name -eq '_Total' } | Select-Object -First 1
      if ($perf) {
        if ($null -ne $perf.PercentProcessorPerformance) {
          $perfPct = [int]$perf.PercentProcessorPerformance
        }
        if ($null -eq $loadPct -and $null -ne $perf.PercentProcessorTime) {
          $loadPct = [int]$perf.PercentProcessorTime
        }
      }
    }
    if (-not $cpuName) {
      $cpuReg = Get-ItemProperty 'HKLM:\\HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0'
      if ($cpuReg) {
        $cpuName = ($cpuReg.ProcessorNameString -replace '\\s+', ' ').Trim()
        $maxMhz = [int]$cpuReg.'~MHz'
        $curMhz = [int]$cpuReg.'~MHz'
      }
    }

    # Estimate real effective clock if % Processor Performance counter is available (Turbo / OC!)
    $effectiveMhz = $curMhz
    if ($maxMhz -gt 0 -and $perfPct -gt 0) {
      $effectiveMhz = [math]::Round($maxMhz * ($perfPct / 100.0))
    }

    # Temperature via ACPI ThermalZone (many laptops/boards expose Kelvin*10)
    $cpuTempC = $null
    if ($cimOk) {
      try {
        $tz = Get-CimInstance -Namespace root\\wmi -ClassName MSAcpi_ThermalZoneTemperature -OperationTimeoutSec 2 -ErrorAction Stop | Select-Object -First 1
        if ($tz -and $tz.CurrentTemperature -gt 2000) {
          $cpuTempC = [math]::Round(($tz.CurrentTemperature / 10.0) - 273.15, 1)
        }
      } catch {}
      if ($null -eq $cpuTempC) {
        try {
          $tz2 = Get-CimInstance Win32_PerfFormattedData_Counters_ThermalZoneInformation -OperationTimeoutSec 2 -ErrorAction Stop | Select-Object -First 1
          if ($tz2 -and $tz2.Temperature -gt 200) {
            $cpuTempC = [math]::Round($tz2.Temperature - 273.15, 1)
          }
        } catch {}
      }
    }

    $plans = @()
    try { ${POWER_PLANS_SCRIPT} } catch { $plans = @() }
    # Active Power Plan
    $powerScheme = ''
    try {
      $pOut = powercfg /getactivescheme 2>$null
      if ($pOut) { $powerScheme = "$pOut".Trim() }
    } catch {}

    # 2. RAM & XMP/Speed check
    $sticks = @()
    $osMem = $null
    if ($cimOk) {
      $osMem = Get-CimInstance Win32_OperatingSystem -OperationTimeoutSec 3
      $sticks = @(Get-CimInstance Win32_PhysicalMemory -OperationTimeoutSec 3 | ForEach-Object {
        [PSCustomObject]@{
          slot = $_.DeviceLocator
          capacityBytes = [int64]$_.Capacity
          ratedSpeed = [int]$_.Speed
          configuredSpeed = [int]$_.ConfiguredClockSpeed
        }
      })
    }

    # 3. Physical Disks SMART & Reliability
    $disks = @()
    if ($cimOk) {
      foreach ($pd in @(Get-PhysicalDisk)) {
        $rel = $null
        try { $rel = $pd | Get-StorageReliabilityCounter } catch {}
        $disks += [PSCustomObject]@{
          friendlyName = $pd.FriendlyName
          mediaType = "$($pd.MediaType)"
          busType = "$($pd.BusType)"
          sizeBytes = [int64]$pd.Size
          healthStatus = "$($pd.HealthStatus)"
          operationalStatus = "$($pd.OperationalStatus)"
          temperatureC = if ($rel -and $null -ne $rel.Temperature) { [int]$rel.Temperature } else { $null }
          wearPercent = if ($rel -and $null -ne $rel.Wear) { [int]$rel.Wear } else { $null }
          powerOnHours = if ($rel -and $null -ne $rel.PowerOnHours) { [int]$rel.PowerOnHours } else { $null }
          readErrors = if ($rel -and $null -ne $rel.ReadErrorsTotal) { [int64]$rel.ReadErrorsTotal } else { $null }
          writeErrors = if ($rel -and $null -ne $rel.WriteErrorsTotal) { [int64]$rel.WriteErrorsTotal } else { $null }
        }
      }
    }

    [PSCustomObject]@{
      cimAvailable = $cimOk
      powerPlans = $plans
      cpu = [PSCustomObject]@{
        name = $cpuName
        cores = $cores
        threads = $threads
        baseClockMhz = $maxMhz
        currentClockMhz = $effectiveMhz
        perfPercent = $perfPct
        loadPercent = $loadPct
        temperatureC = $cpuTempC
        powerScheme = $powerScheme
      }
      ram = [PSCustomObject]@{
        totalBytes = if ($probe -and $probe.TotalPhysicalMemory) { [int64]$probe.TotalPhysicalMemory } else { $null }
        freeBytes = if ($osMem -and $osMem.FreePhysicalMemory) { ([int64]$osMem.FreePhysicalMemory) * 1024 } else { $null }
        commitTotalKB = if ($osMem -and $osMem.TotalVirtualMemorySize) { [int64]$osMem.TotalVirtualMemorySize } else { $null }
        commitFreeKB = if ($osMem -and $osMem.FreeVirtualMemory) { [int64]$osMem.FreeVirtualMemory } else { $null }
        sticks = $sticks
      }
      disks = $disks
    } | ConvertTo-Json -Depth 5 -Compress
  `;

  if (!hardwarePending && Date.now() - hardwareCheckedAt >= (hardwareCache ? 30000 : 5000)) {
    hardwarePending = runPsJson(script, { timeoutMs: 25000 }).catch(() => null).then(value => {
      hardwareCache = value;
      hardwareCheckedAt = Date.now();
      return value;
    }).finally(() => { hardwarePending = null; });
  }
  // Keep CPU/RAM responsive while a slow sensor refresh runs in the background.
  const ps = hardwareCache || (hardwarePending ? await hardwarePending : null);
  const nodeCpu = getNodeCpuLoadEstimate();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();

  const cpuBase = ps?.cpu?.baseClockMhz || nodeCpu.speedMhz || 0;
  const cpuCur = ps?.cpu?.currentClockMhz || nodeCpu.speedMhz || 0;
  const ratio = cpuBase > 0 ? cpuCur / cpuBase : 1;

  let clockStatus = 'Nominal';
  if (ratio > 1.04) clockStatus = 'Frequência acima da referência';
  else if (ratio < 0.72 && cpuCur > 0) clockStatus = 'Economia / Baixa Carga';

  const powerRaw = ps?.cpu?.powerScheme || '';
  let powerMode = 'Desconhecido';
  if (/381b4222-f694-41f0-9685-ff5bb260df2e/i.test(powerRaw)) powerMode = 'Equilibrado';
  else if (/8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c/i.test(powerRaw)) powerMode = 'Alto Desempenho';
  else if (/a1841308-3541-4fab-bc81-f71556f20b4a/i.test(powerRaw)) powerMode = 'Economia de Energia';
  else if (/e9a42b02-d5df-448d-aa00-03f14749eb61/i.test(powerRaw)) powerMode = 'Desempenho Máximo';
  else if (powerRaw) {
    const m = powerRaw.match(/\(([^)]+)\)\s*$/);
    if (m) powerMode = m[1];
  }

  const ramTotal = totalMem;
  const ramFree = Math.min(ramTotal, Math.max(0, freeMem));
  const ramUsed = Math.max(0, ramTotal - ramFree);
  const ramPct = ramTotal > 0 ? Math.round((ramUsed / ramTotal) * 100) : 0;

  const sticks = ps?.ram?.sticks || [];
  let xmpStatus = 'Sem leitura de módulos';
  let maxRated = 0;
  let minConfigured = 0;
  if (sticks.length > 0) {
    maxRated = Math.max(...sticks.map((s) => s.ratedSpeed || 0));
    const configuredVals = sticks.map((s) => s.configuredSpeed || s.ratedSpeed || 0).filter((v) => v > 0);
    minConfigured = configuredVals.length ? Math.min(...configuredVals) : 0;
    if (minConfigured > 0 && maxRated > 0) {
      if (minConfigured >= maxRated) xmpStatus = `Velocidade informada: ${minConfigured} MT/s (XMP não confirmado)`;
      else xmpStatus = `Velocidade informada: ${minConfigured} de ${maxRated} MT/s (XMP não confirmado)`;
    }
  }

  const disks = (ps?.disks || []).map((d) => {
    let score = 100;
    if (d.healthStatus !== 'Healthy') score -= 45;
    if (d.wearPercent !== null) score -= Math.min(50, Math.round(d.wearPercent * 0.6));
    if (d.readErrors > 0 || d.writeErrors > 0) score -= 20;
    if (d.temperatureC !== null && d.temperatureC >= 65) score -= 15;
    score = Math.max(5, Math.min(100, score));
    const scoreLabel = score >= 85 ? 'Excelente' : score >= 60 ? 'Atenção' : 'Crítico';
    return { ...d, score, scoreLabel };
  });

  return {
    timestamp: new Date().toISOString(),
    cimAvailable: Boolean(ps?.cimAvailable),
    powerPlans: Array.isArray(ps?.powerPlans) ? ps.powerPlans : [],
    hardwareTimestamp: hardwareCache ? new Date(hardwareCheckedAt).toISOString() : null,
    cpu: {
      name: ps?.cpu?.name || nodeCpu.name,
      cores: ps?.cpu?.cores || nodeCpu.cores,
      threads: ps?.cpu?.threads || nodeCpu.cores,
      baseClockMhz: cpuBase,
      currentClockMhz: cpuCur,
      perfPercent: ps?.cpu?.perfPercent ?? null,
      loadPercent: nodeCpu.avgLoadPct,
      temperatureC: ps?.cpu?.temperatureC ?? null,
      clockStatus,
      powerMode,
    },
    ram: {
      totalBytes: ramTotal,
      usedBytes: ramUsed,
      freeBytes: ramFree,
      usagePercent: ramPct,
      configuredSpeedMhz: minConfigured,
      ratedSpeedMhz: maxRated,
      xmpStatus,
      sticksCount: sticks.length,
    },
    disks,
    ocTools: detectInstalledOcTools(),
  };
}

async function getHardwareEventHistory() {
  const script = `
    $ErrorActionPreference = 'SilentlyContinue'
    $since = (Get-Date).AddDays(-30)
    $events = @()
    try {
      $filter = @{
        LogName = 'System'
        StartTime = $since
        Level = 1,2,3
      }
      $raw = Get-WinEvent -FilterHashtable $filter -MaxEvents 250 -ErrorAction Stop | Where-Object {
        $_.ProviderName -in @('Disk','ntfs','Ntfs','storahci','stornvme','WHEA-Logger','Microsoft-Windows-Kernel-Power','BugCheck','nvlddmkm','amdkmdag','volmgr')
      } | Select-Object -First 25

      foreach ($ev in $raw) {
        $events += [PSCustomObject]@{
          time = $ev.TimeCreated.ToString('yyyy-MM-dd HH:mm')
          provider = $ev.ProviderName
          id = $ev.Id
          level = "$($ev.LevelDisplayName)"
          message = if ($ev.Message) { ($ev.Message -replace '\\s+', ' ').Trim().Substring(0, [math]::Min(180, ($ev.Message -replace '\\s+', ' ').Trim().Length)) } else { 'Sem detalhes' }
        }
      }
    } catch {}

    ConvertTo-Json -InputObject $events -Depth 3 -Compress
  `;

  try {
    const res = await runPsJson(script, { timeoutMs: 15000 });
    return Array.isArray(res) ? res : res ? [res] : [];
  } catch {
    return [];
  }
}

async function setPowerPlan(mode) {
  if (hardwarePending) await hardwarePending;
  const aliases = {
    balanced: '381b4222-f694-41f0-9685-ff5bb260df2e',
    high_performance: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c',
    power_saver: 'a1841308-3541-4fab-bc81-f71556f20b4a',
    ultimate_performance: 'e9a42b02-d5df-448d-aa00-03f14749eb61',
  };
  const guid = aliases[mode] || mode;
  if (typeof guid !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(guid)) throw new Error('Plano de energia inválido.');
  const result = await runPsJson(`
    $ErrorActionPreference = 'Stop'
    ${POWER_PLANS_SCRIPT}
    $guid = '${guid.toLowerCase()}'
    if (-not ($plans | Where-Object { $_.guid -eq $guid })) { throw 'Este plano não está disponível neste computador.' }
    powercfg /setactive $guid | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'O Windows não permitiu alterar o plano de energia.' }
    $confirmed = powercfg /getactivescheme
    if ($LASTEXITCODE -ne 0 -or "$confirmed" -notmatch $guid) { throw 'Não foi possível confirmar a alteração do plano.' }
    [PSCustomObject]@{ ok = $true; guid = $guid } | ConvertTo-Json -Compress
  `, { timeoutMs: 10000 });
  if (!result?.ok || result.guid?.toLowerCase() !== guid.toLowerCase()) throw new Error('O Windows não confirmou o plano solicitado.');
  hardwareCache = null;
  hardwareCheckedAt = 0;
  return result;
}
function launchMemoryDiagnostic() {
  return launchTool('mdsched.exe');
}

function launchExternalTool(exePath) {
  if (!exePath || !fs.existsSync(exePath)) {
    throw new Error('Ferramenta não encontrada neste caminho.');
  }
  return launchTool(exePath);
}

module.exports = {
  getHealthSnapshot,
  getHardwareEventHistory,
  setPowerPlan,
  launchMemoryDiagnostic,
  launchExternalTool,
};

