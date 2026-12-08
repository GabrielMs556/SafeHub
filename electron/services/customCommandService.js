const { runPs } = require('./powershell');

function validateCommand(command) {
  if (typeof command !== 'string' || !command.trim()) {
    throw new Error('Cole um comando antes de executar.');
  }
  if (command.length > 8000 || command.includes('\0')) {
    throw new Error('O comando deve ter até 8.000 caracteres e não pode conter caracteres nulos.');
  }
  return command;
}

async function launch(command, { prefix = '', tracked = false, keepOpen = true } = {}) {
  validateCommand(command);
  // Encode the entire script, preserving quotes, newlines and accents.
  const script = `
$Host.UI.RawUI.WindowTitle = 'SafeHub - PowerShell Administrador'
Write-Host 'Executando comando enviado pelo SafeHub:' -ForegroundColor Cyan
${prefix}
${tracked ? `try {\n& {\n${command}\n}\n} finally { [SafeHubConsoleBridge]::Complete() }` : command}
`;
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  // The elevated process receives only an encoded script; no user text is
  // interpolated into the launcher. Keep its command line below Windows' limit.
  if (encoded.length > 30000) throw new Error('Comando muito longo para abrir o PowerShell. Reduza o texto.');
  const result = await runPs(`
try {
  $exe = Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'
  Start-Process -FilePath $exe -Verb RunAs -WindowStyle Normal -ArgumentList '-NoProfile ${keepOpen ? '-NoExit ' : ''}-EncodedCommand ${encoded}' -ErrorAction Stop | Out-Null
} catch {
  if ($_.Exception.NativeErrorCode -eq 1223 -or $_.Exception.InnerException.NativeErrorCode -eq 1223) { exit 1223 }
  Write-Error $_
  exit 1
}
`, { timeoutMs: 0 });
  if (result.code === 1223) return { cancelled: true };
  if (result.code !== 0) throw new Error(result.stderr || 'Não foi possível abrir o PowerShell como administrador.');
  return { launched: true };
}

module.exports = { validateCommand, launch };
