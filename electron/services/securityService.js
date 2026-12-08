const fs = require('fs');
const path = require('path');
const { shell } = require('electron');
const { runPsJson, streamExecutable } = require('./powershell');
const { identifyProviders } = require('./securityProviders');
const list = value => Array.isArray(value) ? value : value ? [value] : [];
let scanning = false;

async function getStatus() {
  const raw = await runPsJson(`
    $errors = @(); $status = $null; $threats = @(); $detections = @(); $firewall = @(); $products = @()
    $productsRead = $false; $installedProducts = @(); $securityHealth = $null; $productStates = @()
    try {
      Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
[ComImport, Guid("722A338C-6E8E-4E72-AC27-1417FB0C81C2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface SafeHubWscList {
  void DispatchSlot1(); void DispatchSlot2(); void DispatchSlot3(); void DispatchSlot4();
  void Initialize(uint provider);
  int Count();
  [return: MarshalAs(UnmanagedType.Interface)] SafeHubWscProduct Item(uint index);
}
[ComImport, Guid("8C38232E-3A45-4A27-92B0-1A16A975F669"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface SafeHubWscProduct {
  void DispatchSlot1(); void DispatchSlot2(); void DispatchSlot3(); void DispatchSlot4();
  [return: MarshalAs(UnmanagedType.BStr)] string Name();
  int State();
  int Signature();
}
public class SafeHubProductState { public string name; public int state = -1; public int signature = -1; }
public static class SafeHubSecurityCenter {
  [DllImport("wscapi.dll")] public static extern int WscGetSecurityProviderHealth(uint providers, out uint health);
  public static SafeHubProductState[] Products() {
    var result = new System.Collections.Generic.List<SafeHubProductState>();
    var products = (SafeHubWscList)System.Activator.CreateInstance(System.Type.GetTypeFromCLSID(new System.Guid("17072F7B-9ABE-4A74-A261-1EB76B55107A")));
    try {
      products.Initialize(4);
      int count = products.Count();
      for (uint i = 0; i < count; i++) {
        SafeHubWscProduct item = products.Item(i);
        try {
          var value = new SafeHubProductState(); value.name = item.Name();
          try { value.state = item.State(); } catch {}
          try { value.signature = item.Signature(); } catch {}
          result.Add(value);
        } finally { Marshal.ReleaseComObject(item); }
      }
    } finally { Marshal.ReleaseComObject(products); }
    return result.ToArray();
  }
}
'@ -ErrorAction Stop
      $health = [uint32]0
      $result = [SafeHubSecurityCenter]::WscGetSecurityProviderHealth(4, [ref]$health)
      $securityHealth = [PSCustomObject]@{ result = $result; health = [int]$health }
    } catch { $errors += 'O estado agregado dos antivírus não pôde ser consultado.' }
    try { $productStates = @([SafeHubSecurityCenter]::Products()) }
    catch { $errors += 'Não foi possível confirmar o estado individual dos antivírus pela Central de Segurança.' }
    $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    $threatsRead = $false; $historyRead = $false
    try {
      $s = Get-MpComputerStatus -ErrorAction Stop
      $status = [PSCustomObject]@{
        serviceEnabled = $s.AMServiceEnabled; antivirusEnabled = $s.AntivirusEnabled
        realtimeEnabled = $s.RealTimeProtectionEnabled; behaviorEnabled = $s.BehaviorMonitorEnabled
        tamperProtected = $s.IsTamperProtected; runningMode = $s.AMRunningMode
        signatureVersion = $s.AntivirusSignatureVersion
        signatureUpdated = if ($s.AntivirusSignatureLastUpdated) { $s.AntivirusSignatureLastUpdated.ToString('o') } else { $null }
        signaturesOutdated = $s.DefenderSignaturesOutOfDate
        quickScanEnd = if ($s.QuickScanEndTime -and $s.QuickScanEndTime.Year -gt 2000) { $s.QuickScanEndTime.ToString('o') } else { $null }
        fullScanEnd = if ($s.FullScanEndTime -and $s.FullScanEndTime.Year -gt 2000) { $s.FullScanEndTime.ToString('o') } else { $null }
        rebootRequired = $s.RebootRequired
      }
    } catch { $errors += 'Não foi possível consultar o estado do Microsoft Defender: ' + $_.Exception.Message }
    try {
      $threats = @(Get-MpThreat -ErrorAction Stop | ForEach-Object {
        [PSCustomObject]@{ id = [string]$_.ThreatID; name = $_.ThreatName; active = $_.IsActive; severity = $_.SeverityID; resources = @($_.Resources) }
      }); $threatsRead = $true
    } catch { $errors += 'Consulta de ameaças indisponível: ' + $_.Exception.Message }
    try {
      $detections = @(Get-MpThreatDetection -ErrorAction Stop | Sort-Object InitialDetectionTime -Descending | Select-Object -First 100 | ForEach-Object {
        [PSCustomObject]@{
          id = [string]$_.DetectionID; threatId = [string]$_.ThreatID; actionSuccess = $_.ActionSuccess
          detectedAt = if ($_.InitialDetectionTime) { $_.InitialDetectionTime.ToString('o') } else { $null }
          resources = @($_.Resources); process = $_.ProcessName; actionCode = $_.CleaningActionID
        }
      }); $historyRead = $true
    } catch { $errors += 'Histórico de detecções indisponível: ' + $_.Exception.Message }
    try { $firewall = @(Get-NetFirewallProfile -ErrorAction Stop | ForEach-Object { [PSCustomObject]@{ Name = $_.Name; Enabled = [bool]($_.Enabled -eq 'True') } }) }
    catch { $errors += 'Consulta do firewall indisponível.' }
    try {
      $products = @(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct -ErrorAction Stop | Select-Object -ExpandProperty displayName)
      $productsRead = $true
    } catch { $errors += 'Não foi possível consultar os provedores de antivírus registrados na Segurança do Windows.' }
    # Installed software is a fallback for identification only, never proof of active protection.
    $registryPaths = @('HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*')
    $installedProducts = @(Get-ItemProperty $registryPaths -ErrorAction SilentlyContinue | Where-Object {
      $_.DisplayName -match 'Kaspersky|Bitdefender|ESET|NOD32|Avast|\\bAVG\\b|Norton|McAfee|Malwarebytes|Trend Micro|Sophos|F-Secure|Avira|Panda|Webroot'
    } | ForEach-Object { [PSCustomObject]@{ name = $_.DisplayName; version = $_.DisplayVersion } })
    [PSCustomObject]@{ isAdmin = $isAdmin; status = $status; threats = $threats; detections = $detections; threatsRead = $threatsRead; historyRead = $historyRead; firewall = $firewall; products = $products; productStates = $productStates; productsRead = $productsRead; installedProducts = $installedProducts; securityHealth = $securityHealth; errors = $errors } | ConvertTo-Json -Depth 7 -Compress
  `, { timeoutMs: 30000 });
  const status = raw?.status || null;
  const threats = list(raw?.threats);
  const byId = new Map(threats.map(threat => [String(threat.id), threat]));
  const detections = list(raw?.detections).map(detection => ({
    ...detection, name: byId.get(String(detection.threatId))?.name || `Ameaça ${detection.threatId}`,
    resources: list(detection.resources),
  }));
  const canScan = Boolean(status && status.serviceEnabled === true && status.antivirusEnabled === true && !/passive|disabled/i.test(status.runningMode || ''));
  const providerContext = identifyProviders(raw || {}, canScan);
  const externalNames = providerContext.external.map(provider => provider.name).join(', ');
  return {
    checkedAt: new Date().toISOString(), status, canScan, isAdmin: raw?.isAdmin === true,
    scanUnavailableReason: canScan ? '' : externalNames
      ? `Antivírus de terceiros detectado: ${externalNames}. O Defender não está disponível para varredura pelo SafeHub. Abra o antivírus instalado para verificar o computador; isso não indica que você esteja sem proteção.`
      : 'Não foi possível disponibilizar o Microsoft Defender para varredura nesta sessão. Confira os provedores na Segurança do Windows. A falta de dados do Defender não permite concluir que o computador está sem proteção.',
    providerContext,
    threats, activeThreats: threats.filter(threat => threat.active === true), detections,
    threatsRead: raw?.threatsRead === true, historyRead: raw?.historyRead === true,
    firewall: list(raw?.firewall), products: list(raw?.products), errors: list(raw?.errors),
  };
}

