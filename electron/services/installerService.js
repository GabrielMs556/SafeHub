const fs = require('fs');
const path = require('path');
const { runPs, runPsJson, streamExecutable } = require('./powershell');

const CATALOG_APPS = [
  // Navegadores
  { id: 'Google.Chrome', name: 'Google Chrome', category: 'Navegadores', desc: 'Navegador web do Google', basicKit: true, estimate: '~30 seg', matchTerms: ['google chrome'] },
  { id: 'Mozilla.Firefox', name: 'Mozilla Firefox', category: 'Navegadores', desc: 'Navegador focado em privacidade', basicKit: false, estimate: '~30 seg', matchTerms: ['mozilla firefox'] },
  { id: 'Brave.Brave', name: 'Brave Browser', category: 'Navegadores', desc: 'Navegador com bloqueador de anúncios nativo', basicKit: false, estimate: '~30 seg', matchTerms: ['brave'] },
  { id: 'Opera.OperaGX', name: 'Opera GX', category: 'Navegadores', desc: 'Navegador otimizado para jogos', basicKit: false, estimate: '~40 seg', matchTerms: ['opera gx'] },

  // Utilitários
  { id: '7zip.7zip', name: '7-Zip', category: 'Utilitários', desc: 'Compactador leve e gratuito (.zip, .rar, .7z)', basicKit: false, estimate: '~10 seg', matchTerms: ['7-zip', '7zip'] },
  { id: 'RARLab.WinRAR', name: 'WinRAR', category: 'Utilitários', desc: 'Gerenciador clássico de arquivos RAR/ZIP', basicKit: true, estimate: '~15 seg', matchTerms: ['winrar'] },
  { id: 'voidtools.Everything', name: 'Everything Search', category: 'Utilitários', desc: 'Busca instantânea de arquivos no PC', basicKit: false, estimate: '~10 seg', matchTerms: ['everything'] },
  { id: 'Microsoft.PowerToys', name: 'Microsoft PowerToys', category: 'Utilitários', desc: 'Kit oficial de produtividade avançada Windows', basicKit: false, estimate: '~45 seg', matchTerms: ['powertoys'] },
  { id: 'ShareX.ShareX', name: 'ShareX', category: 'Utilitários', desc: 'Captura de tela e gravação leve', basicKit: false, estimate: '~20 seg', matchTerms: ['sharex'] },
  { id: 'RevoUninstaller.RevoUninstaller', name: 'Revo Uninstaller', category: 'Utilitários', desc: 'Desinstalador avançado com limpeza de sobras', basicKit: false, estimate: '~20 seg', matchTerms: ['revo uninstaller'] },

  // Comunicação & Mídia
  { id: 'Discord.Discord', name: 'Discord', category: 'Comunicação & Mídia', desc: 'Chat de voz, vídeo e comunidades', basicKit: false, estimate: '~40 seg', matchTerms: ['discord'] },
  { id: 'Spotify.Spotify', name: 'Spotify', category: 'Comunicação & Mídia', desc: 'Streaming de música', basicKit: false, estimate: '~35 seg', matchTerms: ['spotify'] },
  { id: 'VideoLAN.VLC', name: 'VLC Media Player', category: 'Comunicação & Mídia', desc: 'Reprodutor universal de vídeo e áudio', basicKit: false, estimate: '~20 seg', matchTerms: ['vlc media player'] },
  { id: 'OBSProject.OBSStudio', name: 'OBS Studio', category: 'Comunicação & Mídia', desc: 'Gravação de tela e transmissão ao vivo', basicKit: false, estimate: '~45 seg', matchTerms: ['obs studio'] },
  { id: 'qBittorrent.qBittorrent', name: 'qBittorrent', category: 'Comunicação & Mídia', desc: 'Cliente torrent leve e sem anúncios', basicKit: false, estimate: '~20 seg', matchTerms: ['qbittorrent'] },

  // Essenciais & Runtimes
  { id: 'Microsoft.VCRedist.2015+.x64', name: 'Visual C++ 2015-2022 (x64)', category: 'Essenciais & Runtimes', desc: 'Bibliotecas obrigatórias para jogos e apps 64-bit', basicKit: true, estimate: '~15 seg', matchTerms: ['c++ 2015-2022 redistributable (x64)', 'c++ 2015-2019 redistributable (x64)', 'vcredist.2015+.x64'] },
  { id: 'Microsoft.VCRedist.2015+.x86', name: 'Visual C++ 2015-2022 (x86)', category: 'Essenciais & Runtimes', desc: 'Bibliotecas obrigatórias para jogos e apps 32-bit', basicKit: true, estimate: '~15 seg', matchTerms: ['c++ 2015-2022 redistributable (x86)', 'c++ 2015-2019 redistributable (x86)', 'vcredist.2015+.x86'] },
  { id: 'Microsoft.DotNet.DesktopRuntime.8', name: '.NET Desktop Runtime 8', category: 'Essenciais & Runtimes', desc: 'Runtime moderno para aplicativos Windows', basicKit: true, estimate: '~25 seg', matchTerms: ['windows desktop runtime - 8.', '.net desktop runtime 8', 'dotnet.desktopruntime.8'] },
  { id: 'EclipseAdoptium.Temurin.21.JRE', name: 'Java Runtime (Temurin 21)', category: 'Essenciais & Runtimes', desc: 'Java JRE gratuito para sistemas e jogos', basicKit: false, estimate: '~30 seg', matchTerms: ['temurin 21', 'eclipse temurin', 'java(tm)'] },

  // Hardware & Diagnóstico
  { id: 'CPUID.CPU-Z', name: 'CPU-Z', category: 'Hardware & Diagnóstico', desc: 'Detalhes avançados de processador e RAM', basicKit: false, estimate: '~15 seg', matchTerms: ['cpuid cpu-z', 'cpu-z'] },
  { id: 'TechPowerUp.GPU-Z', name: 'GPU-Z', category: 'Hardware & Diagnóstico', desc: 'Sensores e detalhes avançados de placa de vídeo', basicKit: false, estimate: '~15 seg', matchTerms: ['gpu-z'] },
  { id: 'CrystalDewWorld.CrystalDiskInfo', name: 'CrystalDiskInfo', category: 'Hardware & Diagnóstico', desc: 'Monitoramento detalhado SMART de SSD/HD', basicKit: false, estimate: '~20 seg', matchTerms: ['crystaldiskinfo'] },
  { id: 'REALiX.HWiNFO', name: 'HWiNFO64', category: 'Hardware & Diagnóstico', desc: 'Sensores completos de temperatura e voltagens', basicKit: false, estimate: '~20 seg', matchTerms: ['hwinfo'] },
  { id: 'Guru3D.Afterburner', name: 'MSI Afterburner', category: 'Hardware & Diagnóstico', desc: 'Overclock de GPU e OSD em jogos', basicKit: false, estimate: '~30 seg', matchTerms: ['msi afterburner'] },

  // Jogos & Launchers
  { id: 'Valve.Steam', name: 'Steam', category: 'Jogos & Launchers', desc: 'Plataforma principal de jogos PC', basicKit: false, estimate: '~40 seg', matchTerms: ['steam'] },
  { id: 'EpicGames.EpicGamesLauncher', name: 'Epic Games Launcher', category: 'Jogos & Launchers', desc: 'Loja e launcher da Epic Games', basicKit: false, estimate: '~45 seg', matchTerms: ['epic games launcher'] },
  { id: 'ElectronicArts.EADesktop', name: 'EA App', category: 'Jogos & Launchers', desc: 'Launcher oficial da Electronic Arts', basicKit: false, estimate: '~45 seg', matchTerms: ['ea app', 'ea desktop'] },
  { id: 'Ubisoft.Connect', name: 'Ubisoft Connect', category: 'Jogos & Launchers', desc: 'Launcher oficial da Ubisoft', basicKit: false, estimate: '~45 seg', matchTerms: ['ubisoft connect'] },

  // Produtividade & Dev
  { id: 'TheDocumentFoundation.LibreOffice', name: 'LibreOffice', category: 'Produtividade & Dev', desc: 'Suíte gratuita de planilhas, textos e slides', basicKit: false, estimate: '~60 seg', matchTerms: ['libreoffice'] },
  { id: 'Adobe.Acrobat.Reader.64-bit', name: 'Adobe Acrobat Reader', category: 'Produtividade & Dev', desc: 'Leitor oficial de documentos PDF', basicKit: true, estimate: '~45 seg', matchTerms: ['adobe acrobat', 'acrobat reader'] },
  { id: 'Notepad++.Notepad++', name: 'Notepad++', category: 'Produtividade & Dev', desc: 'Editor de texto rápido para código e logs', basicKit: false, estimate: '~15 seg', matchTerms: ['notepad++'] },
  { id: 'Microsoft.VisualStudioCode', name: 'Visual Studio Code', category: 'Produtividade & Dev', desc: 'Editor de código da Microsoft', basicKit: false, estimate: '~45 seg', matchTerms: ['visual studio code'] },
  { id: 'Git.Git', name: 'Git para Windows', category: 'Produtividade & Dev', desc: 'Controle de versão Git', basicKit: false, estimate: '~30 seg', matchTerms: ['git version', 'git for windows'] },
  { id: 'Python.Python.3.12', name: 'Python 3.12', category: 'Produtividade & Dev', desc: 'Interpretador Python', basicKit: false, estimate: '~35 seg', matchTerms: ['python 3.'] },
];

