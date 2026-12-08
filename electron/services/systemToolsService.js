const { spawn } = require('child_process');
const { runPsJson, runPs } = require('./powershell');
const { launchTool } = require('./launchTool');

function sanitizePsLiteral(str) {
  return String(str ?? '').replace(/'/g, "''");
}

function validateUsername(username) {
  const trimmed = String(username || '').trim();
  if (!trimmed) throw new Error('Informe o nome de usuário.');
  if (trimmed.length > 20) throw new Error('O nome de usuário deve ter no máximo 20 caracteres.');
  if (/[\\/\[\]:;|=,+*?<>@"]/.test(trimmed)) {
    throw new Error('O nome de usuário contém caracteres inválidos para o Windows.');
  }
  if (/^\.+$/.test(trimmed) || trimmed.endsWith('.')) {
    throw new Error('O nome de usuário não pode terminar com ponto.');
  }
  return trimmed;
}

async function listLocalUsers() {
  const script = `
    $ErrorActionPreference = 'SilentlyContinue'
    $users = @()
    $adminGroupSid = 'S-1-5-32-544'
    $adminMembers = @()
    try {
      $adminGroup = Get-LocalGroup -SID $adminGroupSid -ErrorAction Stop
      $adminMembers = @(Get-LocalGroupMember -Group $adminGroup.Name -ErrorAction SilentlyContinue | ForEach-Object {
        $n = "$($_.Name)"
        if ($n.Contains('\\')) { $n.Split('\\')[-1] } else { $n }
      })
    } catch {}

    try {
      $local = Get-LocalUser -ErrorAction Stop
      foreach ($u in $local) {
        $users += [PSCustomObject]@{
          name = $u.Name
          fullName = $u.FullName
          description = $u.Description
          enabled = [bool]$u.Enabled
          passwordRequired = [bool]$u.PasswordRequired
          passwordExpires = if ($u.PasswordExpires) { $u.PasswordExpires.ToString('yyyy-MM-dd') } else { 'Nunca' }
          lastLogon = if ($u.LastLogon) { $u.LastLogon.ToString('yyyy-MM-dd HH:mm') } else { 'Nunca' }
          isAdmin = ($adminMembers -contains $u.Name)
          isCurrent = ($u.Name -eq $env:USERNAME)
        }
      }
    } catch {
      try {
        $wmiUsers = Get-CimInstance Win32_UserAccount -Filter 'LocalAccount=True' -OperationTimeoutSec 3 -ErrorAction Stop
        foreach ($wu in $wmiUsers) {
          $users += [PSCustomObject]@{
            name = $wu.Name
            fullName = $wu.FullName
            description = $wu.Description
            enabled = (-not [bool]$wu.Disabled)
            passwordRequired = [bool]$wu.PasswordRequired
            passwordExpires = if ($wu.PasswordExpires) { 'Sim' } else { 'Nunca' }
            lastLogon = 'N/D'
            isAdmin = ($adminMembers -contains $wu.Name)
            isCurrent = ($wu.Name -eq $env:USERNAME)
          }
        }
      } catch {}
    }

    ConvertTo-Json -InputObject $users -Depth 4 -Compress
  `;
  const res = await runPsJson(script, { timeoutMs: 15000 });
  return Array.isArray(res) ? res : res ? [res] : [];
}

async function createLocalUser({
  username,
  fullName = '',
  description = '',
  password = '',
  isAdmin = false,
  passwordNeverExpires = true,
  userCannotChangePassword = false,
}) {
  const cleanUser = validateUsername(username);
  const b64Pass = Buffer.from(String(password || ''), 'utf8').toString('base64');

  const script = `
    $ErrorActionPreference = 'Stop'
    $uname = '${sanitizePsLiteral(cleanUser)}'
    $fname = '${sanitizePsLiteral(fullName)}'
    $desc = '${sanitizePsLiteral(description)}'
    $isAdm = ${isAdmin ? '$true' : '$false'}
    $neverExp = ${passwordNeverExpires ? '$true' : '$false'}
    $noChange = ${userCannotChangePassword ? '$true' : '$false'}
    $rawPass = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${b64Pass}'))

    if ($rawPass.Length -gt 0) {
      $secPass = ConvertTo-SecureString $rawPass -AsPlainText -Force
      $params = @{
        Name = $uname
        Password = $secPass
        PasswordNeverExpires = $neverExp
        UserMayNotChangePassword = $noChange
      }
      if ($fname) { $params.FullName = $fname }
      if ($desc) { $params.Description = $desc }
      New-LocalUser @params | Out-Null
    } else {
      $params = @{
        Name = $uname
        NoPassword = $true
        PasswordNeverExpires = $neverExp
        UserMayNotChangePassword = $noChange
      }
      if ($fname) { $params.FullName = $fname }
      if ($desc) { $params.Description = $desc }
      New-LocalUser @params | Out-Null
    }

    # Add to Users group (S-1-5-32-545) and optionally Administrators (S-1-5-32-544)
    try {
      $usersGroup = Get-LocalGroup -SID 'S-1-5-32-545' -ErrorAction SilentlyContinue
      if ($usersGroup) { Add-LocalGroupMember -Group $usersGroup.Name -Member $uname -ErrorAction SilentlyContinue }
    } catch {}

    if ($isAdm) {
      $admGroup = Get-LocalGroup -SID 'S-1-5-32-544'
      Add-LocalGroupMember -Group $admGroup.Name -Member $uname
    }

    [PSCustomObject]@{ ok = $true; username = $uname; isAdmin = $isAdm } | ConvertTo-Json -Compress
  `;

  try {
    const res = await runPsJson(script, { timeoutMs: 20000 });
    if (!res?.ok) throw new Error('Não foi possível confirmar a criação do usuário. Atualize a lista antes de tentar novamente.');
    return res;
  } catch (err) {
    const msg = String(err.message || err);
    if (msg.includes('5') || /acesso negado|access is denied|administrator|eleva/i.test(msg)) {
      throw new Error('Permissão negada: execute o SafeHub como Administrador para criar usuários locais.');
    }
    throw err;
  }
}

async function setLocalUserEnabled(username, enabled) {
  const cleanUser = validateUsername(username);
  const script = `
    $ErrorActionPreference = 'Stop'
    $uname = '${sanitizePsLiteral(cleanUser)}'
    if ($uname -eq $env:USERNAME -and -not ${enabled ? '$true' : '$false'}) {
      throw 'Não é possível desativar o usuário atualmente logado.'
    }
    if (${enabled ? '$true' : '$false'}) {
      Enable-LocalUser -Name $uname
    } else {
      Disable-LocalUser -Name $uname
    }
    [PSCustomObject]@{ ok = $true } | ConvertTo-Json -Compress
  `;
  return runPsJson(script, { timeoutMs: 15000 });
}

async function launchWindowsReset(mode) {
  switch (mode) {
    case 'systemreset': {
      // Opens official Windows "Reset this PC" wizard (user chooses Keep files or Remove everything)
      await launchTool('systemreset.exe');
      return { launched: true, message: 'Assistente oficial de Restauração do Windows (systemreset) aberto.' };
    }
    case 'cleanpc': {
      // Opens Fresh Start / Clean PC wizard
      await launchTool('systemreset.exe', ['-cleanpc']);
      return { launched: true, message: 'Assistente de Reinstalação Limpa do Windows (Fresh Start) aberto.' };
    }
    case 'recovery_settings': {
      await runPs('Start-Process "ms-settings:recovery"', { timeoutMs: 10000 });
      return { launched: true, message: 'Configurações de Recuperação do Windows abertas.' };
    }
    case 'winre': {
      const res = await runPs('shutdown.exe /r /o /t 0', { timeoutMs: 10000 });
      if (res.code !== 0) {
        throw new Error(res.stderr || 'Não foi possível agendar reinicialização para o WinRE (tente como Administrador).');
      }
      return { launched: true, message: 'Reinicialização para o Ambiente de Recuperação (WinRE) solicitada ao Windows. Aplicativos com trabalho não salvo podem impedir a reinicialização.' };
    }
    default:
      throw new Error(`Modo de restauração desconhecido: ${mode}`);
  }
}

async function createRestorePoint(description = 'SafeHub - Ponto de Restauração') {
  const safeDesc = sanitizePsLiteral(String(description).slice(0, 120));
  const script = `
    $ErrorActionPreference = 'Stop'
    $drive = "$env:SystemDrive\\"
    try {
      Enable-ComputerRestore -Drive $drive -ErrorAction SilentlyContinue
    } catch {}
    Checkpoint-Computer -Description '${safeDesc}' -RestorePointType 'MODIFY_SETTINGS'
    [PSCustomObject]@{ ok = $true; description = '${safeDesc}' } | ConvertTo-Json -Compress
  `;
  try {
    return await runPsJson(script, { timeoutMs: 45000 });
  } catch (err) {
    const msg = String(err.message || err);
    if (/access|acesso negado|administrator|eleva|0x80070005/i.test(msg)) {
      throw new Error('Permissão negada: execute o SafeHub como Administrador para criar Pontos de Restauração.');
    }
    if (/frequency|1440|24 hours|minutos/i.test(msg)) {
      throw new Error('O Windows limita pontos de restauração frequentes (intervalo mínimo recente já possui ponto criado).');
    }
    throw err;
  }
}

module.exports = {
  listLocalUsers,
  createLocalUser,
  setLocalUserEnabled,
  launchWindowsReset,
  createRestorePoint,
};