function findCli() {
  const platform = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows Defender', 'Platform');
  try {
    const versions = fs.readdirSync(platform, { withFileTypes: true }).filter(item => item.isDirectory()).map(item => item.name).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const version of versions) {
      const exe = path.join(platform, version, 'MpCmdRun.exe');
      if (fs.existsSync(exe)) return exe;
    }
  } catch {}
  const fallback = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Windows Defender', 'MpCmdRun.exe');
  if (fs.existsSync(fallback)) return fallback;
  throw new Error('Executável oficial do Microsoft Defender não encontrado.');
}

function summarizeScan(result, before, after, startedAt) {
  if (result.cancelled) return { tone: 'amber', title: 'Verificação interrompida', detail: 'Acompanhe na Segurança do Windows se o mecanismo de verificação também foi interrompido. Não há resultado conclusivo.' };
  if (after?.activeThreats?.length) return { tone: 'red', title: 'Ameaças ativas reportadas pelo Defender', detail: `${after.activeThreats.length} ameaça(s) ativa(s). Abra o Histórico de Proteção para revisar e concluir as ações recomendadas.` };
  if (result.code !== 0) return { tone: 'amber', title: 'Verificação exige atenção', detail: `Código ${result.code}: pode indicar ameaça pendente, ação necessária ou erro de varredura. Consulte os registros e a Segurança do Windows.` };
  if (!before?.historyRead || !after?.historyRead || !after?.threatsRead) return { tone: 'amber', title: 'Verificação concluída; histórico incompleto', detail: 'O Defender retornou código 0, mas não foi possível confirmar as detecções. Esse código também pode significar ameaça detectada e tratada.' };
  const oldIds = new Set(before.detections.map(item => item.id));
  const newDetections = after.detections.filter(item => (!oldIds.has(item.id) || Date.parse(item.detectedAt) >= startedAt));
  if (newDetections.length) return { tone: 'amber', title: 'Detecções registradas durante a verificação', detail: `${newDetections.length} detecção(ões) nova(s) ou recente(s). O Defender retornou código 0, que também pode indicar tratamento realizado. Revise o Histórico de Proteção; outros alertas simultâneos podem aparecer nesta lista.` };
  return { tone: 'green', title: 'Análise concluída: nenhuma nova ameaça reportada', detail: 'O Defender terminou a verificação. Não foram encontradas novas detecções no histórico consultado nem ameaças ativas reportadas. Isso não garante que todos os arquivos estejam seguros: existem limites de análise e exclusões do próprio Defender.', nextStep: 'Nenhuma ação de remoção foi indicada pelos dados consultados. Se houver suspeita sobre algum arquivo, confira o Histórico de Proteção na Segurança do Windows.' };
}

