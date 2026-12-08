const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { runPsJson, streamExecutable } = require('./powershell');

const OFFICIAL_PORTALS = [
  { key: 'nvidia', match: /nvidia|ven_10de/i, name: 'NVIDIA Drivers Oficiais', url: 'https://www.nvidia.com.br/Download/index.aspx?lang=br', category: 'Placa de Vídeo' },
  { key: 'amd', match: /\b(amd|radeon|ryzen|ven_1002|ven_1022)\b|ati\s+radeon/i, name: 'AMD Drivers & Suporte', url: 'https://www.amd.com/pt/support/download/drivers.html', category: 'GPU / Processador / Chipset' },
  { key: 'intel', match: /intel|genuineintel|ven_8086/i, name: 'Intel Driver & Support Assistant', url: 'https://www.intel.com.br/content/www/br/pt/support/detect.html', category: 'Processador / Chipset / GPU / Wi-Fi' },
  { key: 'realtek', match: /realtek|ven_10ec/i, name: 'Realtek Downloads', url: 'https://www.realtek.com/Download/Index?menu_id=297', category: 'Áudio / Rede' },
  { key: 'mediatek', match: /mediatek|ven_14c3/i, name: 'MediaTek Drivers & Wi-Fi', url: 'https://www.mediatek.com/products/connectivity-and-networking/broadband-wifi', category: 'Wi-Fi / Bluetooth' },
  { key: 'acer', match: /acer/i, name: 'Acer Suporte & Drivers (BIOS/Notebook)', url: 'https://www.acer.com/br-pt/support/drivers-and-manuals', category: 'Fabricante do PC / BIOS' },
  { key: 'asus', match: /asus|asustek/i, name: 'ASUS Central de Downloads (BIOS/Placa-Mãe)', url: 'https://www.asus.com/br/support/download-center/', category: 'Fabricante / Placa-Mãe / BIOS' },
  { key: 'dell', match: /dell/i, name: 'Dell Drivers e Downloads (BIOS/PC)', url: 'https://www.dell.com/support/home/pt-br?app=drivers', category: 'Fabricante do PC / BIOS' },
  { key: 'lenovo', match: /lenovo/i, name: 'Lenovo Suporte Oficial (BIOS/PC)', url: 'https://pcsupport.lenovo.com/br/pt/', category: 'Fabricante do PC / BIOS' },
  { key: 'hp', match: /hewlett|hp\b/i, name: 'HP Software e Drivers (BIOS/PC)', url: 'https://support.hp.com/br-pt/drivers', category: 'Fabricante do PC / BIOS' },
  { key: 'msi', match: /micro-star|\bmsi\b/i, name: 'MSI Suporte & Drivers (BIOS/Placa-Mãe)', url: 'https://br.msi.com/support', category: 'Fabricante / Placa-Mãe / BIOS' },
  { key: 'gigabyte', match: /gigabyte/i, name: 'Gigabyte Suporte (BIOS/Placa-Mãe)', url: 'https://www.gigabyte.com/br/Support', category: 'Placa-Mãe / GPU / BIOS' },
  { key: 'samsung', match: /samsung/i, name: 'Samsung Suporte PC', url: 'https://www.samsung.com/br/support/', category: 'Fabricante do PC' },
];

function detectMatchingPortals({ systemManufacturer = '', extraHints = [], drivers = [] }) {
  const haystack = [
    systemManufacturer,
    ...extraHints,
    ...drivers.map((d) => `${d.manufacturer || ''} ${d.deviceName || ''} ${d.hardwareId || ''}`),
  ].join(' ');

  return OFFICIAL_PORTALS.filter((p) => p.match.test(haystack)).map(({ key, name, url, category }) => ({
    key,
    name,
    url,
    category,
  }));
}

