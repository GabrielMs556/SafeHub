const dns = require('dns');
const net = require('net');
const os = require('os');
const { runPsJson, runPs } = require('./powershell');

function tcpProbe(host, port, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (ok) => {
      if (!done) {
        done = true;
        try { socket.destroy(); } catch {}
        resolve(ok);
      }
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, host);
  });
}

function dnsProbe(hostname = 'www.microsoft.com') {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 2500);
    dns.lookup(hostname, (err) => {
      clearTimeout(timer);
      resolve(!err);
    });
  });
}

const VIRTUAL_OR_VPN_REGEX = /(tailscale|wireguard|zerotier|openvpn|wintun|tap-windows|nordlynx|proton|mullvad|hamachi|radmin|vpn|virtualbox|vmware|hyper-v|vethernet|wsl|bluetooth|teredo|isatap|loopback|miniport|kernel debug)/i;

function isUsableIp(addr, family) {
  if (!addr) return false;
  if (family === 'IPv4') {
    return !addr.startsWith('169.254.') && !addr.startsWith('127.');
  }
  if (family === 'IPv6') {
    return !addr.toLowerCase().startsWith('fe80:') && addr !== '::1';
  }
  return false;
}

async function getPhysicalAdapters() {
  const script = `
    $ErrorActionPreference = 'SilentlyContinue'

    # 1. Try Windows Connection Profiles (gives network name for Ethernet & Wi-Fi)
    $profileMap = @{}
    try {
      Get-NetConnectionProfile -ErrorAction Stop | ForEach-Object {
        if ($_.InterfaceAlias) {
          $profileMap[$_.InterfaceAlias] = [PSCustomObject]@{
            name = $_.Name
            ipv4Connectivity = "$($_.IPv4Connectivity)"
            ipv6Connectivity = "$($_.IPv6Connectivity)"
          }
        }
      }
    } catch {}

    # 2. Try netsh wlan show interfaces (gives exact Wi-Fi SSID per interface name)
    $wifiSsidMap = @{}
    try {
      $wlanOut = netsh wlan show interfaces 2>$null
      if ($LASTEXITCODE -eq 0 -and $wlanOut) {
        $curName = $null
        $curSsid = $null
        $curConnected = $false
        foreach ($rawLine in $wlanOut) {
          $line = "$rawLine".Trim()
          if ($line -match '^(?:Nome|Name|Nome da interface|Interface name)\\s*:\\s*(.+)$') {
            if ($curName -and $curConnected -and $curSsid) {
              $wifiSsidMap[$curName] = $curSsid
            }
            $curName = $Matches[1].Trim()
            $curSsid = $null
            $curConnected = $false
          } elseif ($line -match '^(?:Estado|State)\\s*:\\s*(.+)$') {
            $st = $Matches[1].Trim()
            $curConnected = ($st -match '^(?:conectado|connected)$')
          } elseif ($line -match '^SSID\\s*:\\s*(.+)$') {
            $curSsid = $Matches[1].Trim()
          }
        }
        if ($curName -and $curConnected -and $curSsid) {
          $wifiSsidMap[$curName] = $curSsid
        }
      }
    } catch {}

    # 3. Physical active interfaces via .NET NetworkInterface
    $list = @([System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object {
      $_.OperationalStatus -eq 'Up' -and
      $_.NetworkInterfaceType -ne 'Loopback' -and
      $_.NetworkInterfaceType -ne 'Tunnel' -and
      $_.NetworkInterfaceType -ne 'Ppp'
    } | ForEach-Object {
      $props = $_.GetIPProperties()
      $unicast = @($props.UnicastAddresses | ForEach-Object {
        [PSCustomObject]@{
          address = $_.Address.IPAddressToString
          family = if ($_.Address.AddressFamily -eq 'InterNetwork') { 'IPv4' } else { 'IPv6' }
        }
      })
      $gateways = @($props.GatewayAddresses | ForEach-Object { $_.Address.IPAddressToString })
      $prof = if ($profileMap.ContainsKey($_.Name)) { $profileMap[$_.Name] } else { $null }
      $ssid = if ($wifiSsidMap.ContainsKey($_.Name)) { $wifiSsidMap[$_.Name] } else { $null }
      [PSCustomObject]@{
        name = $_.Name
        description = $_.Description
        type = "$($_.NetworkInterfaceType)"
        speedMbps = [math]::Round($_.Speed / 1000000)
        gateways = $gateways
        addresses = $unicast
        profileName = if ($prof) { $prof.name } else { $null }
        ipv4Connectivity = if ($prof) { $prof.ipv4Connectivity } else { $null }
        wifiSsid = $ssid
      }
    })
    ConvertTo-Json -InputObject $list -Depth 5 -Compress
  `;

  try {
    const raw = await runPsJson(script, { timeoutMs: 8000 });
    const items = Array.isArray(raw) ? raw : raw ? [raw] : [];

    const filtered = [];
    for (const nic of items) {
      const label = `${nic.name || ''} ${nic.description || ''}`;
      if (VIRTUAL_OR_VPN_REGEX.test(label)) continue;

      const addrs = Array.isArray(nic.addresses) ? nic.addresses : [];
      const ipv4 = addrs.find((a) => a.family === 'IPv4' && isUsableIp(a.address, 'IPv4'));
      const ipv6 = addrs.find((a) => a.family === 'IPv6' && isUsableIp(a.address, 'IPv6'));
      const chosen = ipv4 || ipv6;
      if (!chosen) continue;

      const hasGateway = Array.isArray(nic.gateways) && nic.gateways.some((g) => g && g !== '0.0.0.0' && g !== '::');
      if (!hasGateway) continue;

      const isWifi = /wireless|wi-?fi|802\.11/i.test(`${nic.type} ${label}`);
      const kindLabel = isWifi ? 'Wi-Fi' : 'Cabo RJ45';
      const networkName = isWifi
        ? (nic.wifiSsid || nic.profileName || null)
        : (nic.profileName || null);

      filtered.push({
        name: nic.name,
        description: nic.description,
        kind: isWifi ? 'wifi' : 'ethernet',
        kindLabel,
        networkName,
        displayLabel: networkName ? `${kindLabel} (${networkName})` : kindLabel,
        address: chosen.address,
        family: chosen.family,
        hasGateway,
        speedMbps: nic.speedMbps || 0,
      });
    }

    // Prioritize Cabo RJ45 over Wi-Fi when both are connected, then speed
    filtered.sort((a, b) => {
      if (a.hasGateway !== b.hasGateway) return a.hasGateway ? -1 : 1;
      if ((a.family === 'IPv4') !== (b.family === 'IPv4')) return a.family === 'IPv4' ? -1 : 1;
      if (a.kind !== b.kind) return a.kind === 'ethernet' ? -1 : 1;
      return (b.speedMbps || 0) - (a.speedMbps || 0);
    });

    return filtered;
  } catch {
    const interfaces = os.networkInterfaces();
    const fallback = [];
    for (const [name, addrs] of Object.entries(interfaces)) {
      if (!addrs || VIRTUAL_OR_VPN_REGEX.test(name)) continue;
      const ipv4 = addrs.find((a) => !a.internal && a.family === 'IPv4' && isUsableIp(a.address, 'IPv4'));
      const ipv6 = addrs.find((a) => !a.internal && a.family === 'IPv6' && isUsableIp(a.address, 'IPv6'));
      const chosen = ipv4 || ipv6;
      if (!chosen) continue;
      const isWifi = /wi-?fi|wlan|wireless/i.test(name);
      const kindLabel = isWifi ? 'Wi-Fi' : 'Cabo RJ45';
      fallback.push({
        name,
        description: name,
        kind: isWifi ? 'wifi' : 'ethernet',
        kindLabel,
        networkName: null,
        displayLabel: kindLabel,
        address: chosen.address,
        family: chosen.family,
        hasGateway: Boolean(ipv4),
        speedMbps: 0,
      });
    }
    return fallback;
  }
}

