import { formatBytes, escapeHtml, showToast, adminBannerHtml } from '../utils.js';
import { openExecutionModal, hasActiveBackgroundTask } from './executionModal.js';

export async function renderDrivers(container, state) {
  let activeTab = 'installed';
  let driverData = state.driverScan || null;
  let onlineUpdates = state.onlineDriverUpdates || null;
  let offlineFolder = state.offlineDriverFolder || '';
  let offlineFiles = state.offlineDriverFiles || [];

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Atualizador de Drivers (Online & Offline)</h2>
        <p>Busque drivers no Windows Update e nos sites oficiais da marca ou instale pacotes baixados (.inf / .exe) offline.</p>
      </div>
      <div class="header-actions">
        <button class="btn btn-secondary" id="btn-backup-drivers">Fazer Backup dos Drivers</button>
      </div>
    </div>
    ${adminBannerHtml(state.isAdmin)}

    <div class="tabs">
      <button class="tab-btn active" data-tab="installed">1. Drivers Instalados & Diagnóstico</button>
      <button class="tab-btn" data-tab="online">2. Atualizar Online (Oficiais & Windows Update)</button>
      <button class="tab-btn" data-tab="offline">3. Instalar Pasta Offline (.inf / .exe)</button>
    </div>

    <div id="drivers-body"></div>
  `;

  const body = document.getElementById('drivers-body');

  function askRestorePointThenRun(actionTitle, proceedFn) {
    let root = document.getElementById('restore-prompt-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'restore-prompt-root';
      document.body.appendChild(root);
    }

    root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-window" style="max-width:520px;">
          <div class="modal-header">
            <div>
              <h3>Criar Ponto de Restauração antes?</h3>
              <p>${escapeHtml(actionTitle)}</p>
            </div>
            <span class="badge badge-amber">Proteção Recomendada</span>
          </div>
          <p style="font-size:13.5px;color:var(--text-muted);line-height:1.5;">
            Recomendamos criar um <strong>Ponto de Restauração do Windows</strong> antes de instalar ou atualizar drivers. Assim, se algum driver causar instabilidade ou tela azul, você pode voltar tudo ao estado anterior.
          </p>
          <div id="rp-status-msg" class="stat-sub hidden"></div>
          <div class="modal-footer" style="flex-wrap:wrap;">
            <button type="button" id="rp-btn-cancel" class="btn btn-ghost btn-sm">Cancelar</button>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" id="rp-btn-skip" class="btn btn-secondary btn-sm">Pular e Instalar Direto</button>
              <button type="button" id="rp-btn-create" class="btn btn-success btn-sm">Criar Ponto e Instalar</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const msgEl = document.getElementById('rp-status-msg');
    const btnCancel = document.getElementById('rp-btn-cancel');
    const btnSkip = document.getElementById('rp-btn-skip');
    const btnCreate = document.getElementById('rp-btn-create');

    const close = () => { root.innerHTML = ''; };

    btnCancel.addEventListener('click', close);
    btnSkip.addEventListener('click', () => {
      close();
      proceedFn();
    });
    btnCreate.addEventListener('click', async () => {
      btnCreate.disabled = true;
      btnSkip.disabled = true;
      btnCancel.disabled = true;
      btnCreate.textContent = 'Criando ponto...';
      msgEl.classList.remove('hidden');
      msgEl.textContent = 'Criando ponto de restauração no Windows (pode levar ~15 segundos)...';
      try {
        await window.apexAPI.sysTools.createRestorePoint('SafeHub - Antes de Atualizar Drivers');
        showToast('Ponto de restauração criado com sucesso!', 'success');
        close();
        proceedFn();
      } catch (err) {
        msgEl.style.color = 'var(--warning-text)';
        msgEl.textContent = `${err.message} Você pode clicar em "Pular e Instalar Direto" se preferir continuar.`;
        btnCreate.disabled = false;
        btnSkip.disabled = false;
        btnCancel.disabled = false;
        btnCreate.textContent = 'Tentar Novamente';
      }
    });
  }

  container.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeTab = btn.dataset.tab;
      renderTab();
    });
  });

  document.getElementById('btn-backup-drivers').addEventListener('click', async () => {
    if (hasActiveBackgroundTask()) {
      showToast('Já existe uma tarefa em andamento na barra superior.', 'info');
      return;
    }
    const dest = await window.apexAPI.drivers.pickFolder('Escolha onde salvar o backup dos drivers');
    if (!dest) return;

    const modal = openExecutionModal({
      title: 'Backup de Drivers Instalados',
      description: `Exportando drivers de terceiros para ${dest}`,
      estimate: '~30 seg–2 min',
      onCancel: () => window.apexAPI.drivers.cancel(),
    });
    const unsub = window.apexAPI.drivers.onLog((p) => modal.pushLine(p.line, p.type || 'stdout'));
    try {
      const res = await window.apexAPI.drivers.backupAll(dest);
      modal.finish({ code: res.code, cancelled: res.cancelled });
    } catch (err) {
      modal.finish({ code: 1, error: err.message });
    } finally {
      unsub();
    }
  });

  async function renderInstalledTab() {
    body.innerHTML = `
      <div class="card" style="margin-bottom:16px;">
        <div class="queue-toolbar">
          <div>
            <div style="font-weight:700;font-size:14.5px;" id="drv-summary-title">Drivers do Computador</div>
            <div class="stat-sub" id="drv-summary-sub">Escaneando dispositivos e assinaturas...</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <input id="drv-search" type="text" placeholder="Filtrar por nome, marca, INF..." style="width:230px;padding:7px 11px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:12.5px;" />
            <select id="drv-filter" style="padding:7px 11px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:12.5px;">
              <option value="all">Todos</option>
              <option value="errors">Com Erro / Faltando</option>
              <option value="Display">Vídeo (GPU)</option>
              <option value="Net">Rede / Wi-Fi</option>
              <option value="MEDIA">Áudio</option>
              <option value="Bluetooth">Bluetooth</option>
            </select>
            <button class="btn btn-primary btn-sm" id="btn-rescan-drivers">Reescanear</button>
          </div>
        </div>
      </div>
      <div id="drv-list" class="target-list"></div>
    `;

    const listEl = document.getElementById('drv-list');
    const titleEl = document.getElementById('drv-summary-title');
    const subEl = document.getElementById('drv-summary-sub');
    const searchEl = document.getElementById('drv-search');
    const filterEl = document.getElementById('drv-filter');
    const btnRescan = document.getElementById('btn-rescan-drivers');

    function drawList() {
      if (!driverData) return;
      const list = driverData.drivers || [];
      const errorsCount = list.filter((d) => d.errorCode > 0).length;
      titleEl.textContent = `${driverData.systemManufacturer || 'PC'} ${driverData.systemModel || ''} • ${list.length} drivers`;
      subEl.innerHTML = errorsCount > 0
        ? `<span style="color:var(--amber);"><strong>${errorsCount} dispositivo(s)</strong> com problema ou driver pendente!</span>`
        : 'Todos os dispositivos detectados estão com driver ativo.';

      const q = searchEl.value.trim().toLowerCase();
      const cat = filterEl.value;
      const filtered = list.filter((d) => {
        if (cat === 'errors' && !(d.errorCode > 0)) return false;
        if (cat !== 'all' && cat !== 'errors' && d.deviceClass !== cat) return false;
        if (q) {
          const hay = `${d.deviceName} ${d.manufacturer} ${d.infName} ${d.hardwareId}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      if (!filtered.length) {
        listEl.innerHTML = `<div class="card stat-sub">Nenhum driver corresponde ao filtro atual.</div>`;
        return;
      }

      listEl.innerHTML = filtered.slice(0, 150).map((d) => {
        const hasErr = d.errorCode > 0;
        return `
          <div class="target-row">
            <div class="target-info">
              <div class="target-name">
                ${escapeHtml(d.deviceName)}
                <span class="badge badge-blue">${escapeHtml(d.deviceClass || 'Sistema')}</span>
                ${hasErr ? `<span class="badge badge-red">Erro #${d.errorCode}</span>` : '<span class="badge badge-green">OK</span>'}
                ${d.isSigned ? '' : '<span class="badge badge-amber">Não assinado</span>'}
              </div>
              <div class="target-desc">
                Fabricante: ${escapeHtml(d.manufacturer || '-')} • Versão: ${escapeHtml(d.driverVersion || '-')} (${escapeHtml(d.driverDate || '-')}) • INF: ${escapeHtml(d.infName || '-')}
              </div>
            </div>
          </div>
        `;
      }).join('');
    }

    async function loadDrivers() {
      btnRescan.disabled = true;
      listEl.innerHTML = `<div class="card" style="display:flex;align-items:center;gap:10px;"><div class="spinner-sm"></div><span>Lendo drivers instalados e Hardware IDs...</span></div>`;
      try {
        driverData = await window.apexAPI.drivers.scanInstalled();
        state.driverScan = driverData;
        drawList();
      } catch (err) {
        listEl.innerHTML = `<div class="alert alert-warn">Erro ao escanear drivers: ${escapeHtml(err.message)}</div>`;
      } finally {
        btnRescan.disabled = false;
      }
    }

    searchEl.addEventListener('input', drawList);
    filterEl.addEventListener('change', drawList);
    btnRescan.addEventListener('click', loadDrivers);

    if (driverData) drawList();
    else await loadDrivers();
  }

  async function renderOnlineTab() {
    if (!state.isOnline) {
      body.innerHTML = `
        <div class="alert alert-warn">
          <div>
            <strong>Modo Offline ativo:</strong> A busca de drivers online (Windows Update e sites dos fabricantes) está desativada porque você iniciou sem internet. Alterne para o Modo Online no topo ou use a aba <strong>3. Instalar Pasta Offline</strong>.
          </div>
        </div>
      `;
      return;
    }

    if (!driverData) {
      driverData = await window.apexAPI.drivers.scanInstalled().catch(() => ({ officialPortals: [] }));
      state.driverScan = driverData;
    }

    const portals = driverData?.officialPortals || [];

    body.innerHTML = `
      <div class="card" style="margin-bottom:16px;">
        <div class="queue-toolbar">
          <div>
            <div style="font-weight:700;font-size:15px;">Busca Automática via Windows Update (Drivers Oficiais)</div>
            <div class="stat-sub">Busca atualizações oficiais de vídeo, áudio, rede/Wi-Fi, chipset/CPU, USB, monitor e firmware/BIOS publicados na Microsoft.</div>
          </div>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-primary btn-sm" id="btn-search-wu">Buscar Atualizações de Drivers</button>
            <button class="btn btn-success btn-sm" id="btn-install-wu" disabled>Instalar Selecionados</button>
          </div>
        </div>
        <div id="wu-results" style="margin-top:14px;" class="target-list">
          <div class="stat-sub">Clique em <strong>Buscar Atualizações de Drivers</strong> para verificar se há novos drivers disponíveis.</div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">
          Sites Oficiais das Marcas Detectadas no seu PC
          <span class="badge badge-blue">${portals.length} marca(s)</span>
        </div>
        <p class="stat-sub" style="margin-bottom:12px;">Clique em qualquer fabricante abaixo para abrir a página oficial de downloads da marca diretamente no navegador.</p>
        <div class="grid-3">
          ${portals.map((p) => `
            <button type="button" class="card card-interactive portal-card" data-url="${escapeHtml(p.url)}">
              <div style="width:100%;">
                <div class="card-title">${escapeHtml(p.name)} <span class="badge badge-gray">${escapeHtml(p.category)}</span></div>
                <p class="stat-sub" style="margin-bottom:10px;word-break:break-all;">${escapeHtml(p.url)}</p>
              </div>
              <span class="btn btn-secondary btn-sm repair-pill-btn">Abrir Site Oficial</span>
            </button>
          `).join('')}
        </div>
      </div>
    `;

    const wuResultsEl = document.getElementById('wu-results');
    const btnSearch = document.getElementById('btn-search-wu');
    const btnInstall = document.getElementById('btn-install-wu');

    function drawWuResults() {
      if (!onlineUpdates) return;
      if (!onlineUpdates.length) {
        wuResultsEl.innerHTML = `<div class="alert alert-info" style="margin-bottom:0;">Nenhuma atualização de driver pendente no Windows Update no momento.</div>`;
        btnInstall.disabled = true;
        return;
      }
      wuResultsEl.innerHTML = onlineUpdates.map((u) => `
        <label class="target-row">
          <input type="checkbox" class="wu-check" data-id="${escapeHtml(u.updateId)}" checked />
          <div class="target-info">
            <div class="target-name">
              ${escapeHtml(u.title)}
              <span class="badge badge-blue">${escapeHtml(u.driverClass || 'Driver')}</span>
              ${u.rebootRequired ? '<span class="badge badge-amber">Requer Reinício</span>' : ''}
            </div>
            <div class="target-desc">
              Fabricante: ${escapeHtml(u.driverManufacturer || '-')} • Data: ${escapeHtml(u.driverVerDate || '-')} • Tamanho máx.: ${formatBytes(u.maxSizeBytes)}
            </div>
          </div>
        </label>
      `).join('');
      btnInstall.disabled = false;
    }

    btnSearch.addEventListener('click', async () => {
      btnSearch.disabled = true;
      btnSearch.textContent = 'Buscando...';
      wuResultsEl.innerHTML = `<div style="display:flex;align-items:center;gap:10px;"><div class="spinner-sm"></div><span>Consultando catálogo do Windows Update (pode levar ~15–40s)...</span></div>`;
      try {
        onlineUpdates = await window.apexAPI.drivers.searchOnline();
        state.onlineDriverUpdates = onlineUpdates;
        drawWuResults();
      } catch (err) {
        wuResultsEl.innerHTML = `<div class="alert alert-warn">Erro na busca online: ${escapeHtml(err.message)}</div>`;
      } finally {
        btnSearch.disabled = false;
        btnSearch.textContent = 'Buscar Atualizações de Drivers';
      }
    });

    btnInstall.addEventListener('click', () => {
      if (hasActiveBackgroundTask()) {
        showToast('Já existe uma tarefa em andamento na barra superior.', 'info');
        return;
      }
      const ids = Array.from(wuResultsEl.querySelectorAll('.wu-check:checked')).map((el) => el.dataset.id);
      if (!ids.length) {
        showToast('Selecione pelo menos um driver.', 'error');
        return;
      }
      askRestorePointThenRun(`Atualizar ${ids.length} driver(s) via Windows Update`, async () => {
        const modal = openExecutionModal({
          title: `Atualizando ${ids.length} Driver(s) via Windows Update`,
          description: 'Baixando e instalando drivers oficiais assinados.',
          estimate: '~1–5 min',
          onCancel: () => window.apexAPI.drivers.cancel(),
        });
        const unsub = window.apexAPI.drivers.onLog((p) => modal.pushLine(p.line, p.type || 'stdout'));
        try {
          const res = await window.apexAPI.drivers.installOnline(ids);
          modal.finish({ code: res.code, cancelled: res.cancelled });
        } catch (err) {
          modal.finish({ code: 1, error: err.message });
        } finally {
          unsub();
        }
      });
    });

    body.querySelectorAll('.portal-card').forEach((card) => {
      card.addEventListener('click', () => window.apexAPI.drivers.openPortal(card.dataset.url));
    });

    if (onlineUpdates) drawWuResults();
  }

  function renderOfflineTab() {
    body.innerHTML = `
      <div class="card" style="margin-bottom:16px;">
        <div class="queue-toolbar">
          <div>
            <div style="font-weight:700;font-size:15px;">Instalar Drivers de Pasta Local (Modo Offline)</div>
            <div class="stat-sub" id="off-folder-sub">${offlineFolder ? `Pasta selecionada: ${escapeHtml(offlineFolder)}` : 'Escolha uma pasta com drivers baixados (.inf) ou instaladores (.exe / .msi).'}</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-primary btn-sm" id="btn-pick-offline-drv">Selecionar Pasta de Drivers...</button>
            <button class="btn btn-success btn-sm" id="btn-install-offline-queue" disabled>Instalar .INF Selecionados (0)</button>
          </div>
        </div>
      </div>
      <div id="off-drv-list" class="target-list"></div>
    `;

    const listEl = document.getElementById('off-drv-list');
    const subEl = document.getElementById('off-folder-sub');
    const btnPick = document.getElementById('btn-pick-offline-drv');
    const btnBatch = document.getElementById('btn-install-offline-queue');

    function syncBatchBtn() {
      const checked = listEl.querySelectorAll('.off-inf-check:checked').length;
      btnBatch.textContent = `Instalar .INF Selecionados (${checked})`;
      btnBatch.disabled = checked === 0;
    }

    function drawFiles() {
      if (!offlineFolder) {
        listEl.innerHTML = `<div class="card stat-sub">Nenhuma pasta selecionada ainda.</div>`;
        syncBatchBtn();
        return;
      }
      if (!offlineFiles.length) {
        listEl.innerHTML = `<div class="alert alert-warn">Nenhum arquivo .inf, .exe ou .msi encontrado nesta pasta.</div>`;
        syncBatchBtn();
        return;
      }
      listEl.innerHTML = offlineFiles.map((f, idx) => {
        const isInf = f.ext === '.inf';
        return `
          <div class="target-row">
            ${isInf ? `<input type="checkbox" class="off-inf-check" data-idx="${idx}" checked />` : ''}
            <div class="target-info">
              <div class="target-name">
                ${escapeHtml(f.name)}
                <span class="badge ${isInf ? 'badge-green' : 'badge-blue'}">${escapeHtml(f.kind)}</span>
              </div>
              <div class="target-desc">${escapeHtml(f.relativePath)} • ${formatBytes(f.sizeBytes)}</div>
            </div>
            <button type="button" class="btn btn-secondary btn-sm btn-run-single-off" data-idx="${idx}">
              ${isInf ? 'Instalar .INF' : 'Abrir Instalador'}
            </button>
          </div>
        `;
      }).join('');

      listEl.querySelectorAll('.off-inf-check').forEach((chk) => {
        chk.addEventListener('change', syncBatchBtn);
      });

      listEl.querySelectorAll('.btn-run-single-off').forEach((btn) => {
        btn.addEventListener('click', () => {
          const pkg = offlineFiles[Number(btn.dataset.idx)];
          if (pkg) runOfflinePackages([pkg]);
        });
      });

      syncBatchBtn();
    }

    function runOfflinePackages(pkgs) {
      if (!pkgs.length) return;
      if (hasActiveBackgroundTask()) {
        showToast('Já existe uma tarefa em andamento na barra superior.', 'info');
        return;
      }
      const label = pkgs.length > 1 ? `Instalar ${pkgs.length} drivers locais` : `Instalar ${pkgs[0].name}`;
      askRestorePointThenRun(label, async () => {
        const isBatch = pkgs.length > 1;
        const modal = openExecutionModal({
          title: isBatch ? `Instalando ${pkgs.length} Drivers Offline` : `Instalando ${pkgs[0].name}`,
          description: 'Aplicando pacotes de driver locais via PnPUtil / Instalador.',
          estimate: isBatch ? `~${pkgs.length * 10} seg` : '~15 seg',
          steps: isBatch ? pkgs.map((p) => ({ id: p.fullPath, title: p.name, estimate: '~10 seg' })) : null,
          onCancel: () => window.apexAPI.drivers.cancel(),
        });
        const unsub = window.apexAPI.drivers.onLog((p) => modal.pushLine(p.line, p.type || 'stdout'));
        let lastCode = 0;
        let cancelled = false;
        try {
          for (let i = 0; i < pkgs.length; i++) {
            if (isBatch) modal.setStepState(i, 'running');
            const res = await window.apexAPI.drivers.installOffline(pkgs[i]);
            if (res.code !== 0 && (lastCode === 0 || lastCode === 3010 || lastCode === 1641)) lastCode = res.code;
            if (res.cancelled) {
              cancelled = true;
              if (isBatch) modal.setStepState(i, 'cancelled');
              break;
            }
            if (isBatch) modal.setStepState(i, res.code === 0 ? 'done' : 'warn');
          }
          modal.finish({ code: lastCode, cancelled });
        } catch (err) {
          modal.finish({ code: 1, error: err.message });
        } finally {
          unsub();
        }
      });
    }

    btnPick.addEventListener('click', async () => {
      const folder = await window.apexAPI.drivers.pickFolder('Selecionar pasta com drivers baixados');
      if (!folder) return;
      offlineFolder = folder;
      state.offlineDriverFolder = folder;
      subEl.textContent = `Pasta selecionada: ${folder}`;
      offlineFiles = await window.apexAPI.drivers.scanOfflineFolder(folder);
      state.offlineDriverFiles = offlineFiles;
      drawFiles();
    });

    btnBatch.addEventListener('click', () => {
      const pkgs = Array.from(listEl.querySelectorAll('.off-inf-check:checked')).map((c) => offlineFiles[Number(c.dataset.idx)]).filter(Boolean);
      runOfflinePackages(pkgs);
    });

    drawFiles();
  }

  function renderTab() {
    if (activeTab === 'installed') renderInstalledTab();
    else if (activeTab === 'online') renderOnlineTab();
    else if (activeTab === 'offline') renderOfflineTab();
  }

  renderTab();
}

