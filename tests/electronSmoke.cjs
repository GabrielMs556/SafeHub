// Isolated compatibility check: no maintenance IPC, scans, installs or user data.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'safehub-electron-smoke-'));
app.setPath('userData', temporary);
app.setPath('sessionData', temporary);
app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, webPreferences: {
    sandbox: true, contextIsolation: true, nodeIntegration: false,
    preload: path.join(__dirname, '..', 'electron', 'preload.js'),
  } });
  let preloadError;
  window.webContents.on('preload-error', (_event, _file, error) => { preloadError = error; });
  const timer = setTimeout(() => { console.error('Electron smoke timed out'); app.exit(1); }, 15000);
  try {
    await window.loadURL('data:text/html,<html><body>SafeHub isolated compatibility check</body></html>');
    if (preloadError) throw preloadError;
    const result = await window.webContents.executeJavaScript(`({
      bridge: typeof window.apexAPI?.health?.getSnapshot === 'function',
      fileBridge: typeof window.apexAPI?.security?.droppedFilePath === 'function',
      nodeHidden: typeof require === 'undefined' && typeof process === 'undefined'
    })`);
    if (!result.bridge || !result.fileBridge || !result.nodeHidden) throw Error(JSON.stringify(result));
    console.log(`PASS Electron ${process.versions.electron}: sandboxed preload and file bridge available; Node hidden.`);
    window.destroy(); clearTimeout(timer); app.exit(0);
  } catch (error) { console.error(error); window.destroy(); clearTimeout(timer); app.exit(1); }
});