async function scan(options = {}, onLine = () => {}, onSpawn = null) {
  const { scanType = 'quick', customPath = '', updateFirst = false } = options;
  if (!['quick', 'full', 'custom'].includes(scanType)) throw new Error('Tipo de varredura inválido.');
  if (scanType === 'custom' && (typeof customPath !== 'string' || !customPath || customPath.includes('\0') || !path.isAbsolute(customPath) || !fs.existsSync(customPath))) throw new Error('Selecione um arquivo ou pasta existente.');
  if (scanning) throw new Error('Já existe uma varredura do SafeHub em andamento.');
  scanning = true;
  let cancelled = false, cancelChild = null;
  if (onSpawn) onSpawn(() => { cancelled = true; cancelChild?.(); });
  const childOptions = { onSpawn: cancel => { cancelChild = cancel; if (cancelled) cancel(); } };
  try {
    const before = await getStatus();
    if (!before.isAdmin) throw new Error('Execute o SafeHub como administrador para iniciar a varredura do Defender.');
    if (!before.canScan) throw new Error(before.scanUnavailableReason);
    const cli = findCli();
    if (cancelled) return { code: null, cancelled: true, summary: summarizeScan({ cancelled: true }) };
    if (updateFirst) {
      onLine('Atualizando as definições do Microsoft Defender...', 'info');
      const update = await streamExecutable(cli, ['-SignatureUpdate'], onLine, childOptions);
      cancelChild = null;
      if (cancelled || update.cancelled) return { ...update, cancelled: true, summary: summarizeScan({ cancelled: true }) };
      if (update.code !== 0) throw new Error(`Não foi possível atualizar as definições (código ${update.code}). A varredura não foi iniciada. Confira a conexão ou desmarque a atualização para usar as definições locais.`);
    }
    if (cancelled) return { code: null, cancelled: true, summary: summarizeScan({ cancelled: true }) };
    const startedAt = Date.now();
    const args = ['-Scan', '-ScanType', scanType === 'quick' ? '1' : scanType === 'full' ? '2' : '3'];
    if (scanType === 'custom') args.push('-File', customPath);
    onLine('O Microsoft Defender pode tratar/quarentenar detecções conforme sua configuração. Acompanhe o Histórico de Proteção.', 'info');
    const result = await streamExecutable(cli, args, onLine, childOptions);
    cancelChild = null;
    result.cancelled = Boolean(result.cancelled || cancelled);
    let after = null;
    if (!result.cancelled) {
      try { after = await getStatus(); } catch (error) { onLine(`Resultado detalhado indisponível: ${error.message}`, 'warn'); }
    }
    const summary = summarizeScan(result, before, after, startedAt);
    onLine(summary.detail, summary.tone === 'green' ? 'success' : 'warn');
    return { code: result.code, cancelled: result.cancelled, summary, report: after, scanType, startedAt: new Date(startedAt).toISOString() };
  } finally { scanning = false; }
}