const DEFAULT_PROFILES = [
  {
    id: 'kit_pos_formatacao',
    name: 'Kit Pós-Formatação',
    builtin: true,
    description: 'Chrome, WinRAR, Visual C++ (x64/x86), .NET 8 e Adobe Acrobat',
    appIds: [
      'Google.Chrome',
      'RARLab.WinRAR',
      'Microsoft.VCRedist.2015+.x64',
      'Microsoft.VCRedist.2015+.x86',
      'Microsoft.DotNet.DesktopRuntime.8',
      'Adobe.Acrobat.Reader.64-bit',
    ],
  },
];

function getMergedCatalog(installerConfig = {}) {
  const hiddenSet = new Set((installerConfig.hiddenIds || []).map((x) => x.toLowerCase()));
  const customApps = Array.isArray(installerConfig.customApps) ? installerConfig.customApps : [];

  const base = CATALOG_APPS.filter((a) => !hiddenSet.has(a.id.toLowerCase()));
  const merged = [...base];

  for (const ca of customApps) {
    if (!ca || !ca.id) continue;
    if (!merged.some((x) => x.id.toLowerCase() === ca.id.toLowerCase())) {
      merged.push({
        id: ca.id,
        name: ca.name || ca.id,
        category: ca.category || 'Personalizados',
        desc: ca.desc || ca.id,
        basicKit: false,
        estimate: ca.estimate || '~30 seg',
        isCustom: true,
        matchTerms: [String(ca.name || '').toLowerCase(), String(ca.id || '').toLowerCase()].filter(Boolean),
      });
    }
  }
  return merged;
}

