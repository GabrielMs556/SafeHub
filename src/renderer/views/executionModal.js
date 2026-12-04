import { escapeHtml, showToast } from '../utils.js';

let currentSession = null;

function formatElapsed(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function summarizeOutput(lines, code, cancelled) {
  if (cancelled) {
    return {
      tone: 'amber',
      title: 'Operação cancelada',
      detail: 'A execução foi interrompida antes da conclusão.',
    };
  }
  const joined = lines.join('\n').toLowerCase();

  if (joined.includes('740') || joined.includes('elevação') || joined.includes('privilégios de administrador')) {
    return {
      tone: 'amber',
      title: 'Privilégios de Administrador necessários',
      detail: 'Clique em "Usuário Padrão (Elevar)" no topo da janela para executar esta ferramenta como Administrador.',
    };
  }
  if (joined.includes('reparável') || joined.includes('repairable')) {
    return {
      tone: 'amber',
      title: 'Repositório reparável detectado',
      detail: 'Foram encontrados sinais de corrupção reparáveis. Recomendamos executar "DISM RestoreHealth" e depois "SFC /scannow".',
    };
  }
  if (joined.includes('nenhuma violação de integridade') || joined.includes('did not find any integrity violations')) {
    return {
      tone: 'green',
      title: 'Sistema íntegro',
      detail: 'O SFC não encontrou nenhum arquivo protegido do Windows corrompido.',
    };
  }
  if (joined.includes('encontrou arquivos corrompidos e os reparou') || joined.includes('found corrupt files and successfully repaired')) {
    return {
      tone: 'green',
      title: 'Arquivos corrompidos reparados',
      detail: 'O SFC localizou arquivos danificados e realizou o reparo com sucesso. Recomenda-se reiniciar o PC.',
    };
  }
  if (joined.includes('nenhuma corrupção de repositório') || joined.includes('no component store corruption detected')) {
    return {
      tone: 'green',
      title: 'Imagem do Windows saudável',
      detail: 'Nenhuma corrupção foi detectada no repositório de componentes.',
    };
  }
  if (code === 0) {
    return {
      tone: 'green',
      title: 'Concluído com sucesso',
      detail: 'Todas as etapas selecionadas finalizaram sem erros reportados.',
    };
  }
  return {
    tone: 'red',
    title: `Finalizado com código ${code}`,
    detail: 'Verifique os detalhes no registro abaixo para mais informações.',
  };
}

export function hasActiveBackgroundTask() {
  return Boolean(currentSession && !currentSession.finished);
}

export function restoreActiveModal() {
  if (currentSession) {
    currentSession.show();
  }
}

export function openExecutionModal({ title, description, estimate = '', steps = null, onCancel }) {
  let root = document.getElementById('execution-modal-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'execution-modal-root';
    document.body.appendChild(root);
  }

  const bgPill = document.getElementById('pill-bg-task');
  const bgPillText = document.getElementById('pill-bg-task-text');

  const stepItems = Array.isArray(steps) && steps.length > 0
    ? steps.map((s) => ({ ...s, status: 'pending' }))
    : null;

  root.innerHTML = `
    <div id="exec-modal-backdrop" class="modal-backdrop">
      <div class="modal-window">
        <div class="modal-header">
          <div>
            <h3>${escapeHtml(title)}</h3>
            <p>${escapeHtml(description)}${estimate ? ` • <strong>Estimativa:</strong> ${escapeHtml(estimate)}` : ''}</p>
          </div>
          <div class="modal-meta">
            <span id="modal-timer" class="badge badge-gray">00:00</span>
            <span id="modal-status-badge" class="badge badge-blue">
              <span class="spinner-xs"></span> Executando...
            </span>
          </div>
        </div>

        ${stepItems ? `<div id="modal-steps-wrap" class="modal-steps-wrap"></div>` : ''}

        <div class="modal-progress-block">
          <div class="modal-progress-top">
            <span id="modal-progress-text">Iniciando processo...</span>
            <span id="modal-progress-pct"></span>
          </div>
          <div class="progress-bar">
            <div id="modal-progress-fill" class="progress-fill indeterminate" style="width: 35%"></div>
          </div>
        </div>

        <div id="modal-summary-box" class="modal-summary hidden"></div>

        <div class="modal-log-wrap">
          <div class="modal-log-label">Registro da Execução</div>
          <div id="modal-log-box" class="terminal-log modal-log"></div>
        </div>

        <div class="modal-footer">
          <button id="modal-btn-copy" class="btn btn-ghost btn-sm" type="button">Copiar Log</button>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button id="modal-btn-bg" class="btn btn-secondary btn-sm" type="button" title="Minimiza esta janela e continua executando enquanto você usa outras abas">Executar em Segundo Plano</button>
            <button id="modal-btn-cancel" class="btn btn-danger btn-sm" type="button">Cancelar</button>
            <button id="modal-btn-close" class="btn btn-primary btn-sm" type="button" disabled>Fechar</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const backdrop = document.getElementById('exec-modal-backdrop');
  const logBox = document.getElementById('modal-log-box');
  const statusBadge = document.getElementById('modal-status-badge');
  const timerEl = document.getElementById('modal-timer');
  const progText = document.getElementById('modal-progress-text');
  const progPct = document.getElementById('modal-progress-pct');
  const progFill = document.getElementById('modal-progress-fill');
  const summaryBox = document.getElementById('modal-summary-box');
  const stepsWrap = document.getElementById('modal-steps-wrap');
  const btnBg = document.getElementById('modal-btn-bg');
  const btnCancel = document.getElementById('modal-btn-cancel');
  const btnClose = document.getElementById('modal-btn-close');
  const btnCopy = document.getElementById('modal-btn-copy');

  const startTime = Date.now();
  const capturedLines = [];
  let minimized = false;

  const formatPct = (val) => `${val.toFixed(1).replace('.', ',')}%`;

  const session = {
    finished: false,
    show() {
      minimized = false;
      backdrop.classList.remove('hidden');
      if (session.finished && bgPill) {
        bgPill.classList.add('hidden');
      }
    },
    hideToBackground() {
      minimized = true;
      backdrop.classList.add('hidden');
      updateBgPill();
    },
  };
  currentSession = session;

  function renderSteps() {
    if (!stepsWrap || !stepItems) return;
    stepsWrap.innerHTML = stepItems.map((s, idx) => {
      const iconMap = {
        pending: '○',
        running: '●',
        done: '✓',
        warn: '!',
        cancelled: '—',
      };
      return `
        <div class="modal-step-item ${s.status}">
          <span class="step-dot">${iconMap[s.status] || '○'}</span>
          <span class="step-name">${idx + 1}. ${escapeHtml(s.title)}</span>
          ${s.estimate ? `<span class="badge badge-gray">${escapeHtml(s.estimate)}</span>` : ''}
        </div>
      `;
    }).join('');
  }

  function updateBgPill() {
    if (!bgPill || !bgPillText) return;
    if (!minimized && !session.finished) {
      bgPill.classList.add('hidden');
      return;
    }
    if (!minimized && session.finished) {
      bgPill.classList.add('hidden');
      return;
    }
    bgPill.classList.remove('hidden');
    const elapsed = formatElapsed(Date.now() - startTime);
    if (session.finished) {
      bgPill.className = 'status-pill bg-task done';
      bgPill.querySelector('.spinner-xs')?.classList.add('hidden');
      bgPillText.textContent = `${title}: Concluído (ver resultado)`;
    } else {
      bgPill.className = 'status-pill bg-task';
      bgPill.querySelector('.spinner-xs')?.classList.remove('hidden');
      const runningIdx = stepItems ? stepItems.findIndex((s) => s.status === 'running') : -1;
      const stepSuffix = runningIdx >= 0 ? ` (${runningIdx + 1}/${stepItems.length})` : '';
      bgPillText.textContent = `${title}${stepSuffix} • ${elapsed}`;
    }
  }

  renderSteps();

  const timerId = setInterval(() => {
    timerEl.textContent = formatElapsed(Date.now() - startTime);
    if (minimized) updateBgPill();
  }, 1000);

  function closeModal() {
    if (!session.finished) return;
    clearInterval(timerId);
    if (bgPill) bgPill.classList.add('hidden');
    root.innerHTML = '';
    if (currentSession === session) currentSession = null;
  }

  btnBg.addEventListener('click', () => {
    session.hideToBackground();
    showToast('Executando em segundo plano! Acompanhe pela barra superior.', 'info');
  });

  btnClose.addEventListener('click', closeModal);

  btnCopy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(capturedLines.join('\n'));
      showToast('Log copiado para a área de transferência.', 'success');
    } catch {
      showToast('Não foi possível copiar o log.', 'error');
    }
  });

  btnCancel.addEventListener('click', async () => {
    if (session.finished || typeof onCancel !== 'function') return;
    btnCancel.disabled = true;
    btnCancel.textContent = 'Cancelando...';
    await onCancel();
  });

  function setStepState(index, status, labelOverride = null) {
    if (!stepItems || !stepItems[index]) return;
    stepItems[index].status = status;
    renderSteps();
    if (status === 'running') {
      progText.textContent = labelOverride || `Executando ${index + 1}/${stepItems.length}: ${stepItems[index].title}...`;
      const basePct = (index / stepItems.length) * 100;
      progFill.classList.remove('indeterminate');
      progFill.style.width = `${Math.max(4, basePct)}%`;
      progPct.textContent = formatPct(basePct);
    }
    if (minimized) updateBgPill();
  }

  function pushLine(line, type = 'stdout') {
    const text = String(line || '').trim();
    if (!text) return;

    const pctMatch = text.match(/(\d{1,3}(?:[.,]\d+)?)\s*%/);
    if (pctMatch) {
      const val = Math.min(100, Math.max(0, parseFloat(pctMatch[1].replace(',', '.'))));
      if (stepItems && stepItems.length > 1) {
        const runningIdx = Math.max(0, stepItems.findIndex((s) => s.status === 'running'));
        const overall = ((runningIdx + val / 100) / stepItems.length) * 100;
        progFill.classList.remove('indeterminate');
        progFill.style.width = `${overall.toFixed(1)}%`;
        progPct.textContent = formatPct(overall);
      } else {
        progFill.classList.remove('indeterminate');
        progFill.style.width = `${val.toFixed(1)}%`;
        progPct.textContent = formatPct(val);
        if (progText.textContent === 'Iniciando processo...') {
          progText.textContent = 'Processando verificação/reparo...';
        }
      }
    }

    const isAsciiBar = /^\[[=\s\d.,%]+\]$/.test(text);
    const isProgressOnlyLine = /^(?:Verificação|Verification)\s+\d+(?:[.,]\d+)?%\s*(?:concluída|complete)\.?$/i.test(text);
    if (isAsciiBar || isProgressOnlyLine) {
      return;
    }

    capturedLines.push(text);
    const div = document.createElement('div');
    div.className = `log-line ${type}`;
    div.textContent = text;
    logBox.appendChild(div);
    logBox.scrollTop = logBox.scrollHeight;
  }

  function finish({ code = 0, cancelled = false, error = null } = {}) {
    if (session.finished) return;
    session.finished = true;
    clearInterval(timerId);
    timerEl.textContent = formatElapsed(Date.now() - startTime);

    progFill.classList.remove('indeterminate');
    progFill.style.width = '100%';

    if (error) {
      pushLine(`Erro: ${error}`, 'stderr');
    }

    const summary = error
      ? { tone: 'red', title: 'Falha na execução', detail: error }
      : summarizeOutput(capturedLines, code, cancelled);

    statusBadge.className = `badge badge-${summary.tone}`;
    statusBadge.textContent = summary.title;
    progText.textContent = summary.title;
    progPct.textContent = cancelled ? '' : '100,0%';

    summaryBox.className = `modal-summary ${summary.tone}`;
    summaryBox.innerHTML = `
      <div class="modal-summary-title">${escapeHtml(summary.title)}</div>
      <div class="modal-summary-desc">${escapeHtml(summary.detail)}</div>
    `;
    summaryBox.classList.remove('hidden');

    btnBg.classList.add('hidden');
    btnCancel.classList.add('hidden');
    btnClose.disabled = false;

    if (minimized) {
      updateBgPill();
      showToast(`${title}: ${summary.title}! Clique no aviso no topo para ver detalhes.`, summary.tone === 'green' ? 'success' : 'info');
    }
  }

  return { pushLine, setStepState, finish };
}