async function checkConnectivity() {
  const [activeAdapters, dnsOk, cfOk, googleOk] = await Promise.all([
    getPhysicalAdapters(),
    dnsProbe('www.microsoft.com'),
    tcpProbe('1.1.1.1', 443, 2500),
    tcpProbe('8.8.8.8', 443, 2500),
  ]);

  const hasInternet = (dnsOk && (cfOk || googleOk)) || cfOk || googleOk;

  return {
    hasInternet,
    dnsOk,
    activeAdapters,
    checkedAt: new Date().toISOString(),
  };
}

async function checkIsAdmin() {
  const script = `
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    [PSCustomObject]@{
      isAdmin = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
      user = $identity.Name
    } | ConvertTo-Json -Compress
  `;
  try {
    const res = await runPsJson(script, { timeoutMs: 8000 });
    return res || { isAdmin: false, user: os.userInfo().username };
  } catch {
    return { isAdmin: false, user: os.userInfo().username };
  }
}

async function getSystemOverview() {
  const nodeCpus = os.cpus();
  const fallback = {
    hostname: os.hostname(),
    username: os.userInfo().username,
    osCaption: `Windows (${os.release()})`,
    osVersion: os.release(),
    osBuild: os.release().split('.')[2] || '',
    architecture: os.arch(),
    manufacturer: '',
    model: '',
    cpuName: nodeCpus?.[0]?.model?.trim() || 'Processador',
    totalRamBytes: os.totalmem(),
    freeRamBytes: os.freemem(),
    driveLetter: process.env.SystemDrive || 'C:',
    driveFreeBytes: 0,
    driveUsedBytes: 0,
    uptimeHours: Math.round((os.uptime() / 3600) * 10) / 10,
    defenderRealtime: null,
    lastRestorePoint: null,
  };

  const script = `
    $ErrorActionPreference = 'SilentlyContinue'
    $cimOk = $false
    $cs = $null
    try {
      $cs = Get-CimInstance Win32_ComputerSystem -OperationTimeoutSec 3 -ErrorAction Stop
      if ($cs) { $cimOk = $true }
    } catch {}
    $os = if ($cimOk) { Get-CimInstance Win32_OperatingSystem -OperationTimeoutSec 3 } else { $null }
    $cpu = if ($cimOk) { Get-CimInstance Win32_Processor -OperationTimeoutSec 3 | Select-Object -First 1 } else { $null }
    $ntReg = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'
    $biosReg = Get-ItemProperty 'HKLM:\\HARDWARE\\DESCRIPTION\\System\\BIOS'
    $sysDrive = Get-PSDrive -Name ($env:SystemDrive.TrimEnd(':'))

    $uptimeHours = $null
    if ($os -and $os.LastBootUpTime) {
      $uptimeHours = [math]::Round(((Get-Date) - $os.LastBootUpTime).TotalHours, 1)
    }

    $defenderEnabled = $null
    try {
      $mp = Get-MpComputerStatus -ErrorAction Stop
      $defenderEnabled = [bool]$mp.RealTimeProtectionEnabled
    } catch {}

    $lastRestore = $null
    try {
      $rp = Get-ComputerRestorePoint -ErrorAction Stop | Sort-Object SequenceNumber -Descending | Select-Object -First 1
      if ($rp) {
        $lastRestore = @{
          description = $rp.Description
          creationTime = $rp.CreationTime
          sequenceNumber = $rp.SequenceNumber
        }
      }
    } catch {}

    [PSCustomObject]@{
      hostname = $env:COMPUTERNAME
      username = $env:USERNAME
      osCaption = if ($os -and $os.Caption) { $os.Caption } elseif ($ntReg.ProductName) { $ntReg.ProductName } else { $null }
      osVersion = if ($os -and $os.Version) { $os.Version } else { $null }
      osBuild = if ($os -and $os.BuildNumber) { $os.BuildNumber } elseif ($ntReg.CurrentBuildNumber) { $ntReg.CurrentBuildNumber } else { $null }
      architecture = if ($os -and $os.OSArchitecture) { $os.OSArchitecture } else { $env:PROCESSOR_ARCHITECTURE }
      manufacturer = if ($cs -and $cs.Manufacturer) { $cs.Manufacturer } elseif ($biosReg.SystemManufacturer) { $biosReg.SystemManufacturer } else { '' }
      model = if ($cs -and $cs.Model) { $cs.Model } elseif ($biosReg.SystemProductName) { $biosReg.SystemProductName } else { '' }
      cpuName = if ($cpu -and $cpu.Name) { ($cpu.Name -replace '\\s+', ' ').Trim() } else { $null }
      totalRamBytes = if ($cs -and $cs.TotalPhysicalMemory) { [int64]$cs.TotalPhysicalMemory } else { $null }
      freeRamBytes = if ($os -and $os.FreePhysicalMemory) { ([int64]$os.FreePhysicalMemory) * 1024 } else { $null }
      driveLetter = $env:SystemDrive
      driveFreeBytes = if ($sysDrive) { [int64]$sysDrive.Free } else { 0 }
      driveUsedBytes = if ($sysDrive) { [int64]$sysDrive.Used } else { 0 }
      uptimeHours = $uptimeHours
      defenderRealtime = $defenderEnabled
      lastRestorePoint = $lastRestore
    } | ConvertTo-Json -Depth 4 -Compress
  `;

  try {
    const ps = await runPsJson(script, { timeoutMs: 20000 });
    if (!ps) return fallback;
    return {
      ...fallback,
      ...Object.fromEntries(Object.entries(ps).filter(([, v]) => v !== null && v !== undefined && v !== '')),
    };
  } catch {
    return fallback;
  }
}