function getMergedProfiles(installerConfig = {}) {
  const custom = Array.isArray(installerConfig.customProfiles) ? installerConfig.customProfiles : [];
  return [...DEFAULT_PROFILES, ...custom];
}

function getCatalog() {
  return CATALOG_APPS;
}

async function resolveWingetExe() {
  const localAlias = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WindowsApps', 'winget.exe');
  if (localAlias && fs.existsSync(localAlias)) return localAlias;
  return 'winget.exe';
}

async function checkWingetStatus() {
  try {
    const res = await runPs('winget --version', { timeoutMs: 8000 });
    if (res.code === 0 && res.stdout) {
      return { available: true, version: res.stdout.trim() };
    }
  } catch {}
  return { available: false, version: null };
}

/**
 * Checks installed apps across Windows Uninstall Registry + Appx/StartApps + Winget list
 * so apps installed via .exe/Scoop/Store/Winget are all accurately marked as "Já instalado".
 */
async function getInstalledCatalogIds(catalogList = CATALOG_APPS) {
  const script = `
    $ErrorActionPreference = 'SilentlyContinue'
    $names = @()
    $regPaths = @(
      'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
      'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
      'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
    )
    foreach ($rp in $regPaths) {
      Get-ItemProperty $rp | Where-Object { $_.DisplayName } | ForEach-Object {
        $names += "$($_.DisplayName)".Trim()
      }
    }
    try {
      Get-StartApps | ForEach-Object { if ($_.Name) { $names += "$($_.Name)".Trim() } }
    } catch {}
    try {
      Get-AppxPackage | ForEach-Object { if ($_.Name) { $names += "$($_.Name)".Trim() } }
    } catch {}
    $wg = ''
    try {
      $wgOut = winget list --disable-interactivity 2>$null
      if ($wgOut) { $wg = ($wgOut -join "\`n") }
    } catch {}

    [PSCustomObject]@{
      names = $names
      wingetText = $wg
    } | ConvertTo-Json -Depth 3 -Compress
  `;

  try {
    const data = await runPsJson(script, { timeoutMs: 25000 });
    const regNamesLower = (data?.names || []).map((n) => String(n).toLowerCase());
    const wgLower = String(data?.wingetText || '').toLowerCase();

    const matchedIds = [];
    for (const app of catalogList) {
      const idLower = String(app.id || '').toLowerCase();
      const nameLower = String(app.name || '').toLowerCase();
      const terms = Array.isArray(app.matchTerms) && app.matchTerms.length
        ? app.matchTerms
        : [nameLower];

      const inWinget = idLower && wgLower.includes(idLower);
      const inRegOrStart = regNamesLower.some((rn) =>
        terms.some((term) => term && rn.includes(term.toLowerCase())) || (nameLower.length >= 4 && rn.includes(nameLower))
      );
      const inWgByName = terms.some((term) => term && term.length >= 4 && wgLower.includes(term.toLowerCase()));

      if (inWinget || inRegOrStart || inWgByName) {
        matchedIds.push(app.id);
      }
    }
    return matchedIds;
  } catch {
    return [];
  }
}

