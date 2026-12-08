import { escapeHtml, showToast } from '../utils.js';

export function openPowershellGuide(preset) {
  const root = document.createElement('div');
  root.className = 'modal-backdrop';
  let index = 0;
  const actions = preset.steps.flatMap(step => step.actions);
  root.innerHTML = `
    <section class="modal-window powershell-guide" role="dialog" aria-modal="true" aria-labelledby="ps-guide-title" tabindex="-1">
      <div class="modal-header"><div><h3 id="ps-guide-title">${escapeHtml(preset.title)}</h3><p>Passo a passo da execução</p></div></div>
      <pre class="terminal-log powershell-code"><code>${escapeHtml(preset.command)}</code></pre>
      <div class="alert alert-info">Respostas com uma pergunta cadastrada serão enviadas automaticamente quando o texto aparecer neste console. Se a automação pausar, confira o PowerShell antes de responder manualmente. Programas que abrem outra janela precisam de configuração própria.</div>
      <div class="powershell-guide-steps">
        ${preset.steps.length ? preset.steps.map((step, stepIndex) => `
          <div class="card">
            <div class="card-title">${escapeHtml(step.title || `Passo ${stepIndex + 1}`)}</div>
            <p>${escapeHtml(step.description || '')}</p>
            ${step.actions.map(action => `
              <div class="powershell-action-row">
                <code>${escapeHtml(action.input || '(vazio)')}${action.enter ? ' + Enter' : ''}</code>
                <button type="button" class="btn btn-primary btn-sm" data-guide-action="${index++}" disabled>${escapeHtml(action.waitFor ? 'Automático' : action.label || 'Enviar resposta')}</button>
              </div>`).join('')}
            ${step.actions.filter(action => action.waitFor).map(action => `<p class="powershell-wait-for">Aguardar: <code>${escapeHtml(action.waitFor)}</code></p>`).join('')}
          </div>`).join('') : '<div class="alert alert-info">Este comando não precisa de respostas cadastradas. Acompanhe o resultado na janela do PowerShell.</div>'}
      </div>
      <p data-guide-status role="status" aria-live="polite">Aguardando confirmação e abertura do PowerShell...</p>
      <div class="modal-footer"><span>Fechar interrompe as respostas automáticas. O comando continua no terminal.</span><button type="button" class="btn btn-ghost" data-guide-close disabled>Fechar passos</button></div>
    </section>`;
  document.body.appendChild(root);
  const previousFocus = document.activeElement;
  const dialog = root.querySelector('[role="dialog"]');
  const status = root.querySelector('[data-guide-status]');
  const close = root.querySelector('[data-guide-close]');
  const buttons = [...root.querySelectorAll('[data-guide-action]')];
  let sessionId = null;
  let timer = null;
  let busy = false;
  let polling = false;
  let closed = false;
  let current = { state: 'connecting', next: 0 };

  function update(snapshot) {
    current = snapshot;
    buttons.forEach((button, i) => {
      button.disabled = busy || current.state !== 'active' || i !== current.next || Boolean(actions[i].waitFor && !current.autoPaused);
      button.textContent = i < current.next ? '✓ Enviado' : (actions[i].waitFor ? (current.autoPaused ? 'Enviar manualmente' : 'Automático') : actions[i].label || 'Enviar resposta');
    });
    if (current.state === 'finished') {
      status.textContent = 'O script terminou. Confira o resultado e possíveis erros no PowerShell.';
      clearInterval(timer);
    } else if (current.state === 'disconnected') {
      status.textContent = 'Conexão encerrada. Se o comando ainda estiver aberto, responda diretamente no PowerShell.';
      clearInterval(timer);
    } else if (current.state === 'active') {
      status.textContent = current.autoPaused ? current.message
        : current.automatic ? `Aguardando a pergunta: ${current.waitingFor}` : current.next < actions.length
        ? 'Aguarde a pergunta correspondente no PowerShell e clique para enviar a próxima resposta.'
        : 'Nenhuma resposta pendente nos passos. Acompanhe o resultado no PowerShell.';
    }
  }

  async function dispose() {
    if (closed || close.disabled) return;
    closed = true;
    clearInterval(timer);
    if (sessionId) await window.apexAPI.sysTools.disconnectCommand(sessionId).catch(() => {});
    root.remove();
    if (previousFocus?.isConnected) previousFocus.focus();
  }
  close.addEventListener('click', dispose);
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); dispose(); }
    if (event.key === 'Tab') {
      const focusable = [...dialog.querySelectorAll('button:not(:disabled)')];
      if (!focusable.length) { event.preventDefault(); return; }
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog)) {
        event.preventDefault(); first.focus();
      }
    }
  });
  buttons.forEach((button, i) => button.addEventListener('click', async () => {
    if (busy || current.state !== 'active' || i !== current.next || (actions[i].waitFor && !current.autoPaused)) return;
    busy = true;
    close.disabled = true;
    update(current);
    status.textContent = 'Enviando resposta ao PowerShell...';
    try {
      current = await window.apexAPI.sysTools.sendCommandAction(sessionId, i);
    } catch (error) {
      showToast(error.message, 'error');
      current = await window.apexAPI.sysTools.getCommandSession(sessionId).catch(() => ({ state: 'disconnected', next: current.next }));
    } finally {
      busy = false;
      close.disabled = false;
      update(current);
    }
  }));
  dialog.focus();

  return {
    started(result) {
      close.disabled = false;
      if (result.cancelled) {
        status.textContent = 'Abertura cancelada. Nenhum comando foi iniciado.';
        close.focus();
        return;
      }
      sessionId = result.sessionId;
      update(result);
      if (result.state === 'active') {
        timer = setInterval(async () => {
          if (busy || polling || closed) return;
          polling = true;
          try {
            const snapshot = await window.apexAPI.sysTools.getCommandSession(sessionId);
            if (!closed && !busy) update(snapshot);
          } catch {
            if (!closed) update({ state: 'disconnected', next: current.next });
          } finally { polling = false; }
        }, 1000);
      }
      (buttons.find(button => !button.disabled) || close).focus();
    },
    failed(message) {
      close.disabled = false;
      status.textContent = message;
      close.focus();
    },
  };
}
