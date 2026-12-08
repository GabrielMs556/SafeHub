import { escapeHtml, showToast } from '../utils.js';
import { openPowershellGuide } from './powershellGuide.js';
import { choosePowershellOptions } from './powershellChoices.js';

export async function renderPowershell(container) {
  let commands;
  try {
    commands = await window.apexAPI.sysTools.getCommandPresets();
  } catch (error) {
    container.innerHTML = `<div class="alert alert-warn">Não foi possível carregar os comandos: ${escapeHtml(error.message)}. Confira o cadastro em powershellCommands.js.</div>`;
    return;
  }
  container.innerHTML = `
    <div class="page-header">
      <div><h2>Comandos Powershell</h2><p>Escolha uma das opções cadastradas abaixo.</p></div>
    </div>
    <div class="alert alert-warn" id="command-warning">
      Para executar um comando, será necessário abrir o PowerShell como administrador e autorizar a solicitação do Windows (UAC).
      Execute apenas comandos em que você confia. A janela ficará visível e aberta para acompanhar o resultado.
    </div>
    <p id="command-status" role="status" aria-live="polite"></p>
    <div class="page-header"><div><h2>Comandos úteis</h2><p>Confira o comando e sua explicação. Clique em executar para revisar e confirmar.</p></div></div>
    <div class="grid-2 powershell-presets">
      ${commands.map((item, index) => `
        <div class="card powershell-preset">
          <div class="card-title">${escapeHtml(item.title)}</div>
          <p>${escapeHtml(item.description)}</p>
          <pre class="terminal-log powershell-code"><code>${escapeHtml(item.command)}</code></pre>
          <div><button type="button" class="btn btn-primary btn-sm" data-command="${index}" aria-label="${escapeHtml(`Executar: ${item.title}`)}">▶ Executar</button></div>
        </div>`).join('')}
    </div>`;

  const status = container.querySelector('#command-status');
  const buttons = container.querySelectorAll('[data-command]');
  let pending = false;

  async function execute(preset) {
    if (pending) return;
    pending = true;
    buttons.forEach(button => { button.disabled = true; });
    status.textContent = 'Aguardando confirmação e autorização do Windows...';
    let guide = null;
    try {
      const selections = await choosePowershellOptions(preset);
      if (selections === null) { status.textContent = 'Execução cancelada antes de abrir o PowerShell.'; return; }
      const plan = await window.apexAPI.sysTools.preparePreset(preset.id, selections);
      guide = openPowershellGuide(plan);
      const result = await window.apexAPI.sysTools.runPreset(preset.id, selections);
      guide?.started(result);
      status.textContent = result.cancelled
        ? 'Abertura cancelada. Nenhum comando foi iniciado.'
        : 'PowerShell aberto como administrador. Acompanhe a execução e o resultado na janela do PowerShell.';
    } catch (error) {
      guide?.failed(error.message);
      status.textContent = 'Não foi possível abrir o PowerShell.';
      showToast(error.message, 'error');
    } finally {
      pending = false;
      buttons.forEach(button => { button.disabled = false; });
    }
  }

  container.querySelectorAll('[data-command]').forEach(button => {
    button.addEventListener('click', () => {
      const preset = commands[Number(button.dataset.command)];
      execute(preset);
    });
  });
}