async function searchWingetCatalog(query) {
  const clean = String(query || '').trim().slice(0, 200).replace(/'/g, "''");
  if (!clean) return [];
  const res = await runPs(`winget search '${clean}' --accept-source-agreements --disable-interactivity`, { timeoutMs: 25000 });
  if (res.code !== 0) throw new Error(res.stderr || 'Não foi possível consultar o catálogo WinGet. Confira a conexão e tente novamente.');
  if (!res.stdout) return [];

  const lines = res.stdout.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
  const sepIdx = lines.findIndex((l) => /^-{5,}/.test(l.trim()));
  if (sepIdx < 0) return [];

  const results = [];
  for (let i = sepIdx + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = line.split(/\s{2,}/);
    if (cols.length >= 2) {
      results.push({
        name: cols[0],
        id: cols[1],
        version: cols[2] || '-',
      });
    }
    if (results.length >= 25) break;
  }
  return results;
}

async function installWingetPackage(packageId, onLine = () => {}, onSpawn = null) {
  const id = String(packageId || '').trim();
  if (!id) throw new Error('ID do aplicativo inválido.');
  const wingetExe = await resolveWingetExe();
  onLine(`Instalando ${id} via Winget...`, 'info');
  return streamExecutable(
    wingetExe,
    [
      'install',
      '--id',
      id,
      '--exact',
      '--silent',
      '--accept-package-agreements',
      '--accept-source-agreements',
      '--disable-interactivity',
    ],
    onLine,
    { onSpawn }
  );
}

const OFFLINE_MATCH_RULES = [
  { id: 'Google.Chrome', patterns: [/chrome\s*setup/i, /google\s*chrome/i, /chrome_installer/i, /chromestandalone/i] },
  { id: 'Mozilla.Firefox', patterns: [/firefox/i] },
  { id: 'Brave.Brave', patterns: [/brave.*setup/i, /brave\s*browser/i, /(?:^|[^a-z])brave(?:[^a-z]|$)/i] },
  { id: 'Opera.OperaGX', patterns: [/opera\s*gx/i, /operagx/i] },
  { id: '7zip.7zip', patterns: [/7-?zip/i, /^7z\d+/i] },
  { id: 'RARLab.WinRAR', patterns: [/winrar/i, /\bwrar\d*/i] },
  { id: 'voidtools.Everything', patterns: [/everything-\d/i, /voidtools/i, /everything.*search/i] },
  { id: 'Microsoft.PowerToys', patterns: [/powertoys/i] },
  { id: 'ShareX.ShareX', patterns: [/sharex/i] },
  { id: 'RevoUninstaller.RevoUninstaller', patterns: [/revo\s*uninstaller/i, /revosetup/i] },
  { id: 'Discord.Discord', patterns: [/discord\s*setup/i, /(?:^|[^a-z])discord(?:[^a-z]|$)/i] },
  { id: 'Spotify.Spotify', patterns: [/spotify/i] },
  { id: 'VideoLAN.VLC', patterns: [/\bvlc\b/i, /videolan/i] },
  { id: 'OBSProject.OBSStudio', patterns: [/obs[-_\s]*studio/i] },
  { id: 'qBittorrent.qBittorrent', patterns: [/qbittorrent/i] },
  { id: 'Microsoft.VCRedist.2015+.x64', patterns: [/vc_?redist.*x64/i, /visual\s*c\+\+.*2015.*x64/i] },
  { id: 'Microsoft.VCRedist.2015+.x86', patterns: [/vc_?redist.*x86/i, /visual\s*c\+\+.*2015.*x86/i] },
  { id: 'Microsoft.DotNet.DesktopRuntime.8', patterns: [/windowsdesktop-runtime-8/i, /dotnet-?runtime.*8/i, /\.net\s*desktop\s*runtime\s*8/i] },
  { id: 'EclipseAdoptium.Temurin.21.JRE', patterns: [/temurin.*21/i, /eclipse.*temurin/i, /openlogic.*jdk/i, /jre-?8/i] },
  { id: 'CPUID.CPU-Z', patterns: [/cpu-?z/i] },
  { id: 'TechPowerUp.GPU-Z', patterns: [/gpu-?z/i] },
  { id: 'CrystalDewWorld.CrystalDiskInfo', patterns: [/crystaldiskinfo/i] },
  { id: 'REALiX.HWiNFO', patterns: [/hwinfo/i, /\bhwi_?\d/i] },
  { id: 'Guru3D.Afterburner', patterns: [/afterburner/i] },
  { id: 'Valve.Steam', patterns: [/steamsetup/i, /(?:^|[^a-z])steam(?:[^a-z]|$)/i] },
  { id: 'EpicGames.EpicGamesLauncher', patterns: [/epic.*installer/i, /epic\s*games/i] },
  { id: 'ElectronicArts.EADesktop', patterns: [/eaapp/i, /eadesktop/i] },
  { id: 'Ubisoft.Connect', patterns: [/ubisoft\s*connect/i] },
  { id: 'TheDocumentFoundation.LibreOffice', patterns: [/libreoffice/i] },
  { id: 'Adobe.Acrobat.Reader.64-bit', patterns: [/acrobat/i, /acrordr/i, /reader_.*install/i] },
  { id: 'Notepad++.Notepad++', patterns: [/notepad\+\+/i, /(?:^|[^a-z])npp\.\d/i] },
  { id: 'Microsoft.VisualStudioCode', patterns: [/vscode/i, /visual\s*studio\s*code/i] },
  { id: 'Git.Git', patterns: [/(?:^|[^a-z])git-\d/i, /git\s*for\s*windows/i] },
  { id: 'Python.Python.3.12', patterns: [/python-3\./i, /python\s*3\./i] },
];

function matchOfflineFileToCatalog(fileInfo, catalogList = []) {
  const haystack = `${fileInfo.name} ${fileInfo.relPath} ${fileInfo.productName || ''} ${fileInfo.fileDescription || ''}`.toLowerCase();
  const compactHaystack = haystack.replace(/[^a-z0-9]/g, '');
  const byId = new Map((catalogList || []).map((c) => [c.id.toLowerCase(), c]));

  for (const rule of OFFLINE_MATCH_RULES) {
    if (rule.patterns.some((re) => re.test(haystack))) {
      const catMatch = byId.get(rule.id.toLowerCase());
      if (catMatch) return catMatch;
    }
  }

  for (const app of catalogList || []) {
    const terms = [app.name, app.id, ...(app.matchTerms || [])].filter(Boolean);
    for (const t of terms) {
      const clean = String(t).toLowerCase().replace(/[^a-z0-9]/g, '');
      if (clean.length >= 4 && compactHaystack.includes(clean)) {
        return app;
      }
    }
  }
  return null;
}

async function scanOfflineInstallers(folderPath, catalogList = CATALOG_APPS) {
  const rawFiles = [];
  if (!folderPath || !fs.existsSync(folderPath)) return rawFiles;

  function walk(dir, depth) {
    if (depth > 4) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        const lowerDir = entry.name.toLowerCase();
        if (lowerDir === '$recycle.bin' || lowerDir === 'system volume information' || lowerDir === 'node_modules') continue;
        walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (ext === '.exe' || ext === '.msi') {
          let sizeBytes = 0;
          try { sizeBytes = fs.statSync(fullPath).size; } catch {}
          rawFiles.push({
            name: entry.name,
            ext,
            sizeBytes,
            fullPath,
            relPath: path.relative(folderPath, fullPath),
          });
        }
      }
    }
  }

  walk(folderPath, 0);
  const capped = rawFiles.slice(0, 200);

  // Lê ProductName/FileDescription/FileVersion dos binários para melhorar reconhecimento
  const metaMap = new Map();
  if (capped.length > 0) {
    const pathsB64 = Buffer.from(JSON.stringify(capped.map((f) => f.fullPath)), 'utf8').toString('base64');
    const psScript = `
$paths = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${pathsB64}')) | ConvertFrom-Json
$out = @()
foreach ($p in $paths) {
  try {
    $vi = (Get-Item -LiteralPath $p -ErrorAction Stop).VersionInfo
    $out += [PSCustomObject]@{
      FullPath = $p
      ProductName = [string]$vi.ProductName
      FileDescription = [string]$vi.FileDescription
      FileVersion = [string]$vi.FileVersion
    }
  } catch {
    $out += [PSCustomObject]@{ FullPath = $p; ProductName = ''; FileDescription = ''; FileVersion = '' }
  }
}
$out | ConvertTo-Json -Compress
`;
    const metaRows = await runPsJson(psScript, { timeoutMs: 20000 }).catch(() => []);
    for (const row of (Array.isArray(metaRows) ? metaRows : metaRows ? [metaRows] : [])) {
      if (row && row.FullPath) metaMap.set(row.FullPath.toLowerCase(), row);
    }
  }

  const enriched = capped.map((f) => {
    const meta = metaMap.get(f.fullPath.toLowerCase()) || {};
    const item = {
      ...f,
      productName: (meta.ProductName || '').trim(),
      fileDescription: (meta.FileDescription || '').trim(),
      fileVersion: (meta.FileVersion || '').trim(),
    };
    const matched = matchOfflineFileToCatalog(item, catalogList);
    return {
      ...item,
      matchedAppId: matched ? matched.id : null,
      matchedAppName: matched ? matched.name : null,
      matchedCategory: matched ? matched.category : null,
    };
  });

  return enriched.sort((a, b) => {
    if (Boolean(a.matchedAppId) !== Boolean(b.matchedAppId)) {
      return a.matchedAppId ? -1 : 1;
    }
    return (a.matchedAppName || a.name).localeCompare(b.matchedAppName || b.name);
  });
}

