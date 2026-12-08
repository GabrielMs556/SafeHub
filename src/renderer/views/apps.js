import { formatBytes, escapeHtml, showToast, adminBannerHtml } from '../utils.js';
import { openExecutionModal, hasActiveBackgroundTask } from './executionModal.js';

export async function renderApps(container, state) {
  let activeTab = 'uninstall';
  let apps = state.installedApps || null;
  let activeFilter = 'all';
  const selectedIds = new Set();

  let updatesData = state.outdatedApps || null;
  const selectedUpgrades = new Set();

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Apps, Atualizações &amp; Desinstalador</h2>
        <p>Revise os programas instalados ou verifique atualizações disponíveis para os apps já instalados no seu PC.</p>
      </div>
      <div class="header-actions" id="apps-uninstall-actions">
        <button class="btn btn-secondary" id="btn-apps-refresh">Atualizar Lista</button>
        <button class="btn btn-danger" id="btn-apps-remove-batch" disabled>Remover Selecionados (0)</button>
      </div>
      <div class="header-actions hidden" id="apps-upgrade-actions">
        <button class="btn btn-secondary" id="btn-upg-scan">Buscar Atualizações</button>
        <button class="btn btn-ghost" id="btn-upg-select-all" disabled>Marcar Todos</button>
        <button class="btn btn-success" id="btn-upg-run-batch" disabled>Atualizar Selecionados (0)</button>
      </div>
    </div>
    ${adminBannerHtml(state.isAdmin)}

    <div class="tabs" style="margin-bottom:16px;">
      <button type="button" class="tab-btn active" data-apps-tab="uninstall">1. Apps Instalados &amp; Desinstalador</button>
      <button type="button" class="tab-btn" data-apps-tab="updates">2. Atualizar Apps do PC (Winget)</button>
    </div>

    <div id="apps-tab-uninstall">
      <div class="alert alert-info">O uso detectado e o cuidado com a remoção são informações diferentes. Registros de uso são parciais: uso não identificado não significa que o app pode ser removido. Confira o motivo de cada etiqueta.</div>
      <div class="card" style="margin-bottom:16px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px;">
          <input id="apps-search" type="text" placeholder="Buscar aplicativo pelo nome..." style="flex:1;min-width:240px;max-width:420px;padding:8px 12px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:13px;" />
          <div id="apps-stats" class="stat-sub">Carregando...</div>
        </div>
        <div id="apps-filter-pills" class="users-filter-bar" style="margin-bottom:0;">
          <button type="button" class="btn btn-sm user-filter-btn active" data-filter="all">Todos (0)</button>
          <button type="button" class="btn btn-sm user-filter-btn" data-filter="unknown">Uso não identificado (0)</button>
          <button type="button" class="btn btn-sm user-filter-btn" data-filter="recent">Uso detectado (0)</button>
          <button type="button" class="btn btn-sm user-filter-btn" data-filter="caution">Atenção (0)</button>
          <button type="button" class="btn btn-sm user-filter-btn" data-filter="critical">Componentes protegidos (0)</button>
        </div>
      </div>

      <div id="apps-list" class="target-list"></div>
    </div>

    <div id="apps-tab-updates" class="hidden">
      <div id="apps-updates-body"></div>
    </div>
  `;

  const uninstallTabEl = document.getElementById('apps-tab-uninstall');
  const updatesTabEl = document.getElementById('apps-tab-updates');
  const uninstallActionsEl = document.getElementById('apps-uninstall-actions');
  const upgradeActionsEl = document.getElementById('apps-upgrade-actions');

  const listEl = document.getElementById('apps-list');
  const statsEl = document.getElementById('apps-stats');
  const searchEl = document.getElementById('apps-search');
  const filterPillsEl = document.getElementById('apps-filter-pills');
  const btnRefresh = document.getElementById('btn-apps-refresh');
  const btnBatch = document.getElementById('btn-apps-remove-batch');

  const updatesBodyEl = document.getElementById('apps-updates-body');
  const btnUpgScan = document.getElementById('btn-upg-scan');
  const btnUpgSelectAll = document.getElementById('btn-upg-select-all');
  const btnUpgRunBatch = document.getElementById('btn-upg-run-batch');

  function syncBatch() {
    btnBatch.textContent = `Remover Selecionados (${selectedIds.size})`;
    btnBatch.disabled = selectedIds.size === 0;
  }

  function syncUpgradeButtons() {
    const items = updatesData?.items || [];
    btnUpgSelectAll.disabled = !state.isOnline || items.length === 0;
    btnUpgSelectAll.textContent = selectedUpgrades.size === items.length && items.length > 0
      ? 'Desmarcar Todos'
      : 'Marcar Todos';
    btnUpgRunBatch.textContent = `Atualizar Selecionados (${selectedUpgrades.size})`;
    btnUpgRunBatch.disabled = !state.isOnline || selectedUpgrades.size === 0;
  }

  function safetyBadge(a) {
    if (a.safety === 'safe') return `<span class="badge badge-gray">${escapeHtml(a.safetyLabel)}</span>`;
    if (a.safety === 'caution') return `<span class="badge badge-amber">${escapeHtml(a.safetyLabel)}</span>`;
    return `<span class="badge badge-red">${escapeHtml(a.safetyLabel)}</span>`;
  }

  function usageBadge(a) {
    const color = ['running', 'recent'].includes(a.usage) ? 'badge-blue' : 'badge-gray';
    return `<span class="badge ${color}" title="${escapeHtml(a.usageReason || '')}">${escapeHtml(a.usageLabel)}</span>`;
  }

  function draw() {
    if (!apps) return;
    const q = searchEl.value.trim().toLowerCase();

    const visibleBase = apps.filter((a) => !a.nonRemovable);
    const counts = {
      all: visibleBase.length,
      unknown: visibleBase.filter((a) => a.safety !== 'critical' && a.usage === 'unknown').length,
      recent: visibleBase.filter((a) => ['recent', 'running'].includes(a.usage)).length,
      caution: visibleBase.filter((a) => a.safety === 'caution').length,
      critical: apps.filter((a) => a.safety === 'critical').length,
    };

    filterPillsEl.querySelectorAll('.user-filter-btn').forEach((btn) => {
      const f = btn.dataset.filter;
      btn.classList.toggle('active', f === activeFilter);
      if (f === 'all') btn.textContent = `Todos (${counts.all})`;
      else if (f === 'unknown') btn.textContent = `Uso não identificado (${counts.unknown})`;
      else if (f === 'recent') btn.textContent = `Uso detectado (${counts.recent})`;
      else if (f === 'caution') btn.textContent = `Atenção (${counts.caution})`;
      else if (f === 'critical') btn.textContent = `Componentes protegidos (${counts.critical})`;
    });

    const filtered = apps.filter((a) => {
      if (activeFilter === 'critical') {
        if (a.safety !== 'critical') return false;
      } else {
        if (a.nonRemovable) return false;
        if (activeFilter === 'unknown' && !(a.safety !== 'critical' && a.usage === 'unknown')) return false;
        if (activeFilter === 'recent' && !['recent', 'running'].includes(a.usage)) return false;
        if (activeFilter === 'caution' && a.safety !== 'caution') return false;
      }

      if (q) {
        const hay = `${a.name} ${a.publisher} ${a.id} ${a.rawId || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    statsEl.textContent = `Mostrando ${filtered.length} aplicativo(s) • Etiquetas indicam evidências e cuidados; não são recomendações de remoção`;

    if (!filtered.length) {
      listEl.innerHTML = `<div class="card stat-sub">Nenhum aplicativo encontrado para esse filtro.</div>`;
      return;
    }

    listEl.innerHTML = filtered.slice(0, 220).map((a) => {
      const checked = selectedIds.has(a.id);
      const isCrit = a.safety === 'critical';
      const originLabel = a.type === 'uwp' ? 'Microsoft Store' : 'Programa do PC';
      return `
        <div class="target-row">
          <input type="checkbox" class="app-select-check" data-id="${escapeHtml(a.id)}" ${checked ? 'checked' : ''} ${isCrit ? 'disabled title="Item protegido do sistema"' : ''} />
          <div class="target-info">
            <div class="target-name">
              ${escapeHtml(a.name)}
              ${safetyBadge(a)}
              ${usageBadge(a)}
            </div>
            <div class="target-desc">
              ${escapeHtml(a.safetyReason)} • ${originLabel} • v${escapeHtml(a.version || '-')}
              ${a.publisher ? ` • ${escapeHtml(a.publisher)}` : ''}
              ${a.sizeBytes > 0 ? ` • ${formatBytes(a.sizeBytes)}` : ''}
              ${a.lastUsed ? ` • Registro de uso: ${escapeHtml(a.lastUsed)}` : ''}
            </div>
          </div>
          <button type="button" class="btn ${isCrit ? 'btn-ghost' : 'btn-danger'} btn-sm btn-uninstall-one" data-id="${escapeHtml(a.id)}" ${isCrit ? 'disabled title="Componente protegido ou dependência"' : ''}>
            ${isCrit ? 'Protegido' : 'Desinstalar'}
          </button>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('.app-select-check').forEach((chk) => {
      chk.addEventListener('change', () => {
        if (chk.checked) selectedIds.add(chk.dataset.id);
        else selectedIds.delete(chk.dataset.id);
        syncBatch();
      });
    });

    listEl.querySelectorAll('.btn-uninstall-one').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = apps.find((x) => x.id === btn.dataset.id);
        if (!target) return;
        if (target.safety === 'critical') return;
        runUninstallQueue([target]);
      });
    });

    syncBatch();
  }

  async function runUninstallQueue(queue) {
    if (!queue.length) return;
    if (queue.some(item => item.safety === 'critical')) {
      showToast('A seleção inclui um componente protegido. Atualize a lista.', 'error');
      return;
    }
    const names = queue.map(item => item.name).join('\n');
    if (!window.confirm('Desinstalar estes aplicativos?\n\n' + names + '\n\nAs etiquetas não garantem remoção segura. Confira se você precisa deles e salve seus arquivos. Pacotes da Store serão removidos somente para o usuário atual.')) return;
    if (hasActiveBackgroundTask()) {
      showToast('Já existe uma tarefa em andamento na barra superior.', 'info');
      return;
    }

    const isBatch = queue.length > 1;
    const modal = openExecutionModal({
      title: isBatch ? `Removendo ${queue.length} Aplicativos` : `Removendo ${queue[0].name}`,
      description: 'Revalidando os aplicativos e executando os desinstaladores. Pacotes da Store: somente usuário atual.',
      estimate: isBatch ? `~${queue.length * 10} seg` : '~10–30 seg',
      steps: isBatch ? queue.map((a) => ({ id: a.id, title: a.name, estimate: '~10 seg' })) : null,
      onCancel: () => window.apexAPI.apps.cancel(),
    });

    const unsub = window.apexAPI.apps.onLog((p) => modal.pushLine(p.line, p.type || 'stdout'));
    let lastCode = 0;
    let cancelled = false;

    try {
      for (let i = 0; i < queue.length; i++) {
        const item = queue[i];
        if (isBatch) modal.setStepState(i, 'running');
        const res = await window.apexAPI.apps.uninstall(item);
        if (res.code !== 0 && (lastCode === 0 || lastCode === 3010 || lastCode === 1641)) lastCode = res.code;
        if (res.cancelled) {
          cancelled = true;
          if (isBatch) modal.setStepState(i, 'cancelled');
          break;
        }
        if (isBatch) modal.setStepState(i, res.code === 0 ? 'done' : 'warn');
      }
      modal.finish({ code: lastCode, cancelled });
      selectedIds.clear();
      await load(true);
    } catch (err) {
      modal.finish({ code: 1, error: err.message });
    } finally {
      unsub();
    }
  }

  function drawUpdates() {
    if (!state.isOnline) {
      btnUpgScan.disabled = true;
      updatesBodyEl.innerHTML = `
        <div class="alert alert-warn">
          <div>
            <strong>Modo Offline ativo:</strong> A verificação de atualizações de aplicativos instalados via <code>Winget</code> requer acesso à internet.
          </div>
        </div>
      `;
      syncUpgradeButtons();
      return;
    }

    btnUpgScan.disabled = false;
    if (!updatesData) {
      updatesBodyEl.innerHTML = `<div class="card stat-sub">Clique em <strong>Buscar Atualizações</strong> acima para verificar quais programas do seu computador possuem versões mais novas.</div>`;
      syncUpgradeButtons();
      return;
    }

    if (!updatesData.available) {
      updatesBodyEl.innerHTML = `<div class="alert alert-warn">${escapeHtml(updatesData.message || 'Winget indisponível.')}</div>`;
      syncUpgradeButtons();
      return;
    }

    const items = updatesData.items || [];
    if (!items.length) {
      updatesBodyEl.innerHTML = `
        <div class="alert alert-success">
          <div><strong>Tudo em dia!</strong> ${escapeHtml(updatesData.message || 'Todos os aplicativos monitorados pelo Winget já estão na versão mais recente.')}</div>
        </div>
      `;
      syncUpgradeButtons();
      return;
    }

    updatesBodyEl.innerHTML = `
      <div class="card" style="margin-bottom:14px;">
        <div class="queue-toolbar">
          <div>
            <div style="font-weight:700;font-size:14px;">${items.length} atualização(ões) disponível(is) no seu PC</div>
            <div class="stat-sub">Marque os aplicativos desejados e clique em <strong>Atualizar Selecionados</strong> para atualizar silenciosamente pelo Winget.</div>
          </div>
        </div>
      </div>
      <div class="target-list">
        ${items.map((item) => {
          const checked = selectedUpgrades.has(item.id);
          return `
            <div class="target-row ${checked ? 'selected' : ''}" style="${checked ? 'border-color:var(--green);background:rgba(16,185,129,0.08);' : ''}">
              <input type="checkbox" class="upg-app-chk" data-id="${escapeHtml(item.id)}" ${checked ? 'checked' : ''} />
              <div class="target-info">
                <div class="target-name">
                  ${escapeHtml(item.name)}
                  <span class="badge badge-gray">${escapeHtml(item.id)}</span>
                  <span class="badge badge-amber">v${escapeHtml(item.version)}</span>
                  <span style="color:var(--text-muted);font-size:12px;">→</span>
                  <span class="badge badge-green">v${escapeHtml(item.available)}</span>
                </div>
                <div class="target-desc">Origem: ${escapeHtml(item.source || 'winget')}</div>
              </div>
              <button type="button" class="btn btn-primary btn-sm btn-upg-one" data-id="${escapeHtml(item.id)}">Atualizar</button>
            </div>
          `;
        }).join('')}
      </div>
    `;

    updatesBodyEl.querySelectorAll('.upg-app-chk').forEach((chk) => {
      chk.addEventListener('change', () => {
        if (chk.checked) selectedUpgrades.add(chk.dataset.id);
        else selectedUpgrades.delete(chk.dataset.id);
        drawUpdates();
      });
    });

    updatesBodyEl.querySelectorAll('.btn-upg-one').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = items.find((x) => x.id === btn.dataset.id);
        if (target) runUpgradeQueue([target]);
      });
    });

    syncUpgradeButtons();
  }

  async function scanUpdates() {
    if (!state.isOnline) {
      drawUpdates();
      return;
    }
    btnUpgScan.disabled = true;
    btnUpgScan.textContent = 'Buscando...';
    updatesBodyEl.innerHTML = `<div class="card" style="display:flex;align-items:center;gap:10px;"><div class="spinner-sm"></div><span>Consultando versões disponíveis dos aplicativos instalados via Winget...</span></div>`;
    try {
      const res = await window.apexAPI.apps.checkUpdates();
      updatesData = res;
      state.outdatedApps = res;
      selectedUpgrades.clear();
      (res?.items || []).forEach((it) => selectedUpgrades.add(it.id));
      drawUpdates();
    } catch (err) {
      updatesBodyEl.innerHTML = `<div class="alert alert-warn">Erro ao consultar atualizações: ${escapeHtml(err.message)}</div>`;
    } finally {
      btnUpgScan.disabled = false;
      btnUpgScan.textContent = 'Buscar Atualizações';
    }
  }

  async function runUpgradeQueue(queue) {
    if (!queue.length) return;
    if (hasActiveBackgroundTask()) {
      showToast('Já existe uma tarefa em andamento na barra superior.', 'info');
      return;
    }

    const modal = openExecutionModal({
      title: queue.length > 1 ? `Atualizando ${queue.length} Aplicativos` : `Atualizando ${queue[0].name}`,
      description: 'Baixando e instalando as novas versões em sequência via Winget.',
      estimate: `~${queue.length}–${Math.max(1, queue.length * 2)} min`,
      steps: queue.map((a) => ({ id: a.id, title: `${a.name} (${a.version} → ${a.available})`, estimate: '~1 min' })),
      onCancel: () => window.apexAPI.apps.cancel(),
    });

    const unsub = window.apexAPI.apps.onLog((p) => modal.pushLine(p.line, p.type || 'stdout'));
    let lastCode = 0;
    let cancelled = false;

    try {
      for (let i = 0; i < queue.length; i++) {
        const item = queue[i];
        modal.setStepState(i, 'running');
        const res = await window.apexAPI.apps.upgrade(item.id);
        if (res.code !== 0 && (lastCode === 0 || lastCode === 3010 || lastCode === 1641)) lastCode = res.code;
        if (res.cancelled) {
          cancelled = true;
          modal.setStepState(i, 'cancelled');
          break;
        }
        modal.setStepState(i, res.code === 0 ? 'done' : 'warn');
      }
      modal.finish({ code: lastCode, cancelled });
      await scanUpdates();
    } catch (err) {
      modal.finish({ code: 1, error: err.message });
    } finally {
      unsub();
    }
  }

  async function load(force = false) {
    btnRefresh.disabled = true;
    listEl.innerHTML = `<div class="card" style="display:flex;align-items:center;gap:10px;"><div class="spinner-sm"></div><span>Mapeando aplicativos Win32, Loja/UWP e histórico de uso...</span></div>`;
    try {
      apps = force || !state.installedApps
        ? await window.apexAPI.apps.list()
        : state.installedApps;
      state.installedApps = apps;
      draw();
    } catch (err) {
      listEl.innerHTML = `<div class="alert alert-warn">Erro ao listar aplicativos: ${escapeHtml(err.message)}</div>`;
    } finally {
      btnRefresh.disabled = false;
    }
  }

  container.querySelectorAll('[data-apps-tab]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      activeTab = btn.dataset.appsTab;
      container.querySelectorAll('[data-apps-tab]').forEach((b) => {
        b.classList.toggle('active', b.dataset.appsTab === activeTab);
      });
      const isUninst = activeTab === 'uninstall';
      uninstallTabEl.classList.toggle('hidden', !isUninst);
      uninstallActionsEl.classList.toggle('hidden', !isUninst);
      updatesTabEl.classList.toggle('hidden', isUninst);
      upgradeActionsEl.classList.toggle('hidden', isUninst);
      if (!isUninst) {
        if (!updatesData && state.isOnline) await scanUpdates();
        else drawUpdates();
      }
    });
  });

  searchEl.addEventListener('input', draw);
  filterPillsEl.querySelectorAll('.user-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter;
      draw();
    });
  });

  btnRefresh.addEventListener('click', () => load(true));
  btnBatch.addEventListener('click', () => {
    const queue = apps.filter((a) => selectedIds.has(a.id));
    if (queue.length) runUninstallQueue(queue);
  });

  btnUpgScan.addEventListener('click', scanUpdates);
  btnUpgSelectAll.addEventListener('click', () => {
    const items = updatesData?.items || [];
    if (selectedUpgrades.size === items.length) {
      selectedUpgrades.clear();
    } else {
      items.forEach((it) => selectedUpgrades.add(it.id));
    }
    drawUpdates();
  });
  btnUpgRunBatch.addEventListener('click', () => {
    const items = updatesData?.items || [];
    const queue = items.filter((it) => selectedUpgrades.has(it.id));
    if (queue.length) runUpgradeQueue(queue);
  });

  await load(false);
}
