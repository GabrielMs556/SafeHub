param(
  [Parameter(Mandatory=$true)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version,
  [Parameter(Mandatory=$true)][ValidatePattern('^[0-9a-f]{40}$')][string]$Commit,
  [Parameter(Mandatory=$true)][string]$AssetDirectory,
  [Parameter(Mandatory=$true)][string]$NotesFile,
  [switch]$Publish
)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSHOME 'Modules/Microsoft.PowerShell.Utility/Microsoft.PowerShell.Utility.psd1') -ErrorAction Stop
Add-Type -AssemblyName System.Net.Http
$repo = 'GabrielMs556/SafeHub'
$tag = "v$Version"
$assetRoot = [IO.Path]::GetFullPath($AssetDirectory)
$names = @('SafeHub-Setup.exe', 'SafeHub-Portable.exe', 'SafeHub-Setup.exe.blockmap', 'latest.yml', 'SHA256SUMS.txt')
foreach ($name in $names) {
  if (!(Test-Path -LiteralPath (Join-Path $assetRoot $name) -PathType Leaf)) { throw "Arquivo ausente: $name" }
}
if ((Get-Content -LiteralPath (Join-Path $assetRoot 'latest.yml') -Raw) -notmatch "(?m)^version: $([regex]::Escape($Version))\s*$") { throw 'Versão incorreta em latest.yml.' }
# Obtain the existing Git credential in memory. Never print or persist the token.
$credentialLines = @('protocol=https', 'host=github.com', '') | git -c credential.interactive=never credential fill
if ($LASTEXITCODE -ne 0) { throw 'Autenticação do GitHub indisponível.' }
$credentials = @{}
foreach ($line in $credentialLines) { $pair = $line -split '=', 2; if ($pair.Count -eq 2) { $credentials[$pair[0]] = $pair[1] } }
if (!$credentials.password) { throw 'Autenticação do GitHub indisponível.' }
$client = [Net.Http.HttpClient]::new()
$client.Timeout = [TimeSpan]::FromMinutes(30)
$client.DefaultRequestHeaders.Authorization = [Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer', $credentials.password)
$client.DefaultRequestHeaders.UserAgent.ParseAdd('SafeHub-release')
$client.DefaultRequestHeaders.Accept.ParseAdd('application/vnd.github+json')
function Api([string]$Method, [string]$Url, $Body = $null) {
  $request = [Net.Http.HttpRequestMessage]::new([Net.Http.HttpMethod]::new($Method), $Url)
  if ($null -ne $Body) { $request.Content = [Net.Http.StringContent]::new(($Body | ConvertTo-Json -Depth 8), [Text.Encoding]::UTF8, 'application/json') }
  try {
    $response = $client.SendAsync($request).GetAwaiter().GetResult()
    try {
      $text = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
      if (!$response.IsSuccessStatusCode) { throw "GitHub HTTP $([int]$response.StatusCode): $text" }
      return $text | ConvertFrom-Json
    } finally { $response.Dispose() }
  } finally { $request.Dispose() }
}
try {
  $releases = Api 'GET' "https://api.github.com/repos/$repo/releases?per_page=100"
  $release = $releases | Where-Object tag_name -eq $tag | Select-Object -First 1
  if (!$release) {
    $release = Api 'POST' "https://api.github.com/repos/$repo/releases" @{
      tag_name = $tag; target_commitish = $Commit; name = "SafeHub $Version"; draft = $true; prerelease = $false
      body = Get-Content -LiteralPath $NotesFile -Raw -Encoding UTF8
    }
  }
  if (!$release.draft) { throw 'Essa versão já está pública; nenhuma alteração automática foi feita.' }
  foreach ($name in $names) {
    $file = Get-Item -LiteralPath (Join-Path $assetRoot $name)
    $existing = $release.assets | Where-Object name -eq $name | Select-Object -First 1
    if ($existing) {
      $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLower()
      if ($existing.size -ne $file.Length -or $existing.digest -ne "sha256:$hash") { throw "Um arquivo diferente já existe no rascunho: $name" }
      Write-Output "Já enviado e conferido: $name"
      continue
    }
    $url = ($release.upload_url -replace '\{.*$', '') + '?name=' + [Uri]::EscapeDataString($name)
    $stream = [IO.File]::OpenRead($file.FullName)
    $content = [Net.Http.StreamContent]::new($stream)
    $content.Headers.ContentType = [Net.Http.Headers.MediaTypeHeaderValue]::new('application/octet-stream')
    $content.Headers.ContentLength = $file.Length
    Write-Output "Enviando $name ($($file.Length) bytes)..."
    try {
      $response = $client.PostAsync($url, $content).GetAwaiter().GetResult()
      try {
        $text = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
        if (!$response.IsSuccessStatusCode) { throw "Falha no envio: GitHub HTTP $([int]$response.StatusCode): $text" }
        $asset = $text | ConvertFrom-Json
        $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLower()
        if ($asset.size -ne $file.Length -or $asset.digest -ne "sha256:$hash") { throw "Falha na conferência de tamanho/hash: $name" }
      } finally { $response.Dispose() }
    } finally { $content.Dispose(); $stream.Dispose() }
  }
  $verified = Api 'GET' "https://api.github.com/repos/$repo/releases/$($release.id)"
  foreach ($name in $names) { if (!($verified.assets | Where-Object name -eq $name)) { throw "Envio incompleto: $name" } }
  if ($Publish) {
    $verified = Api 'PATCH' "https://api.github.com/repos/$repo/releases/$($release.id)" @{ draft = $false; make_latest = 'true' }
  }
  Write-Output "Release: $($verified.html_url) | draft=$($verified.draft) | assets=$($verified.assets.Count)"
} finally { $client.Dispose(); $credentials.Clear(); $credentialLines = $null }