async function scanInstalledDrivers() {
  const script = `
    $ErrorActionPreference = 'SilentlyContinue'

    $cimOk = $false
    $cs = $null
    try {
      $cs = Get-CimInstance Win32_ComputerSystem -OperationTimeoutSec 3 -ErrorAction Stop
      if ($cs) { $cimOk = $true }
    } catch {}

    $biosReg = Get-ItemProperty 'HKLM:\\HARDWARE\\DESCRIPTION\\System\\BIOS'
    $cpuReg = Get-ItemProperty 'HKLM:\\HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0'
    $sysMfg = if ($cs -and $cs.Manufacturer) { $cs.Manufacturer } elseif ($biosReg) { $biosReg.SystemManufacturer } else { '' }
    $sysModel = if ($cs -and $cs.Model) { $cs.Model } elseif ($biosReg) { $biosReg.SystemProductName } else { '' }

    # Collect brand hints directly from Windows Registry (works fast & even without CIM)
    $hints = @()
    if ($cpuReg) { $hints += "$($cpuReg.VendorIdentifier) $($cpuReg.ProcessorNameString)" }
    if ($biosReg) { $hints += "$($biosReg.BaseBoardManufacturer) $($biosReg.SystemManufacturer)" }
    foreach ($clsGuid in @(
      '{4d36e968-e325-11ce-bfc1-08002be10318}',
      '{4d36e972-e325-11ce-bfc1-08002be10318}',
      '{4d36e96c-e325-11ce-bfc1-08002be10318}'
    )) {
      Get-ChildItem "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\$clsGuid" | ForEach-Object {
        $p = Get-ItemProperty $_.PSPath
        if ($p.ProviderName -or $p.DriverDesc) {
          $hints += "$($p.ProviderName) $($p.DriverDesc) $($p.MatchingDeviceId)"
        }
      }
    }

    $problemIds = @{}
    if ($cimOk) {
      Get-CimInstance Win32_PnPEntity -OperationTimeoutSec 6 | Where-Object { $_.ConfigManagerErrorCode -ne 0 } | ForEach-Object {
        if ($_.DeviceID) {
          $problemIds[$_.DeviceID] = [int]$_.ConfigManagerErrorCode
        }
      }
    }

    $drivers = @()
    if ($cimOk) {
      $drivers = @(Get-CimInstance Win32_PnPSignedDriver -OperationTimeoutSec 20 | Where-Object {
        $_.DeviceName -and $_.DeviceClass -notin @('Volume', 'DiskDrive', 'SoftwareComponent')
      } | ForEach-Object {
        $errCode = if ($_.DeviceID -and $problemIds.ContainsKey($_.DeviceID)) { $problemIds[$_.DeviceID] } else { 0 }
        [PSCustomObject]@{
          deviceName = $_.DeviceName
          deviceClass = $_.DeviceClass
          manufacturer = $_.Manufacturer
          driverVersion = $_.DriverVersion
          driverDate = if ($_.DriverDate) { $_.DriverDate.ToString('yyyy-MM-dd') } else { $null }
          infName = $_.InfName
          hardwareId = if ($_.HardwareID) { "$($_.HardwareID)" } else { $_.DeviceID }
          deviceId = $_.DeviceID
          isSigned = [bool]$_.IsSigned
          errorCode = $errCode
        }
      })
    }

    # Include any problem devices that don't even have a signed driver installed yet!
    if ($cimOk) {
      Get-CimInstance Win32_PnPEntity -OperationTimeoutSec 6 | Where-Object { $_.ConfigManagerErrorCode -ne 0 -and $_.Name } | ForEach-Object {
        $did = $_.DeviceID
        $already = $drivers | Where-Object { $_.deviceId -eq $did } | Select-Object -First 1
        if (-not $already) {
          $drivers += [PSCustomObject]@{
            deviceName = $_.Name
            deviceClass = if ($_.PNPClass) { $_.PNPClass } else { 'Sem Driver' }
            manufacturer = $_.Manufacturer
            driverVersion = 'Não instalado'
            driverDate = $null
            infName = '-'
            hardwareId = if ($_.HardwareID) { "$($_.HardwareID | Select-Object -First 1)" } else { $did }
            deviceId = $did
            isSigned = $false
            errorCode = [int]$_.ConfigManagerErrorCode
          }
        }
      }
    }

    [PSCustomObject]@{
      cimAvailable = $cimOk
      systemManufacturer = $sysMfg
      systemModel = $sysModel
      hints = $hints
      drivers = $drivers
    } | ConvertTo-Json -Depth 4 -Compress
  `;

  const res = await runPsJson(script, { timeoutMs: 30000 });
  const drivers = Array.isArray(res?.drivers) ? res.drivers : [];

  // Deduplicate by deviceName + infName and put error devices + core classes first
  const seen = new Set();
  const deduped = [];
  for (const d of drivers) {
    const key = `${d.deviceName}|${d.infName}|${d.driverVersion}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(d);
  }

  const classPriority = { Display: 1, Net: 2, MEDIA: 3, AudioEndpoint: 4, Bluetooth: 5, USB: 6, System: 7 };
  deduped.sort((a, b) => {
    if ((a.errorCode > 0) !== (b.errorCode > 0)) return a.errorCode > 0 ? -1 : 1;
    const pa = classPriority[a.deviceClass] || 99;
    const pb = classPriority[b.deviceClass] || 99;
    if (pa !== pb) return pa - pb;
    return String(a.deviceName).localeCompare(String(b.deviceName));
  });

  return {
    cimAvailable: Boolean(res?.cimAvailable),
    systemManufacturer: res?.systemManufacturer || '',
    systemModel: res?.systemModel || '',
    drivers: deduped,
    officialPortals: detectMatchingPortals({
      systemManufacturer: res?.systemManufacturer || '',
      extraHints: Array.isArray(res?.hints) ? res.hints : [],
      drivers: deduped,
    }),
  };
}

/**
 * Queries official Windows Update Driver catalog via Microsoft.Update.Session COM API.
 */
async function searchOnlineDriverUpdates() {
  const script = `
    $ErrorActionPreference = 'Stop'
    $session = New-Object -ComObject Microsoft.Update.Session
    $searcher = $session.CreateUpdateSearcher()
    $result = $searcher.Search("IsInstalled=0 and Type='Driver'")
    $items = @()
    foreach ($u in $result.Updates) {
      $items += [PSCustomObject]@{
        updateId = $u.Identity.UpdateID
        title = $u.Title
        description = $u.Description
        driverClass = $u.DriverClass
        driverManufacturer = $u.DriverManufacturer
        driverModel = $u.DriverModel
        driverVerDate = if ($u.DriverVerDate) { $u.DriverVerDate.ToString('yyyy-MM-dd') } else { $null }
        maxSizeBytes = [int64]$u.MaxDownloadSize
        rebootRequired = [bool]$u.RebootRequired
      }
    }
    ConvertTo-Json -InputObject $items -Depth 4 -Compress
  `;
  const res = await runPsJson(script, { timeoutMs: 60000 });
  return Array.isArray(res) ? res : res ? [res] : [];
}

/**
 * Downloads and installs selected Windows Update drivers by UpdateID.
 */
async function installOnlineDriverUpdates(updateIds = [], onLine = () => {}, onSpawn = null) {
  if (!Array.isArray(updateIds) || updateIds.length === 0) {
    throw new Error('Selecione pelo menos um driver para atualizar.');
  }
  const escapedIds = updateIds.map((id) => `'${String(id).replace(/'/g, "''")}'`).join(',');
  const script = `
    $ErrorActionPreference = 'Stop'
    $targetIds = @(${escapedIds})
    Write-Output "Conectando ao Windows Update..."
    $session = New-Object -ComObject Microsoft.Update.Session
    $searcher = $session.CreateUpdateSearcher()
    $searchResult = $searcher.Search("IsInstalled=0 and Type='Driver'")
    $toInstall = New-Object -ComObject Microsoft.Update.UpdateColl
    foreach ($u in $searchResult.Updates) {
      if ($targetIds -contains $u.Identity.UpdateID) {
        $toInstall.Add($u) | Out-Null
        Write-Output "Selecionado: $($u.Title)"
      }
    }
    if ($toInstall.Count -eq 0) {
      Write-Output "Nenhuma atualização correspondente encontrada."
      exit 1
    }
    Write-Output "Baixando $($toInstall.Count) pacote(s) de driver..."
    $downloader = $session.CreateUpdateDownloader()
    $downloader.Updates = $toInstall
    $dlRes = $downloader.Download()
    if ($dlRes.ResultCode -ne 2) { Write-Output "Falha ou download parcial dos drivers (ResultCode=$($dlRes.ResultCode))."; exit 1 }
    Write-Output "Download concluído (ResultCode=$($dlRes.ResultCode)). Instalando..."
    $installer = $session.CreateUpdateInstaller()
    $installer.Updates = $toInstall
    $instRes = $installer.Install()
    Write-Output "Instalação finalizada (ResultCode=$($instRes.ResultCode), RebootRequired=$($instRes.RebootRequired))."
    if ($instRes.ResultCode -ne 2) { exit 1 }
    if ($instRes.RebootRequired) { Write-Output 'Reinicie o computador quando puder para concluir a instalação.'; exit 3010 }
  `;
  return streamExecutable('powershell.exe', script, onLine, { isPowerShell: true, onSpawn });
}

