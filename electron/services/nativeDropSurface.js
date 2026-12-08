const { spawn } = require('child_process');
const path = require('path');
const { StringDecoder } = require('string_decoder');

function normalizeBounds(value) {
  if (!value?.enabled) return { enabled: false };
  if (!['x', 'y', 'width', 'height'].every(key => Number.isFinite(value[key]))) throw new Error('Área de arquivos inválida.');
  const rect = Object.fromEntries(['x', 'y', 'width', 'height'].map(key => [key, Math.round(value[key])]));
  if (rect.x < 0 || rect.y < 0 || rect.width < 1 || rect.height < 1 || Object.values(rect).some(number => number > 20000)) throw new Error('Área de arquivos fora dos limites.');
  const color = (input, fallback) => /^#[a-f0-9]{6}$/i.test(input || '') ? input : fallback;
  return { enabled: true, ...rect, background: color(value.background, '#161e2e'), foreground: color(value.foreground, '#ffffff') };
}

function createNativeDropSurface({ onEvent, spawnProcess = spawn, platform = process.platform }) {
  let child = null, current = { enabled: false }, owner = null, ready = false, timeout = null;
  function send() { if (ready && child?.stdin.writable) child.stdin.write(`${JSON.stringify(current)}\n`); }
  function stop() {
    clearTimeout(timeout);
    ready = false; current = { enabled: false }; owner = null;
    const previous = child; child = null;
    previous?.stdin.end();
    previous?.kill();
  }
  function update(window, value) {
    if (platform !== 'win32') return { supported: false };
    if (value?.dispose) { stop(); return { supported: true }; }
    current = normalizeBounds(value);
    if (!current.enabled) { send(); return { supported: true }; }
    if (owner && owner !== window) stop();
    owner = window;
    if (!child) {
      const handle = window.getNativeWindowHandle();
      const nativeId = handle.length === 8 ? handle.readBigUInt64LE().toString() : handle.readUInt32LE().toString();
      const script = path.join(__dirname.replace('app.asar', 'app.asar.unpacked'), 'nativeDropSurface.ps1');
      const executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const processChild = spawnProcess(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA', '-File', script, '-ParentHandle', nativeId], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      child = processChild;
      const decoder = new StringDecoder('utf8');
      let pending = '';
      const fail = message => { if (child !== processChild) return; onEvent({ type: 'error', message }); stop(); };
      timeout = setTimeout(() => fail('A área nativa de arquivos não iniciou. Confira se o Windows PowerShell está disponível.'), 15000);
      processChild.stdin.on('error', () => {});
      processChild.stdout.on('data', chunk => {
        if (child !== processChild) return;
        pending += decoder.write(chunk);
        if (pending.length > 4 * 1024 * 1024) { fail('A lista de arquivos recebida excedeu o limite.'); return; }
        let index;
        while ((index = pending.indexOf('\n')) >= 0) {
          const line = pending.slice(0, index).trim(); pending = pending.slice(index + 1);
          if (!line) continue;
          try {
            const event = JSON.parse(line);
            if (event.type === 'ready') { clearTimeout(timeout); ready = true; send(); onEvent({ type: 'ready' }); }
            else if (event.type === 'positioned' && current.enabled) onEvent({ type: 'positioned' });
            else if (event.type === 'files' && current.enabled && Array.isArray(event.files) && event.files.length <= 100 && event.files.every(file => typeof file === 'string' && file.length <= 32767 && !/[\0\r\n]/.test(file))) onEvent({ type: 'files', files: event.files });
            else if (event.type === 'error') fail('Não foi possível ativar a área nativa para arrastar arquivos.');
          } catch { fail('Resposta inválida da área de arquivos.'); }
        }
      });
      processChild.stderr.on('data', () => fail('O Windows não conseguiu iniciar a área nativa de arquivos.'));
      processChild.on('error', () => fail('Não foi possível iniciar a área nativa de arquivos.'));
      processChild.on('exit', () => { if (child === processChild) { clearTimeout(timeout); child = null; ready = false; onEvent({ type: 'unavailable' }); } });
    }
    send();
    return { supported: true, ready };
  }
  return { update, stop };
}
module.exports = { createNativeDropSurface, normalizeBounds };