async function relaunchElevated(appPath, isPackaged, execPath) {
  const path = require('path');
  const targetExe = (isPackaged && process.env.PORTABLE_EXECUTABLE_FILE)
    ? process.env.PORTABLE_EXECUTABLE_FILE
    : execPath;
  const workDir = isPackaged ? path.dirname(targetExe) : appPath;
  const escapedExec = targetExe.replace(/'/g, "''");
  const escapedDir = workDir.replace(/'/g, "''");
  const escapedApp = appPath.replace(/'/g, "''").replace(/"/g, '\\"');
  const script = isPackaged
    ? `Start-Process -FilePath '${escapedExec}' -WorkingDirectory '${escapedDir}' -Verb RunAs`
    : `Start-Process -FilePath '${escapedExec}' -ArgumentList '"${escapedApp}"' -WorkingDirectory '${escapedDir}' -Verb RunAs`;
  const res = await runPs(`
    $ErrorActionPreference = 'Stop'
    try { ${script} -ErrorAction Stop | Out-Null }
    catch { Write-Error $_; exit 1 }
  `, { timeoutMs: 0 });
  if (res.code !== 0) {
    throw new Error(res.stderr || 'Elevação cancelada ou recusada no UAC.');
  }
  return true;
}

module.exports = {
  checkConnectivity,
  checkIsAdmin,
  getSystemOverview,
  relaunchElevated,
};
