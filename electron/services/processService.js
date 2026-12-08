const { spawn } = require('child_process');
const { runPsJson, runPs } = require('./powershell');
const { launchTool } = require('./launchTool');

const CRITICAL_PROCS = new Set([
  'system', 'idle', 'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass',
  'svchost', 'dwm', 'msmpeng', 'nissrv', 'securityhealthservice', 'fontdrvhost',
  'sihost', 'taskhostw', 'memory compression', 'registry', 'audiodg', 'vmmem',
  'safehub', 'electron', 'node',
]);

const CAUTION_PROCS = new Set([
  'explorer', 'searchindexer', 'searchhost', 'startmenuexperiencehost',
  'shellexperiencehost', 'spoolsv', 'nvcontainer', 'nvdisplay.container',
  'rtkauduService64'.toLowerCase(), 'igfxem', 'runtimebroker', 'ctfmon',
  'msedgewebview2', 'phoneexperiencehost', 'widgets', 'textinputhost',
]);

const OPTIONAL_SERVICES = new Set([
  'diagtrack', 'dmwappushservice', 'mapsbroker', 'retaildemo', 'fax',
  'xblauthmanager', 'xblgamesave', 'xboxgipsvc', 'xboxnetapisvc',
  'sysmain', 'wsearch', 'remoteregistry', 'wisvc', 'werSvc'.toLowerCase(),
  'walletservice', 'workfolderssvc', 'assignedaccessmanagersvc',
]);

const CRITICAL_SERVICES = new Set([
  'wuauserv', 'bits', 'securityhealthservice', 'sppsvc', 'wlansvc',
  'rpcss', 'dcomlaunch', 'rpceptmapper', 'windefend', 'sense', 'mpssvc',
  'bfe', 'dhcp', 'dnscache', 'eventlog', 'plugplay', 'power', 'lsm',
  'samss', 'schedule', 'audiosrv', 'audioendpointbuilder', 'brokerinfrastructure',
  'coremessagingregistrar', 'cryptsvc', 'gpsvc', 'lanmanworkstation',
  'netprofm', 'nsi', 'profsvc', 'stateRepository'.toLowerCase(), 'systemeventsbroker',
  'themes', 'trustedinstaller', 'userManager'.toLowerCase(), 'winmgmt', 'wudfsvc',
]);

const KNOWN_SERVICE_INFO = {
  diagtrack: {
    friendlyName: 'Telemetria e Coleta de Dados Windows',
    impact: 'Pode afetar a coleta de diagnóstico. A necessidade depende da configuração e das políticas do computador.',
  },
  dmwappushservice: {
    friendlyName: 'Mensagens Push de Telemetria (WAP)',
    impact: 'Pode afetar mensagens de gerenciamento do dispositivo e políticas da organização.',
  },
  mapsbroker: {
    friendlyName: 'Gerenciador de Mapas Baixados',
    impact: 'Se desligar: só afeta o app Mapas Offline do Windows.',
  },
  retaildemo: {
    friendlyName: 'Modo Demonstração de Loja',
    impact: 'Se desligar: não muda nada no uso normal (serve apenas para vitrines de loja).',
  },
  fax: {
    friendlyName: 'Serviço de Fax',
    impact: 'Se desligar: os recursos de envio e recebimento de fax deixam de funcionar.',
  },
  xblauthmanager: {
    friendlyName: 'Login da Rede Xbox Live',
    impact: 'Pode impedir o login de jogos e aplicativos que dependem da rede Xbox Live.',
  },
  xblgamesave: {
    friendlyName: 'Salvamento na Nuvem Xbox',
    impact: 'Se desligar: jogos da Xbox/Store param de salvar progresso na nuvem.',
  },
  xboxgipsvc: {
    friendlyName: 'Acessórios e Controles Xbox',
    impact: 'Se desligar: acessórios sem fio proprietários do Xbox podem parar de responder.',
  },
  xboxnetapisvc: {
    friendlyName: 'Rede Multiplayer Xbox',
    impact: 'Se desligar: multiplayer da loja Xbox/Game Pass para de conectar.',
  },
  sysmain: {
    friendlyName: 'Pré-carregamento de Programas (SysMain)',
    impact: 'Gerencia otimizações de carregamento. Desativar pode afetar o desempenho; ter SSD não é motivo suficiente para desligar.',
  },
  wsearch: {
    friendlyName: 'Indexador de Busca de Arquivos (Windows Search)',
    impact: 'Se desligar: alivia o disco/CPU, mas buscas por arquivos no Windows ficam mais lentas.',
  },
  remoteregistry: {
    friendlyName: 'Acesso Remoto ao Registro',
    impact: 'Se desligar: aumenta a segurança impedindo edição do Registro pela rede.',
  },
  wersvc: {
    friendlyName: 'Relatórios de Erro do Windows',
    impact: 'Se desligar: para de gerar e enviar relatórios quando algum programa trava.',
  },
  spooler: {
    friendlyName: 'Serviço de Impressão (Impressoras)',
    impact: 'Se desligar: impressoras e "Imprimir em PDF" param de funcionar até ligar de novo.',
  },
  bthserv: {
    friendlyName: 'Bluetooth do Computador',
    impact: 'Se desligar: fones, caixas de som e dispositivos Bluetooth desconectam.',
  },
  wbiosrvc: {
    friendlyName: 'Biometria / Leitor de Digital (Windows Hello)',
    impact: 'Se desligar: login por digital ou reconhecimento facial para de funcionar.',
  },
  wuauserv: {
    friendlyName: 'Atualizações Automáticas (Windows Update)',
    impact: 'Se desligar: pausa downloads do Windows Update e da Microsoft Store.',
  },
  bits: {
    friendlyName: 'Transferência em Segundo Plano (BITS)',
    impact: 'Se desligar: downloads do Windows Update e Store ficam pausados.',
  },
  windefend: {
    friendlyName: 'Antivírus Windows Defender',
    impact: 'Essencial para proteger o PC contra vírus e arquivos maliciosos.',
  },
  mpssvc: {
    friendlyName: 'Firewall do Windows',
    impact: 'Essencial para proteção de rede do computador.',
  },
  audiosrv: {
    friendlyName: 'Áudio do Windows',
    impact: 'Essencial: sem ele o computador fica sem som.',
  },
};