async function runOfflineInstaller({ fullPath, ext }, onLine = () => {}, onSpawn = null) {
  if (!fullPath || !fs.existsSync(fullPath)) {
    throw new Error('Instalador não encontrado.');
  }
  const lower = path.extname(fullPath).toLowerCase();
  if (!['.exe', '.msi'].includes(lower) || !fs.statSync(fullPath).isFile()) throw new Error('Selecione um instalador EXE ou MSI válido.');
  if (lower === '.msi') {
    onLine(`Executando instalador MSI: ${fullPath}`, 'info');
    return streamExecutable('msiexec.exe', ['/i', fullPath, '/passive', '/norestart'], onLine, { onSpawn });
  }
  onLine(`Executando instalador EXE: ${fullPath}`, 'info');
  return streamExecutable(fullPath, [], onLine, { onSpawn });
}

async function listOutdatedApps() {
  const wg = await checkWingetStatus();
  if (!wg.available) {
    return { available: false, items: [], message: 'Winget não encontrado neste Windows.' };
  }

  const res = await runPs(
    'winget upgrade --accept-source-agreements --disable-interactivity',
    { timeoutMs: 45000 }
  );
  const raw = res.stdout || '';
  if (!raw.trim()) {
    return { available: true, items: [], message: 'Nenhuma atualização encontrada.' };
  }

  const lines = raw.split(/\r?\n/).map((l) => l.replace(/\r/g, ''));
  const items = [];
  let i = 0;

  while (i < lines.length) {
    const sepIdx = lines.findIndex((l, idx) => idx >= i && /^-{10,}/.test(l.trim()));
    if (sepIdx < 0) break;

    const header = sepIdx > 0 ? lines[sepIdx - 1] : '';
    const idCol = header.search(/\bId\b/i);
    const verCol = header.search(/\b(?:Vers[aã]o|Version)\b/i);
    const availCol = header.search(/\b(?:Dispon[ií]vel|Available)\b/i);
    const srcCol = header.search(/\b(?:Origem|Source)\b/i);
    const hasCols = idCol > 0 && verCol > idCol && availCol > verCol;

    let j = sepIdx + 1;
    for (; j < lines.length; j++) {
      const line = lines[j];
      const trimmed = line.trim();
      if (!trimmed) break;
      if (/^\d+\s+(?:atualiza|upgrade)/i.test(trimmed)) break;
      if (/^Os seguintes pacotes|^The following packages/i.test(trimmed)) break;

      let name = '';
      let id = '';
      let version = '';
      let available = '';
      let source = '';

      if (hasCols && line.length > verCol) {
        name = line.slice(0, idCol).trim();
        id = line.slice(idCol, verCol).trim();
        version = line.slice(verCol, availCol).trim();
        available = srcCol > availCol ? line.slice(availCol, srcCol).trim() : line.slice(availCol).trim();
        source = srcCol > availCol ? line.slice(srcCol).trim() : '';
      } else {
        const cols = trimmed.split(/\s{2,}/);
        if (cols.length >= 4) {
          [name, id, version, available, source = ''] = cols;
        }
      }

      if (id && available && !/^unknown$/i.test(version) && version !== available && !id.includes(' ')) {
        items.push({
          name: name || id,
          id,
          version: version || '-',
          available,
          source: source || 'winget',
        });
      }
    }
    i = j + 1;
  }

  // Remove duplicatas mantendo o primeiro registro por ID
  const dedup = [];
  const seen = new Set();
  for (const item of items) {
    const key = item.id.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      dedup.push(item);
    }
  }

  return {
    available: true,
    items: dedup.sort((a, b) => a.name.localeCompare(b.name)),
    message: dedup.length
      ? `${dedup.length} aplicativo(s) com atualização disponível.`
      : 'Todos os aplicativos monitorados pelo Winget já estão atualizados.',
  };
}

async function upgradeWingetPackage(packageId, onLine = () => {}, onSpawn = null) {
  const id = String(packageId || '').trim();
  if (!id) throw new Error('ID do aplicativo inválido.');
  const wingetExe = await resolveWingetExe();
  onLine(`Atualizando ${id} via Winget...`, 'info');
  return streamExecutable(
    wingetExe,
    [
      'upgrade',
      '--id',
      id,
      '--exact',
      '--silent',
      '--accept-package-agreements',
      '--accept-source-agreements',
      '--disable-interactivity',
    ],
    onLine,
    { onSpawn }
  );
}

module.exports = {
  getCatalog,
  getMergedCatalog,
  getMergedProfiles,
  checkWingetStatus,
  getInstalledCatalogIds,
  searchWingetCatalog,
  installWingetPackage,
  listOutdatedApps,
  upgradeWingetPackage,
  scanOfflineInstallers,
  runOfflineInstaller,
};
