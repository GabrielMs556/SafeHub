const os = require('os');
const { runPsJson } = require('./powershell');

const VIRTUAL_GPU_NAME_REGEX = /(ms\s*idd|idd\s*device|indirect\s*display|virtual\s*display|parsec|spacedesk|luminon|citrix|teamviewer|anydesk|vnc|mirror\s*driver|remote\s*display|rdp\s*display|dameware)/i;
const BASIC_GPU_REGEX = /(microsoft basic display|adaptador de v[íi]deo b[áa]sico)/i;

function filterAndSortGpus(gpus) {
  if (!Array.isArray(gpus)) return [];
  const physical = gpus.filter((g) => {
    const name = String(g?.name || '');
    const pnp = String(g?.pnpDeviceId || '');
    if (!name || VIRTUAL_GPU_NAME_REGEX.test(name)) return false;
    if (/^(ROOT|SWD)\\/i.test(pnp) && !/^PCI\\/i.test(pnp)) return false;
    return true;
  });

  const nonBasic = physical.filter((g) => !BASIC_GPU_REGEX.test(String(g?.name || '')));
  const finalList = nonBasic.length > 0 ? nonBasic : (physical.length > 0 ? physical : gpus);

  return finalList.sort((a, b) => (Number(b?.vramBytes) || 0) - (Number(a?.vramBytes) || 0));
}

/**
 * Queries complete installed PC hardware inventory via CIM/WMI + Registry VRAM + .NET/Node fallback.
 */
