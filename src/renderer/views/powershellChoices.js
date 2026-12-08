import { escapeHtml } from '../utils.js';

// Collect every choice before starting the command or requesting elevation.
export function choosePowershellOptions(preset) {
  if (!preset.steps.some(step => step.options)) return Promise.resolve({});
  return new Promise(resolve => {
    const root = document.createElement('div');
    root.className = 'modal-backdrop';
    const previous = document.activeElement;
    const selections = Object.create(null);
    let currentId = null;
    let active = [];
    let finished = false;

    function collectActive() {
      active = [];
      for (const [index, step] of preset.steps.entries()) {
        const id = step.id || `step-${index + 1}`;
        const visible = !step.when || selections[step.when.step] === step.when.equals;
        if (!visible) delete selections[id];
        else if (step.options) active.push({ ...step, id });
      }
    }

    function finish(result) {
      if (finished) return;
      finished = true;
      root.remove();
      if (previous?.isConnected) previous.focus();
      resolve(result);
    }

    function choose(option) {
      const current = active.find(step => step.id === currentId);
      if (!current) return;
      if (selections[current.id] !== option.id) {
        let after = false;
        for (const [index, step] of preset.steps.entries()) {
          const id = step.id || `step-${index + 1}`;
          if (after) delete selections[id];
          if (id === current.id) after = true;
        }
      }
      selections[current.id] = option.id;
      collectActive();
      const next = active.find(step => !selections[step.id]);
      currentId = next?.id || current.id;
      render(!next);
    }

    function goBack() {
      const index = active.findIndex(step => step.id === currentId);
      if (index > 0) { currentId = active[index - 1].id; render(); }
    }

    function render(focusExecute = false) {
      collectActive();
      const current = active.find(step => step.id === currentId) || active[0];
      currentId = current.id;
      const ready = active.every(step => selections[step.id]);
      const position = active.indexOf(current);
      root.innerHTML = `
        <section class="modal-window powershell-guide ps-menu-dialog" role="dialog" aria-modal="true" aria-labelledby="ps-choices-title" tabindex="-1">
          <div class="modal-header"><div><h3 id="ps-choices-title">${escapeHtml(preset.title)}</h3><p>Escolha pelo menu. O PowerShell será aberto após a confirmação.</p></div></div>
          <div class="ps-choice-summary" aria-label="Suas escolhas">
            ${active.filter(step => selections[step.id]).map(step => {
              const option = step.options.find(item => item.id === selections[step.id]);
              return `<button type="button" class="ps-summary-item" data-edit-step="${escapeHtml(step.id)}" title="Alterar esta escolha">${escapeHtml(option.label)} <span>Alterar</span></button>`;
            }).join('')}
          </div>
          <div class="ps-terminal-menu">
            <div class="ps-terminal-caption"><span aria-hidden="true">&gt;_</span> SafeHub · Menu de escolhas</div>
            <h4 id="ps-current-question">${escapeHtml(current.title)}</h4>
            ${current.description ? `<p class="ps-terminal-description">${escapeHtml(current.description)}</p>` : ''}
            <div class="ps-terminal-options" role="group" aria-labelledby="ps-current-question">
              ${current.options.map((option, index) => {
                const match = option.label.match(/^(\[[^\]]+\])\s*(.*)$/);
                const key = match ? match[1] : `[${option.input || index + 1}]`;
                const label = match ? match[2] : option.label;
                const selected = selections[current.id] === option.id;
                return `<button type="button" class="ps-terminal-option${selected ? ' selected' : ''}" data-option="${index}" aria-pressed="${selected}">
                  <span class="ps-option-key">${escapeHtml(key)}</span><span>${escapeHtml(label)}</span><span class="ps-option-check" aria-hidden="true">${selected ? '✓' : ''}</span>
                </button>`;
              }).join('')}
            </div>
            <p class="ps-terminal-prompt" role="status">${ready ? 'Escolhas prontas. Confira acima e clique em Executar.' : 'Clique em uma opção ou pressione a tecla correspondente.'}<span class="ps-terminal-cursor" aria-hidden="true">▌</span></p>
          </div>
          <p class="ps-menu-note">O app aguardará cada pergunta no terminal para enviar as respostas escolhidas. A autorização de administrador será solicitada ao executar.</p>
          <div class="modal-footer ps-menu-footer">
            <div><button type="button" class="btn btn-ghost" data-cancel>Cancelar</button>
            ${position > 0 ? '<button type="button" class="btn btn-ghost" data-back>← Voltar</button>' : ''}</div>
            <button type="button" class="btn btn-primary" data-execute ${ready ? '' : 'disabled'}>Executar com estas escolhas</button>
          </div>
        </section>`;
      root.querySelectorAll('[data-option]').forEach(button => button.addEventListener('click', () => choose(current.options[Number(button.dataset.option)])));
      root.querySelectorAll('[data-edit-step]').forEach(button => button.addEventListener('click', () => { currentId = button.dataset.editStep; render(); }));
      root.querySelector('[data-cancel]').addEventListener('click', () => finish(null));
      root.querySelector('[data-back]')?.addEventListener('click', goBack);
      root.querySelector('[data-execute]').addEventListener('click', () => {
        collectActive();
        if (active.every(step => selections[step.id])) finish({ ...selections });
      });
      const focus = focusExecute ? root.querySelector('[data-execute]') : root.querySelector('[data-option][aria-pressed="true"]') || root.querySelector('[data-option]');
      focus.focus();
    }

    root.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); finish(null); return; }
      if (event.key === 'Tab') {
        const focusable = [...root.querySelectorAll('button:not(:disabled)')];
        const first = focusable[0], last = focusable.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        return;
      }
      const buttons = [...root.querySelectorAll('[data-option]')];
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) && buttons.includes(document.activeElement)) {
        event.preventDefault();
        const index = buttons.indexOf(document.activeElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
        buttons[next].focus();
        return;
      }
      if (event.ctrlKey || event.altKey || event.metaKey || event.repeat || event.key.length !== 1 || event.key === ' ') return;
      const current = active.find(step => step.id === currentId);
      const option = current?.options.find(item => {
        const displayedKey = item.label.match(/^\[([^\]]+)\]/)?.[1] || item.input;
        return displayedKey && displayedKey.toLowerCase() === event.key.toLowerCase();
      });
      if (option) { event.preventDefault(); choose(option); }
    });
    document.body.appendChild(root);
    render();
  });
}
