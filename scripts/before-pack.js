const { execFileSync } = require('child_process');
const path = require('path');
module.exports = async function beforePack(context) {
  if (context.electronPlatformName !== 'win32' || context.arch !== 1) throw new Error('The bundled ClamAV engine requires a Windows x64 build.');
  execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'prepare-clamav.ps1')], { stdio: 'inherit', windowsHide: true });
};
