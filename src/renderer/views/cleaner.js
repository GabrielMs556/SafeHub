import { formatBytes, escapeHtml, showToast, adminBannerHtml } from '../utils.js';
import { openExecutionModal, hasActiveBackgroundTask } from './executionModal.js';

export async function renderCleaner(container, state) {
  let activeTab = 'temp';
  let scanTargets = state.cleanTargets || null;
  let customFolder = '';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Limpeza Profunda, Reparo & Segurança</h2>
        <p>Remova temporários e caches com segurança, repare arquivos corrompidos do Windows e verifique ameaças.</p>
      </div>
    </div>
    ${adminBannerHtml(state.isAdmin)}

    <div class="tabs">
      <button class="tab-btn active" data-tab="temp">1. Arquivos Temporários & Caches</button>
      <button class="tab-btn" data-tab="repair">2. Arquivos Corrompidos (SFC / DISM / Disco)</button>
      <button class="tab-btn" data-tab="malware">3. Arquivos Maliciosos & Auditoria</button>
    </div>

    <div id="cleaner-tab-body"></div>
  `;

  const body = document.getElementById('cleaner-tab-body');

  const REPAIR_TOOLS = [
    {
      id: 'dism_check',
      title: '1. DISM CheckHealth',
      shortTitle: 'DISM CheckHealth',
      badge: 'Rápido • Offline OK',
      badgeTone: 'badge-green',
      estimate: '~5 seg',
      description: 'Verifica rapidamente se há sinalizadores de corrupção na imagem do Windows.',
      actionLabel: 'Executar CheckHealth',
      primary: false,
    },
    {
      id: 'dism_scan',
      title: '2. DISM ScanHealth',
      shortTitle: 'DISM ScanHealth',
      badge: 'Profundo • Offline OK',
      badgeTone: 'badge-blue',
      estimate: '~3–8 min',
      description: 'Analisa completamente a loja de componentes do Windows em busca de corrupção.',
      actionLabel: 'Executar ScanHealth',
      primary: false,
    },
    {
      id: 'dism_restore',
      title: '3. DISM RestoreHealth',
      shortTitle: 'DISM RestoreHealth',
      badge: state.isOnline ? 'Online OK' : 'Requer Internet',
      badgeTone: state.isOnline ? 'badge-green' : 'badge-amber',
      estimate: '~5–15 min',
      description: 'Repara automaticamente arquivos de imagem do Windows corrompidos.',
      actionLabel: 'Executar RestoreHealth',
      primary: true,
    },
    {
      id: 'sfc_scan',
      title: '4. SFC /scannow',
      shortTitle: 'SFC /scannow',
      badge: 'Essencial • Offline OK',
      badgeTone: 'badge-green',
      estimate: '~5–10 min',
      description: 'Verifica e restaura todos os arquivos protegidos do sistema (DLLs/EXEs do Windows).',
      actionLabel: 'Executar SFC /scannow',
      primary: true,
    },
    {
      id: 'chkdsk_read',
      title: '5. CHKDSK (Leitura)',
      shortTitle: 'CHKDSK (Leitura)',
      badge: 'Seguro • Offline OK',
      badgeTone: 'badge-green',
      estimate: '~1–3 min',
      description: 'Verifica erros no sistema de arquivos do disco C: sem forçar reinicialização.',
      actionLabel: 'Verificar Disco C:',
      primary: false,
    },
    {
      id: 'flush_dns',
      title: '6. Flush DNS',
      shortTitle: 'Flush DNS',
      badge: 'Rápido',
      badgeTone: 'badge-green',
      estimate: '~2 seg',
      description: 'Limpa o cache de resolução DNS do Windows para corrigir falhas de conexão.',
      actionLabel: 'Limpar Cache DNS',
      primary: false,
    },
  ];

  const REPAIR_META = Object.fromEntries(REPAIR_TOOLS.map((t) => [t.id, t]));

  function bindTabs() {
    container.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        container.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        activeTab = btn.dataset.tab;
        renderTab();
      });
    });
  }

  async function renderTempTab() {
    body.innerHTML = `
      <div class="card" style="margin-bottom:16px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
          <div>
            <div style="font-weight:700;font-size:15px;">Análise de Lixo Eletrônico e Caches</div>
            <div class="stat-sub" id="clean-summary-line">Clique em "Analisar Espaço" para calcular o quanto pode ser liberado sem apagar senhas ou arquivos pessoais.</div>
          </div>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-secondary" id="btn-scan-clean">Analisar Espaço</button>
            <button class="btn btn-success" id="btn-run-clean" disabled>Limpar Selecionados</button>
          </div>
        </div>
        <div id="clean-progress-wrap" class="hidden" style="margin-top:12px;">
          <div style="font-size:12.5px;color:var(--accent);" id="clean-progress-label">Preparando limpeza...</div>
          <div class="progress-bar"><div class="progress-fill" id="clean-progress-fill" style="width:0%"></div></div>
        </div>
      </div>

      <div id="clean-targets-wrap" class="target-list"></div>
    `;

    const wrap = document.getElementById('clean-targets-wrap');
    const summaryLine = document.getElementById('clean-summary-line');
    const btnScan = document.getElementById('btn-scan-clean');
    const btnRun = document.getElementById('btn-run-clean');
    const progWrap = document.getElementById('clean-progress-wrap');
    const progLabel = document.getElementById('clean-progress-label');
    const progFill = document.getElementById('clean-progress-fill');

    function drawTargets() {
      if (!scanTargets) {
        wrap.innerHTML = `<div class="card">Nenhuma análise feita ainda. Clique em <strong>Analisar Espaço</strong> acima.</div>`;
        return;
      }

      const totalBytes = scanTargets.reduce((acc, t) => acc + (t.bytes || 0), 0);
      const totalFiles = scanTargets.reduce((acc, t) => acc + (t.files || 0), 0);
      summaryLine.innerHTML = `Encontrados <strong>${formatBytes(totalBytes)}</strong> em <strong>${totalFiles.toLocaleString('pt-BR')}</strong> arquivos temporários/cache.`;
      btnRun.disabled = false;

      wrap.innerHTML = scanTargets.map((t) => {
        const safetyBadge = t.safety === 'safe'
          ? '<span class="badge badge-green">Seguro</span>'
          : '<span class="badge badge-amber">Atenção</span>';
        const adminBadge = t.requiresAdmin && !state.isAdmin
          ? '<span class="badge badge-gray">Melhor c/ Admin</span>'
          : '';
        return `
          <label class="target-row">
            <input type="checkbox" class="clean-check" data-id="${escapeHtml(t.id)}" ${t.defaultChecked ? 'checked' : ''} />
            <div class="target-info">
              <div class="target-name">
                ${escapeHtml(t.name)}
                <span class="badge badge-blue">${escapeHtml(t.category)}</span>
                ${safetyBadge}
                ${adminBadge}
              </div>
              <div class="target-desc">${escapeHtml(t.description)}</div>
            </div>
            <div class="target-size">
              ${formatBytes(t.bytes)}
              <div class="target-files">${(t.files || 0).toLocaleString('pt-BR')} itens</div>
            </div>
          </label>
        `;
      }).join('');
    }

    async function doScan() {
      btnScan.disabled = true;
      btnScan.textContent = 'Analisando...';
      wrap.innerHTML = `<div class="card" style="display:flex;align-items:center;gap:10px;"><div class="spinner-sm"></div><span>Calculando tamanho de temporários, navegadores e caches...</span></div>`;
      try {
        scanTargets = await window.apexAPI.cleaner.scan();
        state.cleanTargets = scanTargets;
        drawTargets();
      } catch (err) {
        wrap.innerHTML = `<div class="alert alert-warn">Erro na análise: ${escapeHtml(err.message)}</div>`;
      } finally {
        btnScan.disabled = false;
        btnScan.textContent = 'Analisar Espaço';
      }
    }

    btnScan.addEventListener('click', doScan);
    btnRun.addEventListener('click', async () => {
      const ids = Array.from(wrap.querySelectorAll('.clean-check:checked')).map((el) => el.dataset.id);
      if (!ids.length) {
        showToast('Selecione pelo menos um item para limpar.', 'error');
        return;
      }

      btnRun.disabled = true;
      btnScan.disabled = true;
      progWrap.classList.remove('hidden');

      const unsub = window.apexAPI.cleaner.onProgress((p) => {
        const pct = Math.round((p.index / p.total) * 100);
        progLabel.textContent = `Limpando (${p.index}/${p.total}): ${p.name}...`;
        progFill.style.width = `${pct}%`;
      });

      try {
        const res = await window.apexAPI.cleaner.run(ids);
        progFill.style.width = '100%';
        progLabel.textContent = `Limpeza concluída! Liberados ${formatBytes(res.totalFreedBytes)} (${res.totalDeletedFiles} arquivos removidos, ${res.totalSkippedFiles} em uso pelo sistema).`;
        showToast(`Liberados ${formatBytes(res.totalFreedBytes)} com sucesso!`, 'success');
        await doScan();
      } catch (err) {
        showToast(`Erro durante a limpeza: ${err.message}`, 'error');
      } finally {
        unsub();
        btnScan.disabled = false;
        btnRun.disabled = false;
      }
    });

    if (scanTargets) drawTargets();
    else await doScan();
  }

  function renderRepairTab() {
    const dismOnlineNote = state.isOnline
      ? 'Modo Online ativo: DISM RestoreHealth pode baixar arquivos íntegros da Microsoft.'
      : 'Modo Offline ativo: CheckHealth, ScanHealth, SFC e CHKDSK funcionam localmente; RestoreHealth sem internet depende do cache local do Windows.';

    const selectedSet = new Set(state.selectedRepairIds || []);

    body.innerHTML = `
      <div class="alert alert-info">${dismOnlineNote}</div>

      <div class="card queue-toolbar" style="margin-bottom:16px;">
        <div>
          <div style="font-weight:700;font-size:14.5px;">Execução Individual ou em Fila</div>
          <div class="stat-sub">Clique em um cartão para rodar na hora ou marque vários para executar um por um (inclusive em segundo plano).</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <button type="button" class="btn btn-ghost btn-sm" id="btn-repair-select-all">Selecionar Recomendados</button>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-repair-clear-sel">Limpar Seleção</button>
          <button type="button" class="btn btn-success btn-sm" id="btn-repair-run-queue" disabled>Executar Selecionados (0)</button>
        </div>
      </div>

      <div class="grid-3">
        ${REPAIR_TOOLS.map((t) => {
          const isChecked = selectedSet.has(t.id);
          return `
            <div class="card card-interactive repair-card ${isChecked ? 'selected' : ''}" data-tool="${t.id}" tabindex="0" role="button">
              <div style="width:100%;">
                <div class="repair-card-top">
                  <label class="repair-select-label" title="Selecionar para fila múltipla">
                    <input type="checkbox" class="repair-check" data-tool="${t.id}" ${isChecked ? 'checked' : ''} />
                    <span>Na fila</span>
                  </label>
                  <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                    <span class="badge badge-gray">⏱ ${escapeHtml(t.estimate)}</span>
                    <span class="badge ${t.badgeTone}">${escapeHtml(t.badge)}</span>
                  </div>
                </div>
                <div class="card-title" style="margin-top:8px;">${escapeHtml(t.title)}</div>
                <p class="stat-sub" style="margin-bottom:14px;">${escapeHtml(t.description)}</p>
              </div>
              <span class="btn ${t.primary ? 'btn-primary' : 'btn-secondary'} btn-sm repair-pill-btn">${escapeHtml(t.actionLabel)}</span>
            </div>
          `;
        }).join('')}
      </div>
    `;

    const btnRunQueue = document.getElementById('btn-repair-run-queue');
    const btnSelectAll = document.getElementById('btn-repair-select-all');
    const btnClearSel = document.getElementById('btn-repair-clear-sel');
    const cards = Array.from(body.querySelectorAll('.repair-card'));
    const checks = Array.from(body.querySelectorAll('.repair-check'));

    function syncQueueUi() {
      state.selectedRepairIds = Array.from(selectedSet);
      btnRunQueue.textContent = `Executar Selecionados (${selectedSet.size})`;
      btnRunQueue.disabled = selectedSet.size === 0;
      cards.forEach((c) => {
        c.classList.toggle('selected', selectedSet.has(c.dataset.tool));
      });
    }

    async function executeQueue(toolIds) {
      if (!toolIds.length) return;
      if (hasActiveBackgroundTask()) {
        showToast('Já existe uma tarefa em andamento. Clique nela na barra superior para acompanhar.', 'info');
        return;
      }

      const items = toolIds.map((id) => REPAIR_META[id]).filter(Boolean);
      const isBatch = items.length > 1;
      const modal = openExecutionModal({
        title: isBatch ? `Fila de Reparo (${items.length} etapas)` : items[0].shortTitle,
        description: isBatch
          ? 'Executando ferramentas selecionadas em sequência.'
          : items[0].description,
        estimate: isBatch ? items.map((i) => i.estimate).join(' + ') : items[0].estimate,
        steps: isBatch ? items.map((i) => ({ id: i.id, title: i.shortTitle, estimate: i.estimate })) : null,
        onCancel: () => window.apexAPI.repair.cancel(),
      });

      let cancelled = false;
      let lastCode = 0;
      const unsub = window.apexAPI.repair.onLog((payload) => {
        modal.pushLine(payload.line, payload.type || 'stdout');
      });

      try {
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          if (isBatch) {
            modal.setStepState(i, 'running');
            modal.pushLine(`=== Etapa ${i + 1}/${items.length}: ${item.shortTitle} (estimativa ${item.estimate}) ===`, 'info');
          }
          const res = await window.apexAPI.repair.run(item.id);
          lastCode = res.code;
          if (res.cancelled) {
            cancelled = true;
            if (isBatch) modal.setStepState(i, 'cancelled');
            break;
          }
          if (isBatch) {
            modal.setStepState(i, res.code === 0 ? 'done' : 'warn');
          }
        }
        modal.finish({ code: lastCode, cancelled });
      } catch (err) {
        modal.finish({ code: 1, error: err.message });
      } finally {
        unsub();
      }
    }

    checks.forEach((chk) => {
      chk.addEventListener('click', (e) => e.stopPropagation());
      chk.addEventListener('change', () => {
        const id = chk.dataset.tool;
        if (chk.checked) selectedSet.add(id);
        else selectedSet.delete(id);
        syncQueueUi();
      });
    });

    body.querySelectorAll('.repair-select-label').forEach((lbl) => {
      lbl.addEventListener('click', (e) => e.stopPropagation());
    });

    btnSelectAll.addEventListener('click', () => {
      ['dism_check', 'dism_restore', 'sfc_scan', 'flush_dns'].forEach((id) => selectedSet.add(id));
      checks.forEach((c) => { c.checked = selectedSet.has(c.dataset.tool); });
      syncQueueUi();
    });

    btnClearSel.addEventListener('click', () => {
      selectedSet.clear();
      checks.forEach((c) => { c.checked = false; });
      syncQueueUi();
    });

    btnRunQueue.addEventListener('click', () => {
      const ordered = REPAIR_TOOLS.map((t) => t.id).filter((id) => selectedSet.has(id));
      executeQueue(ordered);
    });

    cards.forEach((card) => {
      card.addEventListener('click', () => executeQueue([card.dataset.tool]));
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          executeQueue([card.dataset.tool]);
        }
      });
    });

    syncQueueUi();
  }

  async function renderMalwareTab() {
    body.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <div class="card-title">Varredura Antivírus (Windows Defender)</div>
          <p class="stat-sub" style="margin-bottom:12px;">
            ${state.isOnline
              ? 'No Modo Online você pode atualizar as definições de vírus antes da varredura.'
              : 'No Modo Offline a varredura usa as definições já instaladas no PC.'}
          </p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
            <button class="btn btn-primary btn-sm sec-scan-btn" data-type="quick">Varredura Rápida</button>
            <button class="btn btn-secondary btn-sm sec-scan-btn" data-type="full">Varredura Completa</button>
            <button class="btn btn-secondary btn-sm" id="btn-pick-folder">Pasta Específica...</button>
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--text-muted);">
            <input type="checkbox" id="chk-update-defs" ${state.isOnline ? 'checked' : 'disabled'} />
            Atualizar assinaturas antes de escanear ${state.isOnline ? '(Online)' : '(Indisponível no Modo Offline)'}
          </label>
          <div id="custom-folder-label" class="stat-sub" style="margin-top:8px;"></div>
        </div>

        <div class="card">
          <div class="card-title">
            Auditoria Local de Persistência & Ameaças
            <button class="btn btn-secondary btn-sm" id="btn-run-audit">Executar Auditoria</button>
          </div>
          <div id="audit-results" class="stat-sub">Analisando arquivo HOSTS, entradas suspeitas de inicialização e histórico do Defender...</div>
        </div>
      </div>
    `;

    const auditEl = document.getElementById('audit-results');
    const customLabel = document.getElementById('custom-folder-label');

    async function runScan(scanType) {
      if (hasActiveBackgroundTask()) {
        showToast('Já existe uma tarefa em andamento. Clique nela na barra superior para acompanhar.', 'info');
        return;
      }
      const updateFirst = Boolean(document.getElementById('chk-update-defs')?.checked) && state.isOnline;
      const scanBtns = body.querySelectorAll('.sec-scan-btn, #btn-pick-folder');
      scanBtns.forEach((b) => (b.disabled = true));

      const labels = {
        quick: { title: 'Varredura Rápida (Windows Defender)', est: '~1–3 min' },
        full: { title: 'Varredura Completa (Windows Defender)', est: '~15–45 min' },
        custom: { title: `Varredura em Pasta (${customFolder})`, est: '~10 seg–5 min' },
      };

      const meta = labels[scanType] || { title: 'Varredura Antivírus', est: '' };

      const modal = openExecutionModal({
        title: meta.title,
        description: updateFirst
          ? 'Atualizando assinaturas e verificando ameaças no sistema.'
          : 'Verificando ameaças e arquivos maliciosos no sistema.',
        estimate: meta.est,
        onCancel: () => window.apexAPI.security.cancel(),
      });

      const unsub = window.apexAPI.security.onLog((payload) => {
        modal.pushLine(payload.line, payload.type || 'stdout');
      });

      try {
        const res = await window.apexAPI.security.scan({ scanType, customPath: customFolder, updateFirst });
        modal.finish({ code: res.code, cancelled: res.cancelled });
      } catch (err) {
        modal.finish({ code: 1, error: err.message });
      } finally {
        unsub();
        scanBtns.forEach((b) => (b.disabled = false));
      }
    }

    body.querySelectorAll('.sec-scan-btn').forEach((btn) => {
      btn.addEventListener('click', () => runScan(btn.dataset.type));
    });

    document.getElementById('btn-pick-folder').addEventListener('click', async () => {
      const folder = await window.apexAPI.security.pickFolder();
      if (!folder) return;
      customFolder = folder;
      customLabel.textContent = `Pasta selecionada: ${folder}`;
      await runScan('custom');
    });

    async function runAudit() {
      auditEl.innerHTML = `<div style="display:flex;align-items:center;gap:8px;"><div class="spinner-sm"></div><span>Auditando pontos de persistência...</span></div>`;
      try {
        const a = await window.apexAPI.security.audit();
        const hostsCount = a.hostsCustomEntries?.length || 0;
        const suspCount = a.suspiciousStartup?.length || 0;
        const threatCount = a.recentThreatDetections?.length || 0;
        auditEl.innerHTML = `
          <div class="kv-list">
            <div class="kv-item"><span class="kv-label">Proteção em Tempo Real</span><span class="kv-val">${a.defenderStatus?.realtimeEnabled ? 'Ativa' : 'Inativa / N/D'}</span></div>
            <div class="kv-item"><span class="kv-label">Versão de Assinaturas</span><span class="kv-val">${escapeHtml(a.defenderStatus?.antivirusSignatureVersion || '-')}</span></div>
            <div class="kv-item"><span class="kv-label">Entradas customizadas no HOSTS</span><span class="kv-val">${hostsCount === 0 ? 'Limpo (0)' : `${hostsCount} entradas`}</span></div>
            <div class="kv-item"><span class="kv-label">Scripts/Temp na Inicialização</span><span class="kv-val">${suspCount === 0 ? 'Nenhum suspeito (0)' : `${suspCount} suspeito(s)!`}</span></div>
            <div class="kv-item"><span class="kv-label">Detecções recentes no Defender</span><span class="kv-val">${threatCount}</span></div>
          </div>
        `;
      } catch (err) {
        auditEl.textContent = `Erro na auditoria: ${err.message}`;
      }
    }

    document.getElementById('btn-run-audit').addEventListener('click', runAudit);
    await runAudit();
  }

  function renderTab() {
    if (activeTab === 'temp') renderTempTab();
    else if (activeTab === 'repair') renderRepairTab();
    else if (activeTab === 'malware') renderMalwareTab();
  }

  bindTabs();
  renderTab();
}

