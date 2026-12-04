const fs = require('fs');
const path = require('path');
const { runPsJson, streamExecutable } = require('./powershell');

const KNOWN_UWP_NAMES = {
  '1527c705-839a-4832-9118-54d4bd6a0c89': 'Seletor de Arquivos (Sistema)',
  'c5e2524a-ea46-4f67-841f-6a9465d9d515': 'Explorador de Arquivos (Sistema)',
  'e2a4f912-2574-4a75-9bb0-0d023378592b': 'Diálogo de Credenciais (Sistema)',
  'f46d4000-fd22-4db4-ac8e-4e1ddde828fe': 'Extensão de Conta (Sistema)',
  'microsoft.4297127d64ec6': 'Minecraft Launcher',
  'microsoft.549981c3f5f10': 'Cortana',
  'microsoft.aad.brokerplugin': 'Autenticação Microsoft (AAD)',
  'microsoft.accountscontrol': 'Controle de Contas Microsoft',
  'microsoft.asynctextservice': 'Serviço de Texto (Sistema)',
  'microsoft.bioenrollment': 'Windows Hello (Biometria)',
  'microsoft.lockapp': 'Tela de Bloqueio do Windows',
  'microsoft.sechealthui': 'Segurança do Windows (Defender)',
  'microsoft.windows.shellexperiencehost': 'Interface do Shell Windows',
  'microsoft.windows.startmenuexperiencehost': 'Menu Iniciar do Windows',
  'microsoft.windows.cloudexperiencehost': 'Assistente de Conta Windows',
  'microsoft.windows.contentdeliverymanager': 'Gerenciador de Conteúdo Windows',
  'microsoft.win32webviewhost': 'WebView do Sistema',
  'microsoft.ncsiuwpapp': 'Detector de Conexão de Rede',
  'microsoft.ecapp': 'Controle de Cor da Tela',
  'microsoft.creddialoghost': 'Janela de Credenciais Windows',
  'microsoft.windows.apprep.chxapp': 'SmartScreen (Segurança)',
  'microsoft.windows.capturepicker': 'Seletor de Captura de Tela',
  'microsoft.windows.assignedaccesslockapp': 'Acesso Atribuído (Quiosque)',
  'microsoft.windows.parentalcontrols': 'Controle dos Pais (Família)',
  'microsoft.windows.oobenetworkcaptiveportal': 'Portal Cativo de Rede',
  'microsoft.windows.oobenetworkconnectionflow': 'Fluxo de Conexão de Rede',
  'microsoft.windows.peopleexperiencehost': 'Experiência Pessoas (Sistema)',
  'microsoft.windows.pinningconfirmationdialog': 'Confirmação de Fixação (Sistema)',
  'microsoft.windows.xgpuejectdialog': 'Remoção Segura de GPU Externa',
  'microsoft.xboxgamecallableui': 'Interface de Sistema Xbox',
};