async function getFullHardwareInventory() {
  const script = `
    $ErrorActionPreference = 'SilentlyContinue'

    # Probe whether CIM is available quickly so we don't stall in restricted contexts
    $cimOk = $false
    try {
      $probe = Get-CimInstance Win32_ComputerSystem -OperationTimeoutSec 3 -ErrorAction Stop
      if ($probe) { $cimOk = $true }
    } catch {}

    # 1. CPU (CIM + Registry fallback)
    $cpus = @()
    if ($cimOk) {
      $cpus = @(Get-CimInstance Win32_Processor -OperationTimeoutSec 4 | ForEach-Object {
        [PSCustomObject]@{
          name = ($_.Name -replace '\\s+', ' ').Trim()
          manufacturer = $_.Manufacturer
          socket = $_.SocketDesignation
          cores = $_.NumberOfCores
          logicalProcessors = $_.NumberOfLogicalProcessors
          maxClockMhz = $_.MaxClockSpeed
          currentClockMhz = $_.CurrentClockSpeed
          l2CacheKB = $_.L2CacheSize
          l3CacheKB = $_.L3CacheSize
          virtualization = $_.VirtualizationFirmwareEnabled
          loadPercent = $_.LoadPercentage
        }
      })
    }
    if ($cpus.Count -eq 0) {
      $cpuReg = Get-ItemProperty 'HKLM:\\HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0'
      if ($cpuReg) {
        $cpus = @([PSCustomObject]@{
          name = ($cpuReg.ProcessorNameString -replace '\\s+', ' ').Trim()
          manufacturer = $cpuReg.VendorIdentifier
          socket = '-'
          cores = [int]$env:NUMBER_OF_PROCESSORS
          logicalProcessors = [int]$env:NUMBER_OF_PROCESSORS
          maxClockMhz = $cpuReg.'~MHz'
          currentClockMhz = $cpuReg.'~MHz'
          l2CacheKB = 0
          l3CacheKB = 0
          virtualization = $null
          loadPercent = $null
        })
      }
    }

    # 2. Motherboard & BIOS (CIM + Registry fallback)
    $board = if ($cimOk) { Get-CimInstance Win32_BaseBoard -OperationTimeoutSec 3 | Select-Object -First 1 } else { $null }
    $bios = if ($cimOk) { Get-CimInstance Win32_BIOS -OperationTimeoutSec 3 | Select-Object -First 1 } else { $null }
    $cs = if ($cimOk) { $probe } else { $null }
    $biosReg = Get-ItemProperty 'HKLM:\\HARDWARE\\DESCRIPTION\\System\\BIOS'

    $motherboard = [PSCustomObject]@{
      manufacturer = if ($board) { $board.Manufacturer } elseif ($biosReg) { $biosReg.BaseBoardManufacturer } else { '-' }
      product = if ($board) { $board.Product } elseif ($biosReg) { $biosReg.BaseBoardProduct } else { '-' }
      version = if ($board) { $board.Version } elseif ($biosReg) { $biosReg.BaseBoardVersion } else { '-' }
      serialNumber = if ($board) { $board.SerialNumber } else { '' }
      systemModel = if ($cs) { $cs.Model } elseif ($biosReg) { $biosReg.SystemProductName } else { '' }
      systemManufacturer = if ($cs) { $cs.Manufacturer } elseif ($biosReg) { $biosReg.SystemManufacturer } else { '' }
      biosManufacturer = if ($bios) { $bios.Manufacturer } elseif ($biosReg) { $biosReg.BIOSVendor } else { '' }
      biosVersion = if ($bios) { $bios.SMBIOSBIOSVersion } elseif ($biosReg) { $biosReg.BIOSVersion } else { '-' }
      biosReleaseDate = if ($bios -and $bios.ReleaseDate) { $bios.ReleaseDate.ToString('yyyy-MM-dd') } elseif ($biosReg) { $biosReg.BIOSReleaseDate } else { $null }
    }

    # 3. RAM Arrays & Individual Sticks
    $memArray = if ($cimOk) { Get-CimInstance Win32_PhysicalMemoryArray -OperationTimeoutSec 3 | Select-Object -First 1 } else { $null }
    $smbiosMap = @{
      20 = 'DDR'; 21 = 'DDR2'; 22 = 'DDR2 FB-DIMM'; 24 = 'DDR3';
      26 = 'DDR4'; 27 = 'LPDDR'; 28 = 'LPDDR2'; 29 = 'LPDDR3'; 30 = 'LPDDR4';
      34 = 'DDR5'; 35 = 'LPDDR5'
    }
    $ramSticks = @()
    if ($cimOk) {
      $ramSticks = @(Get-CimInstance Win32_PhysicalMemory -OperationTimeoutSec 3 | ForEach-Object {
        $typeCode = [int]$_.SMBIOSMemoryType
        $memType = if ($smbiosMap.ContainsKey($typeCode)) { $smbiosMap[$typeCode] } else { "Tipo $typeCode" }
        [PSCustomObject]@{
          slot = $_.DeviceLocator
          bank = $_.BankLabel
          capacityBytes = [int64]$_.Capacity
          speedMhz = $_.Speed
          configuredSpeedMhz = $_.ConfiguredClockSpeed
          manufacturer = if ($_.Manufacturer) { $_.Manufacturer.Trim() } else { 'Desconhecido' }
          partNumber = if ($_.PartNumber) { $_.PartNumber.Trim() } else { '' }
          serialNumber = if ($_.SerialNumber) { $_.SerialNumber.Trim() } else { '' }
          memoryType = $memType
        }
      })
    }
    $ramSummary = [PSCustomObject]@{
      totalBytes = if ($cs -and $cs.TotalPhysicalMemory) { [int64]$cs.TotalPhysicalMemory } else { $null }
      maxCapacityKB = if ($memArray) { [int64]$memArray.MaxCapacity } else { $null }
      totalSlots = if ($memArray) { [int]$memArray.MemoryDevices } else { $ramSticks.Count }
      usedSlots = $ramSticks.Count
      sticks = $ramSticks
    }

    # 4. GPUs (with 64-bit Registry VRAM lookup so >4GB GPUs show exact VRAM)
    $regGpus = @{}
    $regGpuList = @()
    Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}' | ForEach-Object {
      $props = Get-ItemProperty $_.PSPath
      if ($props.DriverDesc -and $props.MatchingDeviceId) {
        $memSize = if ($props.'HardwareInformation.qwMemorySize') { [int64]$props.'HardwareInformation.qwMemorySize' } else { 0 }
        $regGpus[$props.DriverDesc] = $memSize
        if (-not ($regGpuList | Where-Object { $_.name -eq $props.DriverDesc })) {
          $regGpuList += [PSCustomObject]@{
            name = $props.DriverDesc
            vendor = $props.ProviderName
            vramBytes = $memSize
            driverVersion = $props.DriverVersion
            driverDate = $props.DriverDate
            resolution = '-'
            pnpDeviceId = $props.MatchingDeviceId
            status = 'OK'
          }
        }
      }
    }

    $gpus = @()
    if ($cimOk) {
      $gpus = @(Get-CimInstance Win32_VideoController -OperationTimeoutSec 3 | ForEach-Object {
        $vram = [int64]$_.AdapterRAM
        if ($regGpus.ContainsKey($_.Name)) {
          $vram = $regGpus[$_.Name]
        } elseif ($regGpus.ContainsKey($_.VideoProcessor)) {
          $vram = $regGpus[$_.VideoProcessor]
        }
        [PSCustomObject]@{
          name = $_.Name
          vendor = $_.AdapterCompatibility
          vramBytes = $vram
          driverVersion = $_.DriverVersion
          driverDate = if ($_.DriverDate) { $_.DriverDate.ToString('yyyy-MM-dd') } else { $null }
          resolution = if ($_.CurrentHorizontalResolution) { "$($_.CurrentHorizontalResolution)x$($_.CurrentVerticalResolution) @ $($_.CurrentRefreshRate)Hz" } else { 'Sem sinal ativo' }
          pnpDeviceId = $_.PNPDeviceID
          status = $_.Status
        }
      })
    }
    if ($gpus.Count -eq 0 -and $regGpuList.Count -gt 0) {
      $gpus = $regGpuList
    }

    # 5. Storage (Physical Disks + Reliability + Volumes)
    $physDisks = @()
    $volumes = @()
    if ($cimOk) {
      $msftDisks = @(Get-PhysicalDisk)
      $wmiDisks = @(Get-CimInstance Win32_DiskDrive -OperationTimeoutSec 3)

      foreach ($pd in $msftDisks) {
        $rel = $null
        try { $rel = $pd | Get-StorageReliabilityCounter } catch {}
        $wmiMatch = $wmiDisks | Where-Object { $_.Model -eq $pd.FriendlyName -or $_.SerialNumber -eq $pd.SerialNumber } | Select-Object -First 1
        $physDisks += [PSCustomObject]@{
          friendlyName = $pd.FriendlyName
          mediaType = "$($pd.MediaType)"
          busType = "$($pd.BusType)"
          sizeBytes = [int64]$pd.Size
          healthStatus = "$($pd.HealthStatus)"
          operationalStatus = "$($pd.OperationalStatus)"
          serialNumber = if ($pd.SerialNumber) { $pd.SerialNumber.Trim() } else { '' }
          firmwareVersion = $pd.FirmwareVersion
          temperatureC = if ($rel -and $null -ne $rel.Temperature) { $rel.Temperature } else { $null }
          wearPercent = if ($rel -and $null -ne $rel.Wear) { $rel.Wear } else { $null }
          powerOnHours = if ($rel -and $null -ne $rel.PowerOnHours) { $rel.PowerOnHours } else { $null }
          readErrors = if ($rel -and $null -ne $rel.ReadErrorsTotal) { $rel.ReadErrorsTotal } else { $null }
          writeErrors = if ($rel -and $null -ne $rel.WriteErrorsTotal) { $rel.WriteErrorsTotal } else { $null }
          interfaceType = if ($wmiMatch) { $wmiMatch.InterfaceType } else { "$($pd.BusType)" }
        }
      }

      $volumes = @(Get-Volume | Where-Object { $_.DriveLetter -or $_.DriveType -eq 'Fixed' } | ForEach-Object {
        [PSCustomObject]@{
          driveLetter = if ($_.DriveLetter) { "$($_.DriveLetter):" } else { '-' }
          label = $_.FileSystemLabel
          fileSystem = $_.FileSystem
          sizeBytes = [int64]$_.Size
          freeBytes = [int64]$_.SizeRemaining
          healthStatus = "$($_.HealthStatus)"
        }
      })
    } else {
      # Fast .NET DriveInfo fallback
      $volumes = @([System.IO.DriveInfo]::GetDrives() | Where-Object { $_.IsReady } | ForEach-Object {
        [PSCustomObject]@{
          driveLetter = $_.Name.TrimEnd('\\')
          label = $_.VolumeLabel
          fileSystem = $_.DriveFormat
          sizeBytes = [int64]$_.TotalSize
          freeBytes = [int64]$_.AvailableFreeSpace
          healthStatus = 'OK'
        }
      })
    }

    # 6. Network Adapters (physical / active)
    $netAdapters = @()
    if ($cimOk) {
      $netAdapters = @(Get-NetAdapter -Physical | ForEach-Object {
        [PSCustomObject]@{
          name = $_.Name
          description = $_.InterfaceDescription
          status = "$($_.Status)"
          linkSpeed = $_.LinkSpeed
          macAddress = $_.MacAddress
          driverVersion = $_.DriverVersion
        }
      })
    } else {
      $netAdapters = @([System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object { $_.NetworkInterfaceType -ne 'Loopback' -and $_.OperationalStatus -eq 'Up' } | ForEach-Object {
        [PSCustomObject]@{
          name = $_.Name
          description = $_.Description
          status = "$($_.OperationalStatus)"
          linkSpeed = "$([math]::Round($_.Speed / 1000000)) Mbps"
          macAddress = $_.GetPhysicalAddress().ToString()
          driverVersion = '-'
        }
      })
    }

    # 7. Audio Devices
    $audio = @()
    if ($cimOk) {
      try {
        $audio = @(Get-CimInstance Win32_SoundDevice -OperationTimeoutSec 3 -ErrorAction Stop | ForEach-Object {
          [PSCustomObject]@{
            name = $_.Name
            manufacturer = $_.Manufacturer
            status = $_.Status
            pnpDeviceId = $_.PNPDeviceID
          }
        })
      } catch { $audio = @() }
    }

    # 8. Monitors
    $monitors = @()
    if ($cimOk) {
      try {
        $monitors = @(Get-CimInstance -Namespace root\\wmi -ClassName WmiMonitorID -OperationTimeoutSec 3 -ErrorAction Stop | ForEach-Object {
          $mfg = if ($_.ManufacturerName) { ([System.Text.Encoding]::ASCII.GetString($_.ManufacturerName) -replace '\\0','').Trim() } else { '' }
          $mdl = if ($_.UserFriendlyName) { ([System.Text.Encoding]::ASCII.GetString($_.UserFriendlyName) -replace '\\0','').Trim() } else { '' }
          $ser = if ($_.SerialNumberID) { ([System.Text.Encoding]::ASCII.GetString($_.SerialNumberID) -replace '\\0','').Trim() } else { '' }
          [PSCustomObject]@{
            manufacturer = if ($mfg) { $mfg } else { 'Genérico' }
            model = if ($mdl) { $mdl } else { 'Monitor PnP' }
            serial = $ser
            year = $_.YearOfManufacture
          }
        })
      } catch { $monitors = @() }
    }

    # 9. Battery (if laptop)
    $batteries = @()
    if ($cimOk) {
      try {
        $batteries = @(Get-CimInstance Win32_Battery -OperationTimeoutSec 3 -ErrorAction Stop | ForEach-Object {
          [PSCustomObject]@{
            name = $_.Name
            estimatedChargeRemaining = $_.EstimatedChargeRemaining
            status = $_.Status
            designVoltageMv = $_.DesignVoltage
          }
        })
      } catch { $batteries = @() }
    }

    [PSCustomObject]@{
      scannedAt = (Get-Date).ToString('o')
      cimAvailable = $cimOk
      cpus = @($cpus)
      motherboard = $motherboard
      ram = $ramSummary
      gpus = @($gpus)
      storage = [PSCustomObject]@{
        physicalDisks = @($physDisks)
        volumes = @($volumes)
      }
      network = @($netAdapters)
      audio = @($audio)
      monitors = @($monitors)
      batteries = @($batteries)
    } | ConvertTo-Json -Depth 6 -Compress
  `;

  const toArray = (v) => (Array.isArray(v) ? v : (v && typeof v === 'object' ? [v] : []));
  const result = await runPsJson(script, { timeoutMs: 25000 });
  if (result) {
    result.cpus = toArray(result.cpus);
    result.gpus = filterAndSortGpus(toArray(result.gpus));
    result.network = toArray(result.network);
    result.audio = toArray(result.audio);
    result.monitors = toArray(result.monitors);
    result.batteries = toArray(result.batteries);
    if (result.ram) {
      if (!result.ram.totalBytes) result.ram.totalBytes = os.totalmem();
      result.ram.sticks = toArray(result.ram.sticks);
    }
    if (result.storage) {
      result.storage.physicalDisks = toArray(result.storage.physicalDisks);
      result.storage.volumes = toArray(result.storage.volumes);
    } else {
      result.storage = { physicalDisks: [], volumes: [] };
    }
  }
  return result;
}

module.exports = {
  getFullHardwareInventory,
};
