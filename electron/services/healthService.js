const os = require('os');
const fs = require('fs');
const { spawn } = require('child_process');
const { runPsJson, runPs } = require('./powershell');

function getNodeCpuLoadEstimate() {
  const cpus = os.cpus() || [];
  let idle = 0;
  let total = 0;
  for (const c of cpus) {
    const t = c.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.irq + t.idle;
  }
  return {
    name: cpus[0]?.model?.trim() || 'Processador',
    cores: cpus.length,
    speedMhz: cpus[0]?.speed || 0,
    avgLoadPct: total > 0 ? Math.round(((total - idle) / total) * 100) : 0,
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

async function getHealthSnapshot() {
  const nodeCpu = getNodeCpuLoadEstimate();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();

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

  const ps = await runPsJson(script, { timeoutMs: 25000 }).catch(() => null);

  const cpuBase = ps?.cpu?.baseClockMhz || nodeCpu.speedMhz || 0;
  const cpuCur = ps?.cpu?.currentClockMhz || nodeCpu.speedMhz || 0;
  const ratio = cpuBase > 0 ? cpuCur / cpuBase : 1;

  let clockStatus = 'Nominal';
  if (ratio > 1.04) clockStatus = 'Turbo / Overclock Ativo';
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

  const ramTotal = ps?.ram?.totalBytes || totalMem;
  const ramFree = ps?.ram?.freeBytes ?? freeMem;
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
      if (minConfigured >= maxRated) xmpStatus = `Velocidade Máxima / XMP (${minConfigured} MT/s)`;
      else xmpStatus = `Abaixo do nominal (${minConfigured} de ${maxRated} MT/s — checar XMP/DOCP)`;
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
    cpu: {
      name: ps?.cpu?.name || nodeCpu.name,
      cores: ps?.cpu?.cores || nodeCpu.cores,
      threads: ps?.cpu?.threads || nodeCpu.cores,
      baseClockMhz: cpuBase,
      currentClockMhz: cpuCur,
      perfPercent: ps?.cpu?.perfPercent ?? null,
      loadPercent: ps?.cpu?.loadPercent ?? nodeCpu.avgLoadPct,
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
  const map = {
    balanced: '381b4222-f694-41f0-9685-ff5bb260df2e',
    high_performance: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c',
    power_saver: 'a1841308-3541-4fab-bc81-f71556f20b4a',
  };

  if (mode === 'ultimate_performance') {
    const script = `
      $ErrorActionPreference = 'SilentlyContinue'
      $existing = (powercfg /list | Select-String 'e9a42b02-d5df-448d-aa00-03f14749eb61')
      if (-not $existing) {
        powercfg -duplicatescheme e9a42b02-d5df-448d-aa00-03f14749eb61 | Out-Null
      }
      $match = (powercfg /list | Select-String -Pattern '([0-9a-f-]{36}).*(Desempenho M|Ultimate Performance)' | Select-Object -First 1)
      $guid = if ($match) { $match.Matches[0].Groups[1].Value } else { 'e9a42b02-d5df-448d-aa00-03f14749eb61' }
      powercfg /setactive $guid
      [PSCustomObject]@{ ok = ($LASTEXITCODE -eq 0); guid = $guid } | ConvertTo-Json -Compress
    `;
    return runPsJson(script, { timeoutMs: 10000 });
  }

  const guid = map[mode];
  if (!guid) throw new Error(`Plano de energia desconhecido: ${mode}`);
  const res = await runPs(`powercfg /setactive ${guid}`, { timeoutMs: 8000 });
  if (res.code !== 0) throw new Error(res.stderr || 'Não foi possível alterar o plano de energia.');
  return { ok: true, guid };
}

function launchMemoryDiagnostic() {
  const child = spawn('mdsched.exe', [], { detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();
  return { launched: true };
}

function launchExternalTool(exePath) {
  if (!exePath || !fs.existsSync(exePath)) {
    throw new Error('Ferramenta não encontrada neste caminho.');
  }
  const child = spawn(exePath, [], { detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();
  return { launched: true };
}

module.exports = {
  getHealthSnapshot,
  getHardwareEventHistory,
  setPowerPlan,
  launchMemoryDiagnostic,
  launchExternalTool,
};

