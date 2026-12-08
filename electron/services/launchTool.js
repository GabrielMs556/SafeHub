const { spawn } = require('child_process');

function launchTool(executable, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { detached: true, stdio: 'ignore', windowsHide: false });
    child.once('error', () => reject(new Error('Não foi possível abrir a ferramenta do Windows. Ela pode não estar disponível neste computador.')));
    child.once('spawn', () => { child.unref(); resolve({ launched: true }); });
  });
}
module.exports = { launchTool };
