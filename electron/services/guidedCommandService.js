const net = require('net');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const commands = require('./powershellCommands');
const customCommandService = require('./customCommandService');
const { gzipSync } = require('zlib');
const { validateSteps, prepare } = require('./commandPlan');
const PromptMatcher = require('./promptMatcher');

const sessions = new Map();
const bridgeSource = fs.readFileSync(path.join(__dirname, 'consoleInputBridge.cs'), 'utf8');

function getPreset(id) {
  const preset = commands.find(item => item.id === id);
  if (!preset) throw new Error('Comando não encontrado.');
  customCommandService.validateCommand(preset.command);
  validateSteps(preset);
  return preset;
}

function getSession(id) {
  const session = sessions.get(id);
  if (!session) throw new Error('Sessão encerrada. Execute o comando novamente.');
  return session;
}

function snapshot(id) {
  const s = getSession(id);
  return { state: s.state, next: s.next, total: s.actions.length, autoPaused: s.autoPaused,
    message: s.message, waitingFor: s.actions[s.next]?.waitFor || null,
    automatic: Boolean(s.actions[s.next]?.waitFor) };
}

function disconnect(id) {
  const s = sessions.get(id);
  if (!s) return;
  s.state = 'disconnected';
  clearTimeout(s.promptTimer);
  clearTimeout(s.matchTimer);
  s.rejectPending?.(new Error('A conexão com o PowerShell foi encerrada.'));
  for (const socket of s.sockets) socket.destroy();
  s.server.close();
  sessions.delete(id);
}

function preparePreset(id, selections) { return prepare(getPreset(id), selections); }

function waitForNext(s, sessionId) {
  clearTimeout(s.promptTimer);
  if (s.state !== 'active' || s.autoPaused || !s.actions[s.next]?.waitFor) return;
  s.promptTimer = setTimeout(() => {
    s.autoPaused = true;
    s.message = 'A pergunta esperada não apareceu no prazo. Automação pausada; confira o PowerShell.';
  }, s.actions[s.next].timeoutMs);
  tryAuto(s, sessionId);
}

function tryAuto(s, sessionId) {
  const action = s.actions[s.next];
  if (s.state !== 'active' || s.autoPaused || s.rejectPending || !action?.waitFor || !s.matcher.match(action.waitFor)) return;
  clearTimeout(s.matchTimer);
  // Wait for a stable screen; do not answer a partly printed menu.
  s.matchTimer = setTimeout(async () => {
    if (s.state !== 'active' || s.autoPaused || s.rejectPending || s.actions[s.next] !== action || !s.matcher.match(action.waitFor)) return;
    try { await sendAction(sessionId, s.next, true); }
    catch (error) { s.autoPaused = true; s.message = error.message; }
  }, 350);
}