async function openWindowsSecurity() { await shell.openExternal('windowsdefender://threat'); return true; }

async function auditPersistence() {
  return runPsJson(`
    $issues = @(); $hosts = @(); $startup = @(); $tasks = @()
    try { $hosts = @(Get-Content -LiteralPath "$env:SystemRoot\\System32\\drivers\\etc\\hosts" -ErrorAction Stop | Where-Object { $_.Trim() -and -not $_.Trim().StartsWith('#') -and $_ -notmatch '^(127\\.0\\.0\\.1|::1)\\s+localhost\\s*$' }) }
    catch { $issues += 'Não foi possível ler o arquivo HOSTS.' }
    $keys = @('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce', 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce', 'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run')
    foreach ($key in $keys) {
      try {
        if (-not (Test-Path -LiteralPath $key -ErrorAction Stop)) { continue }
        $properties = Get-ItemProperty -LiteralPath $key -ErrorAction Stop
        foreach ($property in $properties.PSObject.Properties) {
          if ($property.Name -in @('PSPath','PSParentPath','PSChildName','PSDrive','PSProvider')) { continue }
          $command = [string]$property.Value
          if ($command -match '\\\\Temp\\\\|\\.(ps1|vbs|vbe|js|jse|wsf|bat|cmd)\\b|-enc(odedcommand)?\\b') {
            $startup += [PSCustomObject]@{ name = $property.Name; location = $key; command = $command; reason = 'Script, comando codificado ou caminho temporário na inicialização. Pode ser legítimo; requer revisão.' }
          }
        }
      } catch { $issues += ('Não foi possível ler: ' + $key) }
    }
    try {
      $allTasks = @(Get-ScheduledTask -ErrorAction Stop)
      foreach ($task in $allTasks) {
        foreach ($action in $task.Actions) {
          $command = ([string]$action.Execute) + ' ' + ([string]$action.Arguments)
          if ($command -match '\\\\Temp\\\\|\\.(ps1|vbs|vbe|js|jse|wsf)\\b|-enc(odedcommand)?\\b') {
            $tasks += [PSCustomObject]@{ name = $task.TaskName; location = $task.TaskPath; command = $command; reason = 'Tarefa que executa script, comando codificado ou arquivo temporário. Isso não confirma malware.' }
          }
        }
      }
    } catch { $issues += 'Não foi possível consultar as tarefas agendadas.' }
    [PSCustomObject]@{ hostsCustomEntries = $hosts; suspiciousStartup = $startup; reviewTasks = $tasks; errors = $issues; auditedAt = (Get-Date).ToString('o') } | ConvertTo-Json -Depth 5 -Compress
  `, { timeoutMs: 30000 });
}
module.exports = { getStatus, scan, summarizeScan, openWindowsSecurity, auditPersistence };
