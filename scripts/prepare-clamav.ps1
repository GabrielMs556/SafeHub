$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Import-Module (Join-Path $PSHOME 'Modules/Microsoft.PowerShell.Utility/Microsoft.PowerShell.Utility.psd1') -ErrorAction Stop
Import-Module (Join-Path $PSHOME 'Modules/Microsoft.PowerShell.Archive/Microsoft.PowerShell.Archive.psd1') -ErrorAction Stop
$bundleRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../vendor/clamav'))
$cacheRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../vendor/cache'))
New-Item -ItemType Directory -Force -Path $bundleRoot,$cacheRoot | Out-Null
$releaseUrl = 'https://github.com/Cisco-Talos/clamav/releases/download/clamav-1.5.5/'
$assets = @(
  @{Name='clamav-1.5.5.win.x64.zip'; Hash='90169f5e551010bfbd0208b50d9b2fa8988ef396cccbd46b0cc8cae03e22a4a4'},
  @{Name='clamav-1.5.5.tar.gz'; Hash='90284644e5568732c15fc4f4312fd0f09ac14c14e5b29fba3909d4da4e281b1e'}
)
foreach ($asset in $assets) {
  $assetPath = Join-Path $cacheRoot $asset.Name
  if (!(Test-Path -LiteralPath $assetPath) -or (Get-FileHash -LiteralPath $assetPath -Algorithm SHA256).Hash -ne $asset.Hash) {
    Write-Host "Downloading official ClamAV asset: $($asset.Name)"
    Invoke-WebRequest -UseBasicParsing -Uri ($releaseUrl + $asset.Name) -OutFile $assetPath
  }
  if ((Get-FileHash -LiteralPath $assetPath -Algorithm SHA256).Hash -ne $asset.Hash) { throw 'ClamAV SHA-256 verification failed.' }
}
Expand-Archive -LiteralPath (Join-Path $cacheRoot $assets[0].Name) -DestinationPath $bundleRoot -Force
Copy-Item -LiteralPath (Join-Path $cacheRoot $assets[1].Name) -Destination $bundleRoot -Force
$engineRoot = Join-Path $bundleRoot 'clamav-1.5.5.win.x64'
if (!(Test-Path -LiteralPath (Join-Path $engineRoot 'clamscan.exe')) -or !(Test-Path -LiteralPath (Join-Path $engineRoot 'freshclam.exe'))) { throw 'Incomplete ClamAV portable package.' }
Write-Host 'ClamAV portable bundle ready (1.5.5, x64), including corresponding source.'