async function launch(id, selections = {}) {
  const preset = preparePreset(id, selections);
  if (sessions.size >= 4) throw new Error('Feche uma das janelas de passos antes de iniciar outra execução.');
  const sessionId = crypto.randomBytes(24).toString('hex');
  const token = crypto.randomBytes(32).toString('hex');
  const name = `safehub-${sessionId}`;
  const s = {
    state: 'connecting', next: 0, socket: null, sockets: new Set(),
    actions: preset.steps.flatMap(step => step.actions),
    matcher: new PromptMatcher(), autoPaused: false, message: '',
  };
  let readyResolve;
  const ready = new Promise(resolve => { readyResolve = resolve; });
  const finish = (state) => {
    s.state = state;
    clearTimeout(s.promptTimer);
    clearTimeout(s.matchTimer);
    s.rejectPending?.(new Error('O comando terminou ou a janela do PowerShell foi fechada.'));
    readyResolve();
  };
  s.server = net.createServer(socket => {
    s.sockets.add(socket);
    socket.setEncoding('utf8');
    let authenticated = false;
    let buffer = '';
    const authTimer = setTimeout(() => socket.destroy(), 5000);
    socket.on('data', chunk => {
      buffer += chunk;
      if (buffer.length > 131072) return socket.destroy();
      let newline;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline).replace(/\r$/, '');
        buffer = buffer.slice(newline + 1);
        if (!authenticated) {
          if (line !== token || s.socket) return socket.destroy();
          authenticated = true;
          clearTimeout(authTimer);
          s.socket = socket;
        } else if (line === 'READY') {
          s.state = 'active';
          waitForNext(s, sessionId);
          readyResolve();
        } else if (line.startsWith('SCREEN:')) {
          s.matcher.observe(Buffer.from(line.slice(7), 'base64').toString('utf8'));
          tryAuto(s, sessionId);
        } else if (line === 'CAPTURE_ERROR') {
          s.autoPaused = true;
          s.message = 'Não foi possível ler este console. Automação pausada; responda diretamente no PowerShell.';
          clearTimeout(s.promptTimer);
        } else if (line === 'DONE') {
          finish('finished');
        } else if (line === 'OK') {
          s.resolvePending?.();
        } else if (line === 'ERROR') {
          s.state = 'disconnected';
          s.rejectPending?.(new Error('Não foi possível enviar a resposta ao console. Responda diretamente no PowerShell.'));
          socket.destroy();
        }
      }
    });
    socket.on('error', () => {});
    socket.on('close', () => {
      clearTimeout(authTimer);
      s.sockets.delete(socket);
      if (s.socket === socket && s.state !== 'finished') finish('disconnected');
    });
  });
  s.server.maxConnections = 4;
  // Observe server errors even after listen has completed.
  s.server.on('error', () => finish('disconnected'));
  sessions.set(sessionId, s);
  try {
    await new Promise((resolve, reject) => {
      s.server.once('error', reject);
      s.server.listen(`\\\\.\\pipe\\${name}`, () => {
        s.server.removeListener('error', reject);
        resolve();
      });
    });
    const source = gzipSync(Buffer.from(bridgeSource, 'utf8')).toString('base64');
    const prefix = `try {\n$bytes = [Convert]::FromBase64String('${source}')\n$memory = [IO.MemoryStream]::new($bytes, 0, $bytes.Length)\n$gzip = [IO.Compression.GZipStream]::new($memory, [IO.Compression.CompressionMode]::Decompress)\n$reader = [IO.StreamReader]::new($gzip, [Text.Encoding]::UTF8)\ntry { Add-Type -TypeDefinition $reader.ReadToEnd() -ErrorAction Stop } finally { $reader.Dispose() }\n[SafeHubConsoleBridge]::Start('${name}', '${token}')\n} catch { Write-Host $_ -ForegroundColor Red; return }`;
    const result = await customCommandService.launch(preset.command, { prefix, tracked: true, keepOpen: !preset.closeOnFinish });
    if (result.cancelled) { disconnect(sessionId); return result; }
    let timer;
    await Promise.race([ready, new Promise(resolve => { timer = setTimeout(resolve, 20000); })]);
    clearTimeout(timer);
    if (s.state === 'connecting') {
      throw new Error('O PowerShell abriu, mas a conexão dos passos não foi estabelecida. Confira a janela do terminal e responda por lá.');
    }
    return { launched: true, sessionId, ...snapshot(sessionId) };
  } catch (error) {
    disconnect(sessionId);
    throw error;
  }
}

async function sendAction(id, index, automatic = false) {
  const s = getSession(id);
  if (s.state !== 'active' || !s.socket || s.socket.destroyed) throw new Error('O PowerShell não está disponível para receber respostas.');
  if (s.rejectPending) throw new Error('Aguarde o envio anterior.');
  if (!Number.isInteger(index) || index !== s.next || !s.actions[index]) throw new Error('Envie as respostas na ordem dos passos.');
  const action = s.actions[index];
  if (!automatic && action.waitFor && !s.autoPaused) throw new Error('Esta resposta será enviada automaticamente quando a pergunta aparecer.');
  clearTimeout(s.promptTimer);
  clearTimeout(s.matchTimer);
  s.matcher.consumed();
  const text = action.input + (action.enter ? '\r' : '');
  await new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      s.resolvePending = null;
      s.rejectPending = null;
    };
    const timer = setTimeout(() => {
      cleanup();
      // Delivery is uncertain: disconnect instead of risking a duplicate input.
      s.state = 'disconnected';
      s.socket.destroy();
      reject(new Error('Sem confirmação de envio. Não repita a resposta pelo app; confira o PowerShell.'));
    }, 5000);
    s.resolvePending = () => { cleanup(); s.next++; waitForNext(s, id); resolve(); };
    s.rejectPending = error => { cleanup(); reject(error); };
    s.socket.write(Buffer.from(text, 'utf8').toString('base64') + '\n');
  });
  return snapshot(id);
}

function disconnectAll() {
  for (const id of sessions.keys()) disconnect(id);
}

module.exports = { commands, getPreset, preparePreset, launch, sendAction, snapshot, disconnect, disconnectAll };