function classifyProcessSafety(name, pathStr = '', title = '') {
  const low = String(name || '').replace(/\.exe$/i, '').toLowerCase();
  if (CRITICAL_PROCS.has(low)) {
    return { safety: 'critical', safetyLabel: 'Processo protegido', safetyReason: 'Processo do sistema ou ambiente do SafeHub. O encerramento foi bloqueado para evitar interrupções.' };
  }
  if (CAUTION_PROCS.has(low) || /\\windows\\/i.test(pathStr)) {
    return { safety: 'caution', safetyLabel: 'Atenção', safetyReason: 'Recurso do sistema ou driver — feche só se estiver travado.' };
  }
  if (pathStr && title) return { safety: 'safe', safetyLabel: 'Aplicativo com janela', safetyReason: 'O encerramento forçado pode perder arquivos não salvos e interromper tarefas. Prefira fechar pela janela do programa.' };
  return { safety: 'caution', safetyLabel: 'Impacto não identificado', safetyReason: 'Não foi possível confirmar se é um aplicativo, serviço ou dependência. Consumo de RAM não indica que possa ser encerrado.' };
}

function classifyServiceSafety(name) {
  const low = String(name || '').toLowerCase();
  const known = KNOWN_SERVICE_INFO[low] || null;

  if (CRITICAL_SERVICES.has(low)) {
    return {
      safety: 'critical',
      safetyLabel: 'Não mexer',
      safetyReason: known ? known.impact : 'Serviço essencial para rede, segurança ou estabilidade do Windows.',
      friendlyName: known ? known.friendlyName : null,
    };
  }
  if (OPTIONAL_SERVICES.has(low)) {
    return {
      safety: 'caution',
      safetyLabel: 'Avaliar dependências',
      safetyReason: known ? known.impact : 'Recurso com possíveis dependências. Não há garantia de que desligá-lo seja adequado neste computador.',
      friendlyName: known ? known.friendlyName : null,
    };
  }
  return {
    safety: 'caution',
    safetyLabel: 'Depende do uso',
    safetyReason: known ? known.impact : 'Pode afetar impressora, Bluetooth, atualizações ou recursos específicos.',
    friendlyName: known ? known.friendlyName : null,
  };
}