function scanOfflineDriverFolder(folderPath) {
  const results = [];
  if (!folderPath || !fs.existsSync(folderPath)) return results;

  function walk(dir, depth = 0) {
    if (depth > 6) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (ext === '.inf' || ext === '.exe' || ext === '.msi') {
          let sizeBytes = 0;
          try { sizeBytes = fs.statSync(fullPath).size; } catch {}
          results.push({
            name: entry.name,
            ext,
            kind: ext === '.inf' ? 'Pacote INF (PnPUtil)' : 'Instalador Fabricante',
            sizeBytes,
            fullPath,
            relativePath: path.relative(folderPath, fullPath),
          });
        }
      }
    }
  }

  walk(folderPath, 0);
  results.sort((a, b) => {
    if ((a.ext === '.inf') !== (b.ext === '.inf')) return a.ext === '.inf' ? -1 : 1;
    return a.relativePath.localeCompare(b.relativePath);
  });
  return results;
}

async function installOfflineDriver({ fullPath, ext }, onLine = () => {}, onSpawn = null) {
  if (!fullPath || !fs.existsSync(fullPath)) {
    throw new Error('Arquivo de driver não encontrado.');
  }
  const lower = path.extname(fullPath).toLowerCase();
  if (!['.inf', '.msi', '.exe'].includes(lower) || !fs.statSync(fullPath).isFile()) throw new Error('Selecione um driver INF ou instalador EXE/MSI válido.');
  if (lower === '.inf') {
    onLine(`Instalando pacote de driver via PnPUtil: ${fullPath}`, 'info');
    return streamExecutable('pnputil.exe', ['/add-driver', fullPath, '/install'], onLine, { onSpawn });
  }
  if (lower === '.msi') {
    onLine(`Iniciando instalador MSI: ${fullPath}`, 'info');
    return streamExecutable('msiexec.exe', ['/i', fullPath, '/norestart'], onLine, { onSpawn });
  }
  // Vendor .exe setup wizard
  onLine(`Aguardando o instalador do fabricante: ${fullPath}`, 'info');
  return streamExecutable(fullPath, [], onLine, { onSpawn });
}

async function backupAllDrivers(destFolder, onLine = () => {}, onSpawn = null) {
  if (!destFolder) throw new Error('Pasta de destino inválida.');
  fs.mkdirSync(destFolder, { recursive: true });
  onLine(`Exportando todos os drivers de terceiros para: ${destFolder}`, 'info');
  return streamExecutable('pnputil.exe', ['/export-driver', '*', destFolder], onLine, { onSpawn });
}

module.exports = {
  scanInstalledDrivers,
  searchOnlineDriverUpdates,
  installOnlineDriverUpdates,
  scanOfflineDriverFolder,
  installOfflineDriver,
  backupAllDrivers,
};

