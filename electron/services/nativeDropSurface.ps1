param([Parameter(Mandatory=$true)][long]$ParentHandle, [int]$Port = 0, [string]$Token = '', [switch]$LaunchDesktopUser)
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$source = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'nativeDropSurface.cs') -Raw -Encoding UTF8
Add-Type -TypeDefinition $source -ReferencedAssemblies System.Windows.Forms,System.Drawing,System.Web.Extensions
if ($LaunchDesktopUser) {
    if ($Port -lt 1 -or $Token -notmatch '^[a-f0-9]{64}$') { throw 'Invalid receiver session.' }
    $receiverPid = [SafeHubDropLauncher]::Launch($PSCommandPath, $ParentHandle, $Port, $Token)
    [Console]::Out.WriteLine('{"type":"launched","processId":' + $receiverPid + '}')
} elseif ($Port -gt 0) {
    [SafeHubDropSurface]::RunConnected($ParentHandle, $Port, $Token)
} else { [SafeHubDropSurface]::Run($ParentHandle) }