async function listRunningProcesses() {
  const script = `
    $ErrorActionPreference = 'SilentlyContinue'
    $list = @(Get-Process | ForEach-Object {
      $p = ''
      try { $p = $_.Path } catch {}
      [PSCustomObject]@{
        pid = $_.Id
        name = $_.ProcessName
        title = $_.MainWindowTitle
        memoryBytes = [int64]$_.WorkingSet64
        cpuSec = if ($null -ne $_.CPU) { [math]::Round($_.CPU, 1) } else { 0 }
        path = $p
      }
    })
    ConvertTo-Json -InputObject $list -Depth 3 -Compress
  `;
  const raw = await runPsJson(script, { timeoutMs: 15000 });
  const items = Array.isArray(raw) ? raw : raw ? [raw] : [];

  // Group multiple subprocesses of the same app (e.g., Chrome tabs, Antigravity, Brave)
  const grouped = new Map();
  for (const p of items) {
    if (!p || !p.name) continue;
    const key = `${String(p.name).toLowerCase()}|${String(p.path || p.pid).toLowerCase()}`;
    const safetyInfo = classifyProcessSafety(p.name, p.path || '', p.title || '');
    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, {
        pid: p.pid,
        pids: [p.pid],
        processCount: 1,
        name: p.name,
        title: p.title || '',
        memoryBytes: Number(p.memoryBytes) || 0,
        cpuSec: Number(p.cpuSec) || 0,
        path: p.path || '',
        ...safetyInfo,
      });
    } else {
      existing.pids.push(p.pid);
      existing.processCount += 1;
      existing.memoryBytes += Number(p.memoryBytes) || 0;
      existing.cpuSec = Math.round((existing.cpuSec + (Number(p.cpuSec) || 0)) * 10) / 10;
      if (!existing.title && p.title) existing.title = p.title;
      if (!existing.path && p.path) existing.path = p.path;
      const rank = { safe: 0, caution: 1, critical: 2 };
      if (rank[safetyInfo.safety] > rank[existing.safety]) Object.assign(existing, safetyInfo);
    }
  }

  return Array.from(grouped.values()).sort((a, b) => (b.memoryBytes || 0) - (a.memoryBytes || 0));
}

async function killProcess(pid) {
  return killProcessGroup([pid]);
}

