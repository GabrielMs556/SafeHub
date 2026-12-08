const net = require('net');
const crypto = require('crypto');
const path = require('path');
const { spawn } = require('child_process');
const { StringDecoder } = require('string_decoder');
const { normalizeBounds } = require('./nativeDropSurface');

// The elevated app launches a medium-integrity OLE receiver using the desktop
// user's token. Its only authority is to return file paths through this local,
// random-token-authenticated connection; the scanner still validates every path.
function createDesktopDropReceiver({ onEvent, spawnProcess = spawn, platform = process.platform, getIsElevated = async () => true }) {
  let current = { enabled: false }, owner = null, server = null, socket = null, launcher = null;
  let starting = null, timeout = null, ready = false, generation = 0;
  const connections = new Set();
  function send() { if (ready && socket?.writable) socket.write(`${JSON.stringify(current)}\n`); }
  function stop() {
    generation++; clearTimeout(timeout); timeout = null;
    current = { enabled: false }; ready = false; owner = null; starting = null;
    for (const connection of connections) connection.destroy();
    connections.clear(); socket = null;
    server?.close(); server = null;
    launcher?.kill(); launcher = null;
  }
  async function start(window) {
    const attempt = generation;
    const elevated = await getIsElevated();
    if (attempt !== generation) return;
    const token = crypto.randomBytes(32).toString('hex');
    const active = () => attempt === generation;
    const fail = message => { if (!active()) return; stop(); onEvent({ type: 'error', message }); };
    const listener = net.createServer(connection => {
      if (!active()) { connection.destroy(); return; }
      connections.add(connection);
      connection.setNoDelay(true);
      connection.setTimeout(5000, () => { if (!authenticated) connection.destroy(); });
      const decoder = new StringDecoder('utf8');
      let authenticated = false, pending = '';
      connection.on('error', () => {});
      connection.on('close', () => {
        connections.delete(connection);
        if (active() && connection === socket) fail('A recepção de arquivos foi encerrada. Reabra a aba para tentar novamente.');
      });
      connection.on('data', chunk => {
        if (!active()) return;
        pending += decoder.write(chunk);
        if (pending.length > (authenticated ? 4 * 1024 * 1024 : 4096)) { connection.destroy(); return; }
        let index;
        while ((index = pending.indexOf('\n')) >= 0) {
          const line = pending.slice(0, index); pending = pending.slice(index + 1);
          let event;
          try { event = JSON.parse(line); } catch { connection.destroy(); return; }
          if (!authenticated) {
            if (event.token !== token || socket) { connection.destroy(); return; }
            authenticated = true; socket = connection; connection.setTimeout(0);
            listener.close();
            continue;
          }
          if (event.type === 'ready') {
            if (event.elevated !== false) { fail('O receptor de arquivos precisa iniciar como usuário padrão. O SafeHub permanece como administrador.'); return; }
            if (event.parentFound === false) { fail('O receptor não encontrou a janela do SafeHub na área de trabalho do Explorador.'); return; }
            clearTimeout(timeout); ready = true; send(); onEvent({ type: 'ready', elevated: false });
          } else if (event.type === 'positioned' && current.enabled) onEvent({ type: 'positioned' });
          else if (event.type === 'wheel' && ready && current.enabled && Number.isFinite(event.deltaX) && Number.isFinite(event.deltaY)
            && Math.abs(event.deltaX) <= 1200 && Math.abs(event.deltaY) <= 1200) onEvent({ type: 'wheel', deltaX: event.deltaX, deltaY: event.deltaY });
          else if (event.type === 'drag' && ready && typeof event.active === 'boolean') onEvent({ type: 'drag', active: current.enabled && event.active });
          else if (event.type === 'files' && ready && current.enabled && Array.isArray(event.files) && event.files.length > 0 && event.files.length <= 100
            && event.files.every(file => typeof file === 'string' && file.length <= 32767 && !/[\0\r\n]/.test(file))) onEvent({ type: 'files', files: event.files });
          else if (event.type === 'error') { fail(`Não foi possível receber arquivos: ${String(event.message || 'erro do receptor').slice(0, 400)}`); return; }
        }
      });
    });
    server = listener;
    await new Promise((resolve, reject) => {
      listener.once('error', reject);
      listener.listen(0, '127.0.0.1', resolve);
    });
    if (!active()) { listener.close(); return; }
    listener.on('error', () => fail('Não foi possível iniciar a comunicação local com o campo de arquivos.'));
    const handle = window.getNativeWindowHandle();
    const nativeId = handle.length === 8 ? handle.readBigUInt64LE().toString() : handle.readUInt32LE().toString();
    const script = path.join(__dirname.replace('app.asar', 'app.asar.unpacked'), 'nativeDropSurface.ps1');
    const executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    timeout = setTimeout(() => fail('O receptor de arquivos não iniciou com as permissões do Explorador. Confira se o Explorador do Windows está aberto.'), 20000);
    const child = spawnProcess(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA', '-File', script,
      '-ParentHandle', nativeId, ...(elevated ? ['-LaunchDesktopUser'] : []), '-Port', String(listener.address().port), '-Token', token], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    launcher = child;
    let errorText = '';
    child.stdout.on('data', () => {});
    child.stderr.on('data', chunk => { errorText = (errorText + chunk.toString()).slice(-1200); });
    child.on('error', () => fail('Não foi possível iniciar o receptor de arquivos com usuário padrão.'));
    child.on('exit', code => { if (active() && code !== 0) fail(`Não foi possível iniciar o campo de arquivos (${code}). ${errorText.slice(0, 400)}`); });
  }
  async function update(window, value) {
    if (platform !== 'win32') return { supported: false };
    if (value?.dispose) { stop(); return { supported: true }; }
    if (owner && owner !== window) stop();
    owner = window; current = normalizeBounds(value);
    if (!current.enabled) { send(); return { supported: true, ready }; }
    if (!server && !starting) starting = start(window).catch(error => { stop(); onEvent({ type: 'error', message: `Falha ao iniciar a recepção de arquivos: ${error.message}` }); });
    await starting;
    send();
    return { supported: true, ready };
  }
  return { update, stop };
}
module.exports = { createDesktopDropReceiver };
