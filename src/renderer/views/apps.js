import { formatBytes, escapeHtml, showToast, adminBannerHtml } from '../utils.js';
import { openExecutionModal, hasActiveBackgroundTask } from './executionModal.js';

export async function renderApps(container, state) {
  let apps = state.installedApps || null;
  let activeFilter = 'all';
  const selectedIds = new Set();

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Apps Instalados & Desinstalador</h2>
        <p>Veja o que está instalado no seu PC, o que você usa mais e o que pode apagar sem risco.</p>
      </div>
      <div class="header-actions">
        <button class="btn btn-secondary" id="btn-apps-refresh">Atualizar Lista</button>
        <button class="btn btn-danger" id="btn-apps-remove-batch" disabled>Remover Selecionados (0)</button>
      </div>
    </div>
    ${adminBannerHtml(state.isAdmin)}

    <div class="card" style="margin-bottom:16px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px;">
        <input id="apps-search" type="text" placeholder="Buscar aplicativo pelo nome..." style="flex:1;min-width:240px;max-width:420px;padding:8px 12px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:13px;" />
        <div id="apps-stats" class="stat-sub">Carregando...</div>
      </div>
      <div id="apps-filter-pills" class="users-filter-bar" style="margin-bottom:0;">
        <button type="button" class="btn btn-sm user-filter-btn active" data-filter="all">Todos (0)</button>
        <button type="button" class="btn btn-sm user-filter-btn" data-filter="safe">Pode apagar (0)</button>
        <button type="button" class="btn btn-sm user-filter-btn" data-filter="unused">Sem uso recente (0)</button>
        <button type="button" class="btn btn-sm user-filter-btn" data-filter="frequent">Usa muito (0)</button>
        <button type="button" class="btn btn-sm user-filter-btn" data-filter="caution">Atenção (0)</button>
        <button type="button" class="btn btn-sm user-filter-btn" data-filter="critical">Protegidos do Windows (0)</button>
      </div>
    </div>

    <div id="apps-list" class="target-list"></div>
  `;

  const listEl = document.getElementById('apps-list');
  const statsEl = document.getElementById('apps-stats');
  const searchEl = document.getElementById('apps-search');
  const filterPillsEl = document.getElementById('apps-filter-pills');
  const btnRefresh = document.getElementById('btn-apps-refresh');
  const btnBatch = document.getElementById('btn-apps-remove-batch');

  function syncBatch() {
    btnBatch.textContent = `Remover Selecionados (${selectedIds.size})`;
    btnBatch.disabled = selectedIds.size === 0;
  }

  function safetyBadge(a) {
    if (a.safety === 'safe') return `<span class="badge badge-green">${escapeHtml(a.safetyLabel)}</span>`;
    if (a.safety === 'caution') return `<span class="badge badge-amber">${escapeHtml(a.safetyLabel)}</span>`;
    return `<span class="badge badge-red">${escapeHtml(a.safetyLabel)}</span>`;
  }

  function usageBadge(a) {
    if (a.usage === 'frequent') return `<span class="badge badge-blue">${escapeHtml(a.usageLabel)}</span>`;
    if (a.usage === 'occasional') return `<span class="badge badge-gray">${escapeHtml(a.usageLabel)}</span>`;
    return `<span class="badge badge-gray" style="opacity:0.75;">${escapeHtml(a.usageLabel)}</span>`;
  }

  function draw() {
    if (!apps) return;
    const q = searchEl.value.trim().toLowerCase();

    const visibleBase = apps.filter((a) => !a.nonRemovable);
    const counts = {
      all: visibleBase.length,
      safe: visibleBase.filter((a) => a.safety === 'safe').length,
      unused: visibleBase.filter((a) => a.safety !== 'critical' && a.usage === 'unused').length,
      frequent: visibleBase.filter((a) => a.usage === 'frequent').length,
      caution: visibleBase.filter((a) => a.safety === 'caution').length,
      critical: apps.filter((a) => a.safety === 'critical').length,
    };

    filterPillsEl.querySelectorAll('.user-filter-btn').forEach((btn) => {
      const f = btn.dataset.filter;
      btn.classList.toggle('active', f === activeFilter);
      if (f === 'all') btn.textContent = `Todos (${counts.all})`;
      else if (f === 'safe') btn.textContent = `Pode apagar (${counts.safe})`;
      else if (f === 'unused') btn.textContent = `Sem uso recente (${counts.unused})`;
      else if (f === 'frequent') btn.textContent = `Usa muito (${counts.frequent})`;
      else if (f === 'caution') btn.textContent = `Atenção (${counts.caution})`;
      else if (f === 'critical') btn.textContent = `Protegidos do Windows (${counts.critical})`;
    });

    const filtered = apps.filter((a) => {
      if (activeFilter === 'critical') {
        if (a.safety !== 'critical') return false;
      } else {
        if (a.nonRemovable) return false;
        if (activeFilter === 'safe' && a.safety !== 'safe') return false;
        if (activeFilter === 'unused' && !(a.safety !== 'critical' && a.usage === 'unused')) return false;
        if (activeFilter === 'frequent' && a.usage !== 'frequent') return false;
        if (activeFilter === 'caution' && a.safety !== 'caution') return false;
      }

      if (q) {
        const hay = `${a.name} ${a.publisher} ${a.id} ${a.rawId || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    statsEl.textContent = `Mostrando ${filtered.length} aplicativo(s) • Verde = Pode apagar • Amarelo = Atenção • Vermelho = Não apagar`;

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
              ${a.lastUsed ? ` • Último uso: ${escapeHtml(a.lastUsed)}` : ''}
            </div>
          </div>
          <button type="button" class="btn ${isCrit ? 'btn-ghost' : 'btn-danger'} btn-sm btn-uninstall-one" data-id="${escapeHtml(a.id)}">
            ${a.type === 'uwp' ? 'Forçar Remoção' : 'Desinstalar'}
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
        if (target.safety === 'critical') {
          const ok = window.confirm(`ATENÇÃO: "${target.name}" é marcado como CRÍTICO do sistema (${target.safetyReason}). Tem certeza absoluta que deseja tentar remover mesmo assim?`);
          if (!ok) return;
        }
        runUninstallQueue([target]);
      });
    });

    syncBatch();
  }

  async function runUninstallQueue(queue) {
    if (!queue.length) return;
    if (hasActiveBackgroundTask()) {
      showToast('Já existe uma tarefa em andamento na barra superior.', 'info');
      return;
    }

    const isBatch = queue.length > 1;
    const modal = openExecutionModal({
      title: isBatch ? `Removendo ${queue.length} Aplicativos` : `Removendo ${queue[0].name}`,
      description: 'Executando desinstalação / remoção forçada de pacotes.',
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
        lastCode = res.code;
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

  await load(false);
}