async function killProcessGroup(pids = []) {
  const ids = [...new Set((Array.isArray(pids) ? pids : [pids]).map(Number))];
  if (!ids.length || ids.some(id => !Number.isInteger(id) || id <= 4 || id === process.pid)) {
    throw new Error('PID invalido ou protegido.');
  }
  const protectedNames = [...CRITICAL_PROCS].map(name => "'" + name.replace(/'/g, "''") + "'").join(',');
  // Resolve and validate every target before touching any member of the group.
  const script = `
    $ErrorActionPreference = 'Stop'
    $protectedNames = @(${protectedNames})
    $targets = @(foreach ($targetId in @(${ids.join(',')})) { Get-Process -Id $targetId -ErrorAction Stop })
    foreach ($target in $targets) {
      if ($target.Id -le 4 -or $target.Id -eq ${process.pid} -or $protectedNames -contains $target.ProcessName.ToLowerInvariant()) {
        throw ('Processo protegido: ' + $target.ProcessName)
      }
    }
    foreach ($target in $targets) { $target | Stop-Process -Force -ErrorAction Stop }
    [PSCustomObject]@{ ok = $true; count = $targets.Count } | ConvertTo-Json -Compress
  `;
  return runPsJson(script, { timeoutMs: 12000 });
}

async function startProcess(commandLine) {
  const cmd = String(commandLine || '').trim();
  if (!cmd) throw new Error('Informe o nome ou caminho do programa para iniciar.');
  const safe = cmd.replace(/'/g, "''");
  const script = `
    $ErrorActionPreference = 'Stop'
    $proc = Start-Process -FilePath '${safe}' -PassThru
    [PSCustomObject]@{ ok = $true; pid = $proc.Id; name = $proc.ProcessName } | ConvertTo-Json -Compress
  `;
  return runPsJson(script, { timeoutMs: 10000 });
}

async function listServices() {
  const script = `
    $ErrorActionPreference = 'SilentlyContinue'
    $cimOk = $false
    $svcs = @()
    try {
      $svcs = @(Get-CimInstance Win32_Service -OperationTimeoutSec 5 -ErrorAction Stop | ForEach-Object {
        [PSCustomObject]@{
          name = $_.Name
          displayName = $_.DisplayName
          state = $_.State
          startMode = $_.StartMode
          description = $_.Description
        }
      })
      $cimOk = $true
    } catch {}

    if (-not $cimOk -or $svcs.Count -eq 0) {
      $svcs = @(Get-Service | ForEach-Object {
        [PSCustomObject]@{
          name = $_.Name
          displayName = $_.DisplayName
          state = "$($_.Status)"
          startMode = "$($_.StartType)"
          description = ''
        }
      })
    }
    ConvertTo-Json -InputObject $svcs -Depth 3 -Compress
  `;
  const raw = await runPsJson(script, { timeoutMs: 20000 });
  const items = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const order = { safe: 1, caution: 2, critical: 3 };
  return items
    .map((s) => ({ ...s, ...classifyServiceSafety(s.name) }))
    .sort((a, b) => {
      const oa = order[a.safety] || 9;
      const ob = order[b.safety] || 9;
      if (oa !== ob) return oa - ob;
      return String(a.displayName || a.name).localeCompare(String(b.displayName || b.name));
    });
}

async function controlService(serviceName, action, forceRisk = false) {
  const name = String(serviceName || '').trim();
  if (!name || /[*?\[\]\x00-\x1f]/.test(name)) throw new Error('Nome do serviço inválido. Selecione um serviço específico, sem curingas.');
  const destructive = ['stop', 'disabled', 'disable_stop', 'manual'].includes(action);
  const assessment = classifyServiceSafety(name);
  if (destructive && assessment.safety === 'critical') {
    throw new Error(`O serviço "${name}" é crítico para o Windows e não pode ser desligado pelo SafeHub.`);
  }
  if (destructive && !forceRisk) throw new Error('Confirme o impacto antes de alterar este serviço.');
  const safeName = name.replace(/'/g, "''");
  let cmd = '';
  switch (action) {
    case 'start':
      cmd = `Start-Service -Name '${safeName}' -ErrorAction Stop`;
      break;
    case 'stop':
      cmd = `Stop-Service -Name '${safeName}' -ErrorAction Stop`;
      break;
    case 'auto':
      cmd = `Set-Service -Name '${safeName}' -StartupType Automatic -ErrorAction Stop`;
      break;
    case 'manual':
      cmd = `Set-Service -Name '${safeName}' -StartupType Manual -ErrorAction Stop`;
      break;
    case 'disabled':
      cmd = `Set-Service -Name '${safeName}' -StartupType Disabled -ErrorAction Stop`;
      break;
    case 'enable_start':
      cmd = `Set-Service -Name '${safeName}' -StartupType Automatic -ErrorAction Stop; Start-Service -Name '${safeName}' -ErrorAction Stop`;
      break;
    case 'disable_stop':
      cmd = `Stop-Service -Name '${safeName}' -ErrorAction Stop; Set-Service -Name '${safeName}' -StartupType Disabled -ErrorAction Stop`;
      break;
    default:
      throw new Error(`Ação inválida: ${action}`);
  }
  if (destructive) {
    cmd = `
      $svc = Get-Service -Name '${safeName}' -ErrorAction Stop
      if (@($svc.DependentServices | Where-Object Status -eq 'Running').Count -gt 0) { throw 'Existem servicos dependentes em execucao. Alteracao bloqueada.' }
    ` + cmd;
  }
  const res = await runPs("$ErrorActionPreference = 'Stop'\n" + cmd, { timeoutMs: 20000 });
  if (res.code !== 0) {
    const err = res.stderr || 'Falha ao controlar serviço.';
    if (/access|acesso|privilege|permiss|5/i.test(err)) {
      throw new Error('Permissão negada: execute o SafeHub como Administrador para alterar serviços.');
    }
    throw new Error(err);
  }
  return { ok: true };
}

async function listRestorePoints() {
  const script = `
    $ErrorActionPreference = 'SilentlyContinue'
    $list = @()
    try {
      $rps = @(Get-ComputerRestorePoint -ErrorAction Stop | Sort-Object SequenceNumber -Descending)
      foreach ($rp in $rps) {
        $dt = ''
        try {
          $dt = [System.Management.ManagementDateTimeConverter]::ToDateTime($rp.CreationTime).ToString('yyyy-MM-dd HH:mm')
        } catch {
          $dt = "$($rp.CreationTime)"
        }
        $list += [PSCustomObject]@{
          sequenceNumber = $rp.SequenceNumber
          description = $rp.Description
          creationTime = $dt
          type = $rp.RestorePointType
        }
      }
    } catch {}
    ConvertTo-Json -InputObject $list -Depth 3 -Compress
  `;
  const raw = await runPsJson(script, { timeoutMs: 15000 });
  return Array.isArray(raw) ? raw : raw ? [raw] : [];
}

function openSystemRestoreWizard() {
  return launchTool('rstrui.exe');
}

module.exports = {
  classifyProcessSafety,
  classifyServiceSafety,
  listRunningProcesses,
  killProcess,
  killProcessGroup,
  startProcess,
  listServices,
  controlService,
  listRestorePoints,
  openSystemRestoreWizard,
};