function cleanRawPackageName(rawName) {
  let s = String(rawName || '').trim();
  // Strip leading random Store publisher prefix like "38833FF26BA1D." or "45273LiamForsyth."
  if (s.includes('.')) {
    const [first, ...rest] = s.split('.');
    if (/^[0-9]{4,}|^[0-9A-F]{10,}$/i.test(first) && rest.length > 0) {
      s = rest.join('.');
    } else if (/^(Microsoft|Windows|MicrosoftCorporationII|AcerIncorporated)$/i.test(first) && rest.length > 0) {
      s = rest.join('.');
    }
  }
  s = s
    .replace(/\./g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
  return s || rawName;
}

function resolveFriendlyUwpName(app) {
  const rawLower = String(app.rawId || '').toLowerCase();
  if (KNOWN_UWP_NAMES[rawLower]) return KNOWN_UWP_NAMES[rawLower];
  if (app.startName && !app.startName.startsWith('ms-resource:')) return app.startName;
  if (app.manifestName && !app.manifestName.startsWith('ms-resource:')) return app.manifestName;
  return cleanRawPackageName(app.rawId || app.name);
}

const SAFE_BLOAT_PATTERNS = [
  /candy\s*crush/i, /clipchamp/i, /bing(news|weather|finance|sports|search|food|health|travel)/i,
  /solitaire/i, /gethelp/i, /getstarted/i, /3dviewer/i, /mixedreality/i, /print3d/i,
  /people/i, /powerautomate/i, /skypeapp/i, /todos/i, /zune(music|video)/i,
  /officehub/i, /yourphone/i, /phoneexperience/i, /cortana/i, /copilot/i,
  /xbox(gamingoverlay|gameoverlay|speech|tcui|app|identityprovider)/i, /gamingservices/i,
  /spotify/i, /tiktok/i, /instagram/i, /disney/i, /netflix/i, /primevideo/i,
  /feedbackhub/i, /solitairecollection/i, /windowsmaps/i, /soundrecorder/i,
  /mcafee/i, /norton/i, /avast/i, /avg/i, /acer\s*(care|jumpstart|collection|registration)/i,
  /quickassist/i, /devhome/i, /outlookforwindows/i, /whiteboard/i, /bingtranslator/i,
  /microsoft\.549981c3f5f10/i, // Cortana package id
];

const CRITICAL_APP_PATTERNS = [
  /windows\s*app\s*runtime/i, /vclibs/i, /ui\.xaml/i, /net\.native/i,
  /shellexperiencehost/i, /startmenuexperiencehost/i, /sechealthui/i,
  /windowsdefender/i, /aad\.brokerplugin/i, /bioenrollment/i, /lockapp/i,
  /desktopappinstaller/i, /storepurchaseapp/i, /windowsstore/i,
  /accountscontrol/i, /assignedaccesslockapp/i, /asyncTextService/i,
  /capturepicker/i, /cloudexperiencehost/i, /contentdeliverymanager/i,
  /credDialogHost/i, /ecapp/i, /immersivecontrolpanel/i, /oobenetwork/i,
  /parentalcontrols/i, /pinningconfirmationdialog/i, /search/i,
  /nvidia\s*(driver|graphics|physx|audio|frameview)/i, /intel\(r\)\s*(graphics|management|chipset|wireless)/i,
  /realtek\s*(audio|ethernet|card)/i, /mediatek/i, /microsoft\s*visual\s*c\+\+/i,
  /microsoft\s*\.net/i, /windows\s*driver/i, /safehub/i,
];

function rot13(str) {
  return str.replace(/[a-zA-Z]/g, (c) => {
    const base = c <= 'Z' ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
  });
}

function filetimeToDate(lo, hi) {
  const high = BigInt(hi >>> 0);
  const low = BigInt(lo >>> 0);
  const ft = (high << 32n) | low;
  if (ft <= 116444736000000000n) return null;
  const ms = Number((ft - 116444736000000000n) / 10000n);
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : d;
}

function classifySafety({ name, rawId = '', nonRemovable = false, isFramework = false, publisher = '' }) {
  const hay = `${name} ${rawId}`;
  if (nonRemovable || isFramework) {
    return { safety: 'critical', safetyLabel: 'Não apagar', safetyReason: 'Componente essencial protegido pelo Windows.' };
  }
  if (CRITICAL_APP_PATTERNS.some((rx) => rx.test(hay))) {
    return { safety: 'critical', safetyLabel: 'Não apagar', safetyReason: 'Driver, runtime ou componente essencial do sistema.' };
  }
  if (SAFE_BLOAT_PATTERNS.some((rx) => rx.test(hay))) {
    return { safety: 'safe', safetyLabel: 'Pode apagar', safetyReason: 'App opcional ou pouco essencial — seguro remover.' };
  }
  if (/microsoft\s*edge|onedrive|office|microsoft\s*365/i.test(hay)) {
    return { safety: 'caution', safetyLabel: 'Atenção', safetyReason: 'App integrado ou suíte de produtividade — apague só se não usar.' };
  }
  if (/microsoft/i.test(publisher) && /^microsoft\./i.test(rawId)) {
    return { safety: 'caution', safetyLabel: 'Atenção', safetyReason: 'Aplicativo nativo do Windows — verifique se utiliza.' };
  }
  return { safety: 'safe', safetyLabel: 'Pode apagar', safetyReason: 'Programa instalado no PC — pode remover se não usar.' };
}

function normalizeToken(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function computeUsageScore(app, usageSignals) {
  const { runningNames, userAssistEntries, prefetchNames } = usageSignals;
  const nameTokens = String(app.name || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 4 && !['microsoft', 'windows', 'update', 'runtime', 'client', 'installer'].includes(t));

  const installPathLower = String(app.installLocation || '').toLowerCase();
  const exeHint = normalizeToken(app.rawId || app.name);

  let maxRuns = 0;
  let latestDate = null;
  let isRunningNow = false;

  for (const proc of runningNames) {
    if (installPathLower && proc.path && proc.path.startsWith(installPathLower)) {
      isRunningNow = true;
      break;
    }
    const pNorm = normalizeToken(proc.name);
    if (pNorm.length >= 4 && (exeHint.includes(pNorm) || nameTokens.some((t) => pNorm.includes(t) || t.includes(pNorm)))) {
      isRunningNow = true;
      break;
    }
  }

  for (const ua of userAssistEntries) {
    const targetLower = ua.decoded.toLowerCase();
    const matchedByPath = installPathLower && targetLower.includes(installPathLower);
    const matchedByToken = nameTokens.some((t) => targetLower.includes(t));
    if (matchedByPath || matchedByToken) {
      if (ua.runs > maxRuns) maxRuns = ua.runs;
      if (ua.lastDate && (!latestDate || ua.lastDate > latestDate)) latestDate = ua.lastDate;
    }
  }

  for (const pf of prefetchNames) {
    if (nameTokens.some((t) => pf.name.includes(t))) {
      if (pf.mtime && (!latestDate || pf.mtime > latestDate)) latestDate = pf.mtime;
      if (maxRuns === 0) maxRuns = 1;
    }
  }

  const daysAgo = latestDate ? (Date.now() - latestDate.getTime()) / (1000 * 60 * 60 * 24) : null;

  let usage = 'unused';
  let usageLabel = 'Sem uso recente';
  if (isRunningNow || maxRuns >= 8 || (daysAgo !== null && daysAgo <= 7)) {
    usage = 'frequent';
    usageLabel = 'Usa muito';
  } else if (maxRuns >= 1 || (daysAgo !== null && daysAgo <= 45)) {
    usage = 'occasional';
    usageLabel = 'Usa às vezes';
  }

  return {
    usage,
    usageLabel,
    runCount: maxRuns,
    isRunningNow,
    lastUsed: latestDate ? latestDate.toISOString().slice(0, 10) : null,
  };
}

async function listInstalledApps() {
  const script = `
    $ErrorActionPreference = 'SilentlyContinue'

    # 1. Win32 Apps from Registry
    $win32 = @()
    $regPaths = @(
      'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
      'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
      'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
    )
    foreach ($rp in $regPaths) {
      Get-ItemProperty $rp | Where-Object { $_.DisplayName -and -not $_.SystemComponent -and $_.ReleaseType -ne 'Update' } | ForEach-Object {
        $win32 += [PSCustomObject]@{
          type = 'win32'
          id = $_.PSChildName
          name = "$($_.DisplayName)".Trim()
          version = "$($_.DisplayVersion)".Trim()
          publisher = "$($_.Publisher)".Trim()
          installDate = "$($_.InstallDate)".Trim()
          installLocation = "$($_.InstallLocation)".Trim()
          sizeKB = if ($_.EstimatedSize) { [int64]$_.EstimatedSize } else { 0 }
          uninstallString = "$($_.UninstallString)".Trim()
          quietUninstallString = "$($_.QuietUninstallString)".Trim()
          nonRemovable = $false
          isFramework = $false
        }
      }
    }

    # 2. UWP / Microsoft Store Apps (with Start Menu DisplayName + AppxManifest lookup)
    $startMap = @{}
    try {
      Get-StartApps | ForEach-Object {
        if ($_.AppID -and $_.Name -and $_.AppID.Contains('!')) {
          $fam = $_.AppID.Split('!')[0]
          if (-not $startMap.ContainsKey($fam)) {
            $startMap[$fam] = "$($_.Name)".Trim()
          }
        }
      }
    } catch {}

    $uwp = @()
    try {
      $pkgs = Get-AppxPackage -AllUsers -ErrorAction Stop
    } catch {
      $pkgs = Get-AppxPackage
    }
    foreach ($p in @($pkgs)) {
      if (-not $p -or -not $p.Name -or $p.IsFramework) { continue }
      $startName = if ($p.PackageFamilyName -and $startMap.ContainsKey($p.PackageFamilyName)) { $startMap[$p.PackageFamilyName] } else { '' }
      $manifestName = ''
      $manifestPub = ''
      if (-not $p.NonRemovable -and $p.InstallLocation) {
        $mfPath = Join-Path $p.InstallLocation 'AppxManifest.xml'
        if (Test-Path $mfPath) {
          try {
            $rawXml = Get-Content $mfPath -Raw -Encoding UTF8
            if (-not $startName -and $rawXml -match '<DisplayName>([^<]+)</DisplayName>') {
              $dn = $Matches[1].Trim()
              if ($dn -and -not $dn.StartsWith('ms-resource:')) { $manifestName = $dn }
            }
            if ($rawXml -match '<PublisherDisplayName>([^<]+)</PublisherDisplayName>') {
              $pn = $Matches[1].Trim()
              if ($pn -and -not $pn.StartsWith('ms-resource:')) { $manifestPub = $pn }
            }
          } catch {}
        }
      }
      $uwp += [PSCustomObject]@{
        type = 'uwp'
        id = $p.PackageFullName
        rawId = $p.Name
        startName = $startName
        manifestName = $manifestName
        name = $p.Name
        version = "$($p.Version)"
        publisher = if ($manifestPub) { $manifestPub } else { "$($p.PublisherId)" }
        installDate = ''
        installLocation = "$($p.InstallLocation)"
        sizeKB = 0
        uninstallString = ''
        quietUninstallString = ''
        nonRemovable = [bool]$p.NonRemovable
        isFramework = [bool]$p.IsFramework
      }
    }

    # 3. Usage Signals: Running processes + UserAssist raw base64 blobs + Prefetch
    $procs = @(Get-Process | ForEach-Object {
      $pth = ''
      try { $pth = $_.Path } catch {}
      [PSCustomObject]@{ name = $_.ProcessName; path = if ($pth) { $pth.ToLower() } else { '' } }
    })

    $uaList = @()
    foreach ($guid in @('{CEBFF5CD-ACE2-4F4F-9178-9926F41749EA}', '{F4E57C4B-2036-45F0-A9AB-443BCFE33D9F}')) {
      $uaPath = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\UserAssist\\$guid\\Count"
      if (Test-Path $uaPath) {
        $item = Get-ItemProperty $uaPath
        foreach ($prop in $item.PSObject.Properties) {
          if ($prop.Name -in @('PSPath','PSParentPath','PSChildName','PSDrive','PSProvider')) { continue }
          if ($prop.Value -is [byte[]] -and $prop.Value.Length -ge 68) {
            $uaList += [PSCustomObject]@{
              key = $prop.Name
              b64 = [Convert]::ToBase64String($prop.Value)
            }
          }
        }
      }
    }

    $pfList = @()
    $pfDir = "$env:SystemRoot\\Prefetch"
    if (Test-Path $pfDir) {
      Get-ChildItem $pfDir -Filter '*.pf' | Select-Object -First 300 | ForEach-Object {
        $pfList += [PSCustomObject]@{
          name = $_.BaseName.ToLower()
          mtime = $_.LastWriteTimeUtc.ToString('o')
        }
      }
    }

    [PSCustomObject]@{
      win32 = $win32
      uwp = $uwp
      procs = $procs
      ua = $uaList
      pf = $pfList
    } | ConvertTo-Json -Depth 4 -Compress
  `;

  const raw = await runPsJson(script, { timeoutMs: 45000 });
  if (!raw) return [];

  // Parse UserAssist ROT13 + binary run count & timestamp
  const userAssistEntries = (raw.ua || []).map((entry) => {
    const decoded = rot13(String(entry.key || ''));
    let runs = 0;
    let lastDate = null;
    try {
      const buf = Buffer.from(entry.b64, 'base64');
      if (buf.length >= 68) {
        runs = buf.readUInt32LE(4);
        const lo = buf.readUInt32LE(60);
        const hi = buf.readUInt32LE(64);
        lastDate = filetimeToDate(lo, hi);
      }
    } catch {}
    return { decoded, runs, lastDate };
  });

  const usageSignals = {
    runningNames: raw.procs || [],
    userAssistEntries,
    prefetchNames: (raw.pf || []).map((p) => ({ name: p.name, mtime: p.mtime ? new Date(p.mtime) : null })),
  };

  // Deduplicate Win32 apps by normalized name+version
  const seen = new Set();
  const all = [];

  for (const app of [...(raw.win32 || []), ...(raw.uwp || [])]) {
    if (!app || (!app.name && !app.rawId)) continue;
    const friendlyName = app.type === 'uwp' ? resolveFriendlyUwpName(app) : app.name;
    if (!friendlyName) continue;
    const dedupKey = `${app.type}|${String(friendlyName).toLowerCase()}|${app.version}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const enrichedApp = { ...app, name: friendlyName };

    const safetyInfo = classifySafety({
      name: enrichedApp.name,
      rawId: enrichedApp.rawId || enrichedApp.id,
      nonRemovable: enrichedApp.nonRemovable,
      isFramework: enrichedApp.isFramework,
      publisher: enrichedApp.publisher,
    });
    const usageInfo = computeUsageScore(enrichedApp, usageSignals);

    all.push({
      ...enrichedApp,
      ...safetyInfo,
      ...usageInfo,
      sizeBytes: (Number(enrichedApp.sizeKB) || 0) * 1024,
    });
  }

  all.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  return all;
}

function parseCommandLine(cmdStr) {
  const s = String(cmdStr || '').trim();
  if (!s) return null;
  if (s.startsWith('"')) {
    const endQuote = s.indexOf('"', 1);
    if (endQuote > 1) {
      return { exe: s.slice(1, endQuote), argsStr: s.slice(endQuote + 1).trim() };
    }
  }
  const spaceIdx = s.indexOf(' ');
  if (spaceIdx > 0) {
    // Check if the path with spaces actually exists up to .exe
    const exeMatch = s.match(/^(.+?\.exe)\s*(.*)$/i);
    if (exeMatch) return { exe: exeMatch[1].trim(), argsStr: exeMatch[2].trim() };
    return { exe: s.slice(0, spaceIdx), argsStr: s.slice(spaceIdx + 1).trim() };
  }
  return { exe: s, argsStr: '' };
}

function splitArgs(argStr) {
  if (!argStr) return [];
  const matches = argStr.match(/"[^"]*"|\S+/g) || [];
  return matches.map((m) => (m.startsWith('"') && m.endsWith('"') ? m.slice(1, -1) : m));
}

async function uninstallApp(app, onLine = () => {}, onSpawn = null) {
  if (!app) throw new Error('Aplicativo inválido.');

  if (app.type === 'uwp') {
    const fullName = String(app.id || '').replace(/'/g, "''");
    const rawId = String(app.rawId || '').replace(/'/g, "''");
    const script = `
      $ErrorActionPreference = 'Continue'
      Write-Output "Removendo pacote UWP: ${fullName}"
      try {
        Remove-AppxPackage -Package '${fullName}' -ErrorAction Stop
        Write-Output "Removido para o usuário atual."
      } catch {
        Write-Output "Aviso usuário atual: $($_.Exception.Message)"
      }
      try {
        Remove-AppxPackage -Package '${fullName}' -AllUsers -ErrorAction Stop
        Write-Output "Removido para todos os usuários."
      } catch {
        Write-Output "Aviso AllUsers: $($_.Exception.Message)"
      }
      if ('${rawId}') {
        try {
          Get-AppxProvisionedPackage -Online | Where-Object { $_.DisplayName -eq '${rawId}' } | Remove-AppxProvisionedPackage -Online -ErrorAction Stop | Out-Null
          Write-Output "Pacote provisionado removido do sistema."
        } catch {}
      }
    `;
    return streamExecutable('powershell.exe', script, onLine, { isPowerShell: true, onSpawn });
  }

  // Win32 uninstall
  const rawCmd = app.quietUninstallString || app.uninstallString;
  if (!rawCmd) {
    throw new Error('Este programa não possui comando de desinstalação registrado no Windows.');
  }

  // Handle msiexec cleanly
  const msiGuidMatch = rawCmd.match(/msiexec(?:\.exe)?\s+.*(\{[0-9A-Fa-f-]+\})/i);
  if (msiGuidMatch) {
    const guid = msiGuidMatch[1];
    onLine(`Executando desinstalador MSI para ${app.name} (${guid})...`, 'info');
    return streamExecutable('msiexec.exe', ['/x', guid, '/passive', '/norestart'], onLine, { onSpawn });
  }

  const parsed = parseCommandLine(rawCmd);
  if (!parsed || !parsed.exe) {
    throw new Error('Não foi possível interpretar o comando de desinstalação.');
  }
  const args = splitArgs(parsed.argsStr);
  onLine(`Executando desinstalador: ${parsed.exe} ${args.join(' ')}`, 'info');
  return streamExecutable(parsed.exe, args, onLine, { onSpawn });
}

module.exports = {
  listInstalledApps,
  uninstallApp,
};

