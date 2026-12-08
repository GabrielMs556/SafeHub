import { formatBytes, escapeHtml, showToast } from '../utils.js';
import { openExecutionModal, hasActiveBackgroundTask } from './executionModal.js';

export async function renderInstaller(container, state) {
  let catalog = [];
  let profiles = [];
  let hiddenCount = 0;
  let activeProfileId = null;
  let editingProfileId = null;
  let installedIds = new Set();
  const selectedIds = new Set();
  let activeTab = state.isOnline ? 'online' : 'offline';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Instalador em Lote de Aplicativos</h2>
        <p>Marque os programas online via Winget ou analise uma pasta/pendrive offline para instalar vários apps de uma vez.</p>
      </div>
      <div class="header-actions" id="inst-online-actions">
        <button class="btn btn-secondary" id="btn-inst-kit">Kit Pós-Formatação</button>
        <button class="btn btn-ghost" id="btn-inst-clear">Limpar Seleção</button>
        <button class="btn btn-success" id="btn-inst-run" disabled>Instalar Selecionados (0)</button>
      </div>
    </div>

    <div class="tabs" style="margin-bottom:16px;">
      <button type="button" class="tab-btn ${activeTab === 'online' ? 'active' : ''}" data-inst-tab="online">
        1. Catálogo Online (Winget) ${state.isOnline ? '' : '— Requer Internet'}
      </button>
      <button type="button" class="tab-btn ${activeTab === 'offline' ? 'active' : ''}" data-inst-tab="offline">
        2. Pasta Local / Pendrive (Offline)
      </button>
    </div>

    <div id="installer-body"></div>
  `;

  const body = document.getElementById('installer-body');
  const onlineActions = document.getElementById('inst-online-actions');
  const btnKit = document.getElementById('btn-inst-kit');
  const btnClear = document.getElementById('btn-inst-clear');
  const btnRun = document.getElementById('btn-inst-run');

  function syncRunBtn() {
    btnRun.textContent = `Instalar Selecionados (${selectedIds.size})`;
    btnRun.disabled = !state.isOnline || selectedIds.size === 0;
  }

  async function renderOfflineMode() {
    onlineActions.classList.add('hidden');

    let offlineFolder = state.offlineInstFolder || '';
    let offlineFiles = state.offlineInstFiles || [];
    let selectedOfflineProfileId = state.offlineInstProfileId || 'kit_pos_formatacao';
    const selectedPaths = new Set();

    body.innerHTML = `<div class="card" style="display:flex;align-items:center;gap:10px;"><div class="spinner-sm"></div><span>Carregando perfis e verificando aplicativos instalados...</span></div>`;

    const [instState, instList] = await Promise.all([
      window.apexAPI.installer.getState().catch(() => null),
      window.apexAPI.installer.getInstalledIds().catch(() => []),
    ]);

    if (instState) {
      catalog = instState.catalog || catalog;
      profiles = instState.profiles || profiles;
    }
    installedIds = new Set(instList || []);

    body.innerHTML = `
      <div class="alert alert-info" style="margin-bottom:14px;">
        <div>
          <strong>Como funciona sem internet:</strong> Um PC desconectado não consegue baixar arquivos da nuvem, mas se você guardar seus instaladores (<code>.exe</code> / <code>.msi</code>) em um pendrive ou pasta, o SafeHub lê tudo automaticamente e mostra quais apps do seu <strong>Kit / Perfis</strong> você tem disponíveis ali!
        </div>
      </div>

      <div class="card" style="margin-bottom:16px;">
        <div class="queue-toolbar">
          <div>
            <div style="font-weight:700;font-size:15px;">Analisador de Pasta / Pendrive Offline</div>
            <div class="stat-sub" id="off-inst-sub">${offlineFolder ? `Pasta: ${escapeHtml(offlineFolder)}` : 'Escolha a pasta ou pendrive onde ficam seus arquivos .exe e .msi.'}</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" id="btn-off-inst-pick">Selecionar Pasta...</button>
            <button type="button" class="btn btn-ghost btn-sm ${offlineFolder ? '' : 'hidden'}" id="btn-off-inst-rescan">Reanalisar Pasta</button>
            <button type="button" class="btn btn-success btn-sm" id="btn-off-inst-run" disabled>Instalar Selecionados (0)</button>
          </div>
        </div>
      </div>

      <div id="off-profile-analysis"></div>
      <div id="off-inst-list"></div>
    `;

    const analysisEl = document.getElementById('off-profile-analysis');
    const listEl = document.getElementById('off-inst-list');
    const subEl = document.getElementById('off-inst-sub');
    const btnPick = document.getElementById('btn-off-inst-pick');
    const btnRescanOff = document.getElementById('btn-off-inst-rescan');
    const btnOffRun = document.getElementById('btn-off-inst-run');

    function syncOff() {
      btnOffRun.textContent = `Instalar Selecionados (${selectedPaths.size})`;
      btnOffRun.disabled = selectedPaths.size === 0;
    }

    function applyOfflineProfile(profileId) {
      selectedOfflineProfileId = profileId;
      state.offlineInstProfileId = profileId;
      const prof = profiles.find((p) => p.id === profileId);
      if (!prof) return;
      const wanted = new Set(prof.appIds || []);
      selectedPaths.clear();
      for (const f of offlineFiles) {
        if (f.matchedAppId && wanted.has(f.matchedAppId)) {
          selectedPaths.add(f.fullPath);
        }
      }
      drawOff();
    }

    function drawOff() {
      if (!offlineFolder) {
        analysisEl.innerHTML = '';
        listEl.innerHTML = `<div class="card stat-sub">Nenhuma pasta selecionada ainda. Clique em <strong>Selecionar Pasta...</strong> acima para o SafeHub analisar seus instaladores.</div>`;
        syncOff();
        return;
      }

      if (!offlineFiles.length) {
        analysisEl.innerHTML = '';
        listEl.innerHTML = `<div class="alert alert-warn">Nenhum instalador <code>.exe</code> ou <code>.msi</code> encontrado nesta pasta (nem nas subpastas).</div>`;
        syncOff();
        return;
      }

      // Mapeia apps reconhecidos por ID
      const foundByAppId = new Map();
      for (const f of offlineFiles) {
        if (f.matchedAppId && !foundByAppId.has(f.matchedAppId)) {
          foundByAppId.set(f.matchedAppId, f);
        }
      }

      // Renderiza análise cruzada com Perfis & Kit Pós-Formatação
      if (profiles.length > 0) {
        const activeProf = profiles.find((p) => p.id === selectedOfflineProfileId) || profiles[0];
        const catalogById = new Map(catalog.map((c) => [c.id, c]));
        const profAppIds = activeProf?.appIds || [];
        const foundCount = profAppIds.filter((id) => foundByAppId.has(id)).length;

        const chipsHtml = profiles.map((p) => {
          const isAct = activeProf && p.id === activeProf.id;
          const total = (p.appIds || []).length;
          const hits = (p.appIds || []).filter((id) => foundByAppId.has(id)).length;
          return `
            <button type="button" class="btn ${isAct ? 'btn-primary' : 'btn-secondary'} btn-sm btn-off-profile" data-prof-id="${escapeHtml(p.id)}">
              ${escapeHtml(p.name)} <span class="badge ${hits > 0 ? 'badge-green' : 'badge-gray'}" style="margin-left:4px;">${hits}/${total}</span>
            </button>
          `;
        }).join('');

        const breakdownHtml = profAppIds.map((id) => {
          const catItem = catalogById.get(id);
          const appName = catItem?.name || id;
          const foundFile = foundByAppId.get(id);
          return `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-radius:8px;background:var(--bg-input);border:1px solid var(--border-light);font-size:12px;">
              <span>${escapeHtml(appName)}</span>
              ${foundFile
                ? `<span class="badge badge-green" title="${escapeHtml(foundFile.relPath || foundFile.name)}">Encontrado: ${escapeHtml(foundFile.name)}</span>`
                : `<span class="badge badge-gray">Falta na pasta</span>`}
            </div>
          `;
        }).join('');

        analysisEl.innerHTML = `
          <div class="card" style="margin-bottom:16px;">
            <div class="queue-toolbar" style="margin-bottom:10px;">
              <div>
                <div style="font-weight:700;font-size:14px;">Análise por Perfil / Kit (${foundCount} de ${profAppIds.length} disponíveis na pasta)</div>
                <div class="stat-sub">Clique em um perfil abaixo para marcar automaticamente todos os instaladores correspondentes encontrados na pasta.</div>
              </div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">${chipsHtml}</div>
            <div class="grid-3">${breakdownHtml}</div>
          </div>
        `;

        analysisEl.querySelectorAll('.btn-off-profile').forEach((btn) => {
          btn.addEventListener('click', () => applyOfflineProfile(btn.dataset.profId));
        });
      }

      const recognized = offlineFiles.filter((f) => Boolean(f.matchedAppId));
      const others = offlineFiles.filter((f) => !f.matchedAppId);

      function renderFileCard(f) {
        const checked = selectedPaths.has(f.fullPath);
        const isInst = f.matchedAppId && installedIds.has(f.matchedAppId);
        const title = f.matchedAppName || f.productName || f.name;
        const details = [
          f.relPath || f.name,
          f.fileVersion ? `v${f.fileVersion}` : '',
          formatBytes(f.sizeBytes),
        ].filter(Boolean).join(' • ');

        return `
          <label class="target-row ${checked ? 'selected' : ''}" style="${checked ? 'border-color:var(--green);background:rgba(16,185,129,0.08);' : ''}">
            <input type="checkbox" class="off-inst-chk" data-path="${escapeHtml(f.fullPath)}" ${checked ? 'checked' : ''} />
            <div class="target-info">
              <div class="target-name">
                ${escapeHtml(title)}
                <span class="badge badge-blue">${escapeHtml(f.ext.toUpperCase())}</span>
                ${f.matchedCategory ? `<span class="badge badge-gray">${escapeHtml(f.matchedCategory)}</span>` : ''}
                ${isInst ? `<span class="badge badge-green">Já instalado</span>` : ''}
              </div>
              <div class="target-desc">${escapeHtml(details)}</div>
            </div>
          </label>
        `;
      }

      let html = '';
      if (recognized.length) {
        html += `
          <div class="card" style="margin-bottom:14px;">
            <div class="card-title">Apps Reconhecidos na Pasta <span class="badge badge-green">${recognized.length}</span></div>
            <div class="target-list">${recognized.map(renderFileCard).join('')}</div>
          </div>
        `;
      }
      if (others.length) {
        html += `
          <div class="card">
            <div class="card-title">Outros Instaladores na Pasta <span class="badge badge-gray">${others.length}</span></div>
            <div class="target-list">${others.map(renderFileCard).join('')}</div>
          </div>
        `;
      }

      listEl.innerHTML = html;
      listEl.querySelectorAll('.off-inst-chk').forEach((c) => {
        c.addEventListener('change', () => {
          if (c.checked) selectedPaths.add(c.dataset.path);
          else selectedPaths.delete(c.dataset.path);
          drawOff();
        });
      });
      syncOff();
    }

    async function scanFolder(folder) {
      offlineFolder = folder;
      state.offlineInstFolder = folder;
      subEl.textContent = `Analisando arquivos em: ${folder}...`;
      btnRescanOff.classList.remove('hidden');
      offlineFiles = await window.apexAPI.installer.scanOffline(folder);
      state.offlineInstFiles = offlineFiles;
      subEl.textContent = `Pasta: ${folder} (${offlineFiles.length} instalador(es) encontrado(s))`;
      selectedPaths.clear();
      // Marca automaticamente os apps reconhecidos (ou do Kit se encontrados)
      const recognized = offlineFiles.filter((f) => Boolean(f.matchedAppId));
      if (recognized.length) {
        recognized.forEach((f) => selectedPaths.add(f.fullPath));
      } else {
        offlineFiles.forEach((f) => selectedPaths.add(f.fullPath));
      }
      drawOff();
    }

    btnPick.addEventListener('click', async () => {
      const folder = await window.apexAPI.drivers.pickFolder('Selecionar pasta ou pendrive com instaladores (.exe / .msi)');
      if (!folder) return;
      await scanFolder(folder);
    });

    btnRescanOff.addEventListener('click', async () => {
      if (!offlineFolder) return;
      await scanFolder(offlineFolder);
    });

    btnOffRun.addEventListener('click', async () => {
      if (hasActiveBackgroundTask()) {
        showToast('Já existe uma tarefa em andamento na barra superior.', 'info');
        return;
      }
      const pkgs = offlineFiles.filter((f) => selectedPaths.has(f.fullPath));
      if (!pkgs.length) return;
      const modal = openExecutionModal({
        title: `Instalando ${pkgs.length} Aplicativo(s) Offline`,
        description: 'Executando instaladores locais em sequência.',
        estimate: `~${pkgs.length * 30} seg`,
        steps: pkgs.map((p) => ({ id: p.fullPath, title: p.matchedAppName || p.name, estimate: '~30 seg' })),
        onCancel: () => window.apexAPI.installer.cancel(),
      });
      const unsub = window.apexAPI.installer.onLog((p) => modal.pushLine(p.line, p.type || 'stdout'));
      let lastCode = 0;
      let cancelled = false;
      try {
        for (let i = 0; i < pkgs.length; i++) {
          modal.setStepState(i, 'running');
          const res = await window.apexAPI.installer.installOffline(pkgs[i]);
          if (res.code !== 0 && (lastCode === 0 || lastCode === 3010 || lastCode === 1641)) lastCode = res.code;
          if (res.cancelled) {
            cancelled = true;
            modal.setStepState(i, 'cancelled');
            break;
          }
          if (res.code === 0) {
            if (pkgs[i].matchedAppId) installedIds.add(pkgs[i].matchedAppId);
            modal.setStepState(i, 'done');
          } else {
            modal.setStepState(i, 'warn');
          }
        }
        modal.finish({ code: lastCode, cancelled });
        drawOff();
      } catch (err) {
        modal.finish({ code: 1, error: err.message });
      } finally {
        unsub();
      }
    });

    // Pré-seleciona arquivos existentes se voltou para a aba na mesma sessão
    if (offlineFiles.length) {
      offlineFiles.forEach((f) => {
        if (f.matchedAppId || offlineFiles.every((x) => !x.matchedAppId)) {
          selectedPaths.add(f.fullPath);
        }
      });
    }
    drawOff();
  }

  async function renderOnlineMode() {
    if (!state.isOnline) {
      onlineActions.classList.add('hidden');
      body.innerHTML = `
        <div class="alert alert-warn">
          <div>
            <strong>Modo Offline ativo:</strong> A aba Online (Winget) precisa de conexão com a internet. Use a aba <strong>2. Pasta Local / Pendrive (Offline)</strong> ao lado para analisar e instalar seus programas locais.
          </div>
        </div>
      `;
      return;
    }

    onlineActions.classList.remove('hidden');
    body.innerHTML = `<div class="card" style="display:flex;align-items:center;gap:10px;"><div class="spinner-sm"></div><span>Carregando catálogo, perfis e detectando aplicativos instalados no Windows...</span></div>`;

    const [instState, wgStatus, instList] = await Promise.all([
      window.apexAPI.installer.getState(),
      window.apexAPI.installer.checkWinget(),
      window.apexAPI.installer.getInstalledIds().catch(() => []),
    ]);

    catalog = instState?.catalog || [];
    profiles = instState?.profiles || [];
    hiddenCount = instState?.hiddenCount || 0;
    installedIds = new Set(instList || []);

    if (!wgStatus?.available) {
      body.innerHTML = `<div class="alert alert-warn">O <strong>winget</strong> (Instalador de Aplicativos da Microsoft) não está disponível neste Windows. Instale o "Instalador de Aplicativo" pela Microsoft Store para habilitar instalações online.</div>`;
      return;
    }

    body.innerHTML = `
      <div class="card" style="margin-bottom:14px;">
        <div class="queue-toolbar" style="margin-bottom:10px;">
          <div>
            <div style="font-weight:700;font-size:14.5px;">Perfis de Instalação</div>
            <div class="stat-sub" id="inst-profile-desc">Use o Kit Pós-Formatação ou crie seus próprios perfis personalizados (ex.: TI, Design, Gamer).</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <button type="button" id="btn-open-save-profile" class="btn btn-primary btn-sm">+ Novo Perfil Personalizado</button>
          </div>
        </div>
        <div id="inst-profiles-bar" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;"></div>

        <form id="form-save-profile" class="hidden" style="margin-top:12px;padding:12px;border-radius:10px;border:1px solid var(--border);background:rgba(56,189,248,0.06);">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <div style="font-weight:700;font-size:13px;" id="prof-form-title">Criar Perfil Personalizado</div>
            <span class="badge badge-blue" id="prof-selected-count">0 app(s) marcado(s)</span>
          </div>
          <div class="stat-sub" style="margin-bottom:10px;">
            Passo 1: Digite um nome para o perfil. • Passo 2: Marque ou desmarque os apps desejados no catálogo abaixo. • Passo 3: Salve!
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <input id="inp-prof-name" type="text" placeholder="Nome do perfil (ex.: TI, Design, Escritório)" style="width:240px;padding:7px 11px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:12.5px;" required />
            <input id="inp-prof-desc" type="text" placeholder="Descrição curta (opcional)" style="width:260px;padding:7px 11px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:12.5px;" />
            <button type="submit" id="btn-submit-profile" class="btn btn-success btn-sm">Salvar Perfil</button>
            <button type="button" id="btn-cancel-save-profile" class="btn btn-ghost btn-sm">Cancelar</button>
          </div>
        </form>
      </div>

      <div class="card" style="margin-bottom:16px;">
        <div class="queue-toolbar">
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <input id="inst-filter-q" type="text" placeholder="Filtrar catálogo..." style="width:220px;padding:7px 11px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:12.5px;" />
            <span class="badge badge-green">Winget ${escapeHtml(wgStatus.version || 'OK')}</span>
            <button type="button" id="btn-inst-rescan" class="btn btn-ghost btn-sm" title="Verificar novamente quais programas já estão instalados neste PC">Reverificar Instalados</button>
            <button type="button" id="btn-inst-restore" class="btn btn-ghost btn-sm hidden">Restaurar Removidos (0)</button>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <button type="button" id="btn-toggle-add-app" class="btn btn-secondary btn-sm">+ Adicionar Novo App</button>
          </div>
        </div>

        <div id="panel-add-app" class="hidden" style="margin-top:12px;padding:14px;border-radius:10px;border:1px solid var(--border);background:rgba(15,23,42,0.5);">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
            <div style="font-weight:700;font-size:13.5px;">Adicionar Novo Aplicativo ao Catálogo</div>
            <button type="button" id="btn-close-add-app" class="btn btn-ghost btn-sm">Fechar</button>
          </div>
          <div class="stat-sub" style="margin-bottom:10px;">
            Digite o nome do programa que você quer (ex.: <strong>Figma</strong>, <strong>Notion</strong>, <strong>GIMP</strong>, <strong>Telegram</strong>), clique em <strong>Buscar</strong> e depois em <strong>+ Adicionar ao Catálogo</strong>.
          </div>

          <form id="form-wg-search" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <input id="inp-wg-search" type="text" placeholder="Digite o nome do programa..." style="width:270px;padding:7px 11px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:12.5px;" />
            <select id="inp-wg-cat" style="padding:7px 11px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:12.5px;">
              <option value="Personalizados">Salvar em: Personalizados</option>
              <option value="Navegadores">Salvar em: Navegadores</option>
              <option value="Utilitários">Salvar em: Utilitários</option>
              <option value="Comunicação & Mídia">Salvar em: Comunicação & Mídia</option>
              <option value="Hardware & Diagnóstico">Salvar em: Hardware & Diagnóstico</option>
              <option value="Jogos & Launchers">Salvar em: Jogos & Launchers</option>
              <option value="Produtividade & Dev">Salvar em: Produtividade & Dev</option>
            </select>
            <button type="submit" id="btn-wg-search" class="btn btn-primary btn-sm">Buscar no Winget</button>
          </form>

          <div id="wg-search-results" class="target-list hidden" style="margin-top:12px;"></div>

          <details style="margin-top:12px;">
            <summary style="cursor:pointer;font-size:12px;color:var(--text-muted);">Não encontrou na busca? Adicionar manualmente sabendo o ID do Winget</summary>
            <form id="form-manual-app" style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <input id="inp-app-name" type="text" placeholder="Nome do app (ex.: Figma)" style="width:180px;padding:7px 11px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:12.5px;" required />
              <input id="inp-app-id" type="text" placeholder="ID Winget (ex.: Figma.Figma)" style="width:210px;padding:7px 11px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:12.5px;" required />
              <input id="inp-app-desc" type="text" placeholder="Descrição curta (opcional)" style="width:210px;padding:7px 11px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:12.5px;" />
              <button type="submit" class="btn btn-success btn-sm">Salvar App Manual</button>
            </form>
          </details>
        </div>
      </div>

      <div id="inst-catalog-grid"></div>
    `;

    const gridEl = document.getElementById('inst-catalog-grid');
    const filterEl = document.getElementById('inst-filter-q');
    const wgResultsEl = document.getElementById('wg-search-results');
    const profilesBarEl = document.getElementById('inst-profiles-bar');
    const profileDescEl = document.getElementById('inst-profile-desc');
    const btnRestore = document.getElementById('btn-inst-restore');
    const btnRescan = document.getElementById('btn-inst-rescan');
    const formSaveProfile = document.getElementById('form-save-profile');
    const profFormTitleEl = document.getElementById('prof-form-title');
    const profSelectedCountEl = document.getElementById('prof-selected-count');
    const btnSubmitProfile = document.getElementById('btn-submit-profile');
    const panelAddApp = document.getElementById('panel-add-app');
    const formManualApp = document.getElementById('form-manual-app');

    function applyState(nextState) {
      if (!nextState) return;
      catalog = nextState.catalog || catalog;
      profiles = nextState.profiles || profiles;
      hiddenCount = typeof nextState.hiddenCount === 'number' ? nextState.hiddenCount : hiddenCount;
    }

    function syncProfileBuilderCount() {
      profSelectedCountEl.textContent = `${selectedIds.size} app(s) marcado(s)`;
    }

    function openProfileBuilder(profileToEdit = null) {
      editingProfileId = profileToEdit ? profileToEdit.id : null;
      if (profileToEdit) {
        selectProfile(profileToEdit.id);
        profFormTitleEl.textContent = `Editando Perfil: ${profileToEdit.name}`;
        btnSubmitProfile.textContent = 'Salvar Alterações';
        document.getElementById('inp-prof-name').value = profileToEdit.name || '';
        document.getElementById('inp-prof-desc').value = profileToEdit.description || '';
      } else {
        profFormTitleEl.textContent = 'Criar Novo Perfil Personalizado';
        btnSubmitProfile.textContent = 'Salvar Perfil';
        formSaveProfile.reset();
      }
      syncProfileBuilderCount();
      formSaveProfile.classList.remove('hidden');
      document.getElementById('inp-prof-name').focus();
    }

    function closeProfileBuilder() {
      editingProfileId = null;
      formSaveProfile.classList.add('hidden');
      formSaveProfile.reset();
    }

    function selectProfile(profileId) {
      const prof = profiles.find((p) => p.id === profileId);
      if (!prof) return;
      activeProfileId = prof.id;
      selectedIds.clear();
      const validIds = new Set(catalog.map((c) => c.id));
      let count = 0;
      for (const id of prof.appIds || []) {
        if (validIds.has(id)) {
          selectedIds.add(id);
          count++;
        }
      }
      profileDescEl.textContent = `${prof.name}: ${prof.description || ''} (${count} apps selecionados)`;
      drawProfiles();
      drawCatalog();
    }

    function drawProfiles() {
      btnRestore.classList.toggle('hidden', hiddenCount <= 0);
      if (hiddenCount > 0) {
        btnRestore.textContent = `Restaurar Removidos (${hiddenCount})`;
      }

      const validIds = new Set(catalog.map((c) => c.id));
      const customOnly = profiles.filter((p) => !p.builtin);

      const chipsHtml = profiles.map((p) => {
        const isActive = activeProfileId === p.id;
        const count = (p.appIds || []).filter((id) => validIds.has(id)).length;
        return `
          <div style="display:inline-flex;align-items:center;border-radius:10px;border:1px solid ${isActive ? 'var(--accent)' : 'var(--border-light)'};background:${isActive ? 'rgba(56,189,248,0.16)' : 'var(--bg-input)'};overflow:hidden;">
            <button type="button" class="btn-select-profile" data-prof-id="${escapeHtml(p.id)}" style="background:transparent;border:none;color:var(--text-main);padding:7px 12px;font-size:12.5px;font-weight:${isActive ? '700' : '500'};cursor:pointer;display:inline-flex;align-items:center;gap:6px;">
              <span>${escapeHtml(p.name)}</span>
              <span class="badge ${isActive ? 'badge-blue' : 'badge-gray'}" style="font-size:10.5px;">${count}</span>
            </button>
            ${!p.builtin ? `
              <button type="button" class="btn-edit-profile" data-prof-id="${escapeHtml(p.id)}" title="Editar apps ou nome deste perfil" style="background:transparent;border:none;border-left:1px solid var(--border-light);color:var(--text-muted);padding:7px 8px;cursor:pointer;font-size:12px;">✎</button>
              <button type="button" class="btn-delete-profile" data-prof-id="${escapeHtml(p.id)}" data-prof-name="${escapeHtml(p.name)}" title="Excluir perfil" style="background:transparent;border:none;border-left:1px solid var(--border-light);color:var(--red);padding:7px 9px;cursor:pointer;font-size:13px;font-weight:700;">×</button>
            ` : ''}
          </div>
        `;
      }).join('');

      const emptyCustomNote = customOnly.length === 0
        ? `<span class="stat-sub" style="font-size:12px;">Nenhum perfil personalizado criado — clique em <strong>+ Novo Perfil Personalizado</strong> para criar os seus.</span>`
        : '';

      profilesBarEl.innerHTML = chipsHtml + emptyCustomNote;

      profilesBarEl.querySelectorAll('.btn-select-profile').forEach((btn) => {
        btn.addEventListener('click', () => selectProfile(btn.dataset.profId));
      });

      profilesBarEl.querySelectorAll('.btn-edit-profile').forEach((btn) => {
        btn.addEventListener('click', () => {
          const prof = profiles.find((p) => p.id === btn.dataset.profId);
          if (prof) openProfileBuilder(prof);
        });
      });

      profilesBarEl.querySelectorAll('.btn-delete-profile').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const profId = btn.dataset.profId;
          const profName = btn.dataset.profName;
          const res = await window.apexAPI.installer.deleteProfile(profId);
          applyState(res);
          if (activeProfileId === profId) {
            activeProfileId = null;
            profileDescEl.textContent = 'Use o Kit Pós-Formatação ou crie seus próprios perfis personalizados (ex.: TI, Design, Gamer).';
          }
          if (editingProfileId === profId) {
            closeProfileBuilder();
          }
          drawProfiles();
          showToast(`Perfil "${profName}" excluído.`, 'info');
        });
      });
    }

    function drawCatalog() {
      const q = filterEl.value.trim().toLowerCase();
      const filtered = catalog.filter((a) => {
        if (!q) return true;
        return `${a.name} ${a.category} ${a.desc} ${a.id}`.toLowerCase().includes(q);
      });

      syncProfileBuilderCount();

      if (!filtered.length) {
        gridEl.innerHTML = `<div class="card stat-sub">Nenhum aplicativo encontrado no catálogo com esse filtro. Clique em "+ Adicionar Novo App" acima para buscar e adicionar.</div>`;
        syncRunBtn();
        return;
      }

      const byCat = new Map();
      for (const app of filtered) {
        if (!byCat.has(app.category)) byCat.set(app.category, []);
        byCat.get(app.category).push(app);
      }

      gridEl.innerHTML = Array.from(byCat.entries()).map(([catName, items]) => `
        <div class="card" style="margin-bottom:14px;">
          <div class="card-title">${escapeHtml(catName)} <span class="badge badge-gray">${items.length}</span></div>
          <div class="grid-3">
            ${items.map((a) => {
              const isSel = selectedIds.has(a.id);
              const isInst = installedIds.has(a.id);
              return `
                <label class="target-row ${isSel ? 'selected' : ''}" style="position:relative;padding-right:34px;${isSel ? 'border-color:var(--green);background:rgba(16,185,129,0.08);' : ''}">
                  <input type="checkbox" class="inst-app-chk" data-id="${escapeHtml(a.id)}" ${isSel ? 'checked' : ''} />
                  <div class="target-info">
                    <div class="target-name">
                      ${escapeHtml(a.name)}
                      ${isInst ? '<span class="badge badge-green">Já instalado</span>' : ''}
                      ${a.isCustom ? '<span class="badge badge-blue">Personalizado</span>' : ''}
                    </div>
                    <div class="target-desc">${escapeHtml(a.desc || a.id)} • ${escapeHtml(a.estimate || '~30 seg')}</div>
                  </div>
                  <button type="button" class="btn-remove-cat-app" data-id="${escapeHtml(a.id)}" data-name="${escapeHtml(a.name)}" title="Remover app do catálogo" style="position:absolute;top:8px;right:8px;width:22px;height:22px;border-radius:6px;border:1px solid transparent;background:transparent;color:var(--text-muted);cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:14px;line-height:1;">×</button>
                </label>
              `;
            }).join('')}
          </div>
        </div>
      `).join('');

      gridEl.querySelectorAll('.inst-app-chk').forEach((chk) => {
        chk.addEventListener('change', () => {
          if (!editingProfileId) activeProfileId = null;
          if (chk.checked) selectedIds.add(chk.dataset.id);
          else selectedIds.delete(chk.dataset.id);
          drawProfiles();
          drawCatalog();
          syncRunBtn();
        });
      });

      gridEl.querySelectorAll('.btn-remove-cat-app').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          const appId = btn.dataset.id;
          const appName = btn.dataset.name;
          selectedIds.delete(appId);
          const res = await window.apexAPI.installer.removeApp(appId);
          applyState(res);
          drawProfiles();
          drawCatalog();
          showToast(`${appName} removido do catálogo.`, 'info');
        });
      });

      syncRunBtn();
    }

    async function refreshInstalledBadges() {
      try {
        const list = await window.apexAPI.installer.getInstalledIds();
        installedIds = new Set(list || []);
        drawCatalog();
      } catch {
        // Ignora erro pontual de detecção
      }
    }

    // Abrir / salvar / cancelar perfil personalizado
    document.getElementById('btn-open-save-profile').addEventListener('click', () => {
      if (formSaveProfile.classList.contains('hidden')) {
        openProfileBuilder(null);
      } else {
        closeProfileBuilder();
      }
    });

    document.getElementById('btn-cancel-save-profile').addEventListener('click', closeProfileBuilder);

    formSaveProfile.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('inp-prof-name').value.trim();
      const description = document.getElementById('inp-prof-desc').value.trim();
      if (!name) {
        showToast('Digite um nome para o perfil.', 'info');
        return;
      }
      if (selectedIds.size === 0) {
        showToast('Marque pelo menos 1 aplicativo no catálogo abaixo antes de salvar.', 'info');
        return;
      }
      const res = await window.apexAPI.installer.saveProfile({
        id: editingProfileId || undefined,
        name,
        description,
        appIds: Array.from(selectedIds),
      });
      if (!res?.ok) {
        showToast(res?.error || 'Não foi possível salvar o perfil.', 'error');
        return;
      }
      const wasEditing = Boolean(editingProfileId);
      applyState(res);
      activeProfileId = res.savedProfileId || null;
      closeProfileBuilder();
      drawProfiles();
      profileDescEl.textContent = `${name}: ${description || 'Perfil personalizado'} (${selectedIds.size} apps selecionados)`;
      showToast(wasEditing ? `Perfil "${name}" atualizado!` : `Perfil "${name}" criado com sucesso!`, 'success');
    });

    // Abrir / fechar painel unificado de Adicionar Novo App
    document.getElementById('btn-toggle-add-app').addEventListener('click', () => {
      panelAddApp.classList.toggle('hidden');
      if (!panelAddApp.classList.contains('hidden')) {
        document.getElementById('inp-wg-search').focus();
      }
    });

    document.getElementById('btn-close-add-app').addEventListener('click', () => {
      panelAddApp.classList.add('hidden');
    });

    // Adicionar manualmente (opção avançada dentro de <details>)
    formManualApp.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('inp-app-name').value.trim();
      const id = document.getElementById('inp-app-id').value.trim();
      const category = document.getElementById('inp-wg-cat').value || 'Personalizados';
      const desc = document.getElementById('inp-app-desc').value.trim();
      const res = await window.apexAPI.installer.addApp({ id, name, category, desc });
      if (!res?.ok) {
        showToast(res?.error || 'Informe o nome e o ID do Winget.', 'error');
        return;
      }
      applyState(res);
      selectedIds.add(id);
      formManualApp.reset();
      drawProfiles();
      drawCatalog();
      await refreshInstalledBadges();
      showToast(`${name} adicionado ao catálogo!`, 'success');
    });

    // Restaurar apps padrão ocultos
    btnRestore.addEventListener('click', async () => {
      const res = await window.apexAPI.installer.restoreCatalog();
      applyState(res);
      drawProfiles();
      drawCatalog();
      await refreshInstalledBadges();
      showToast('Aplicativos padrão restaurados ao catálogo.', 'success');
    });

    // Reverificar apps instalados
    btnRescan.addEventListener('click', async () => {
      btnRescan.disabled = true;
      btnRescan.textContent = 'Verificando...';
      await refreshInstalledBadges();
      btnRescan.disabled = false;
      btnRescan.textContent = 'Reverificar Instalados';
      showToast(`${installedIds.size} aplicativo(s) do catálogo detectado(s) no seu PC.`, 'info');
    });

    // Buscar no Winget e adicionar permanentemente ao catálogo
    document.getElementById('form-wg-search').addEventListener('submit', async (e) => {
      e.preventDefault();
      const q = document.getElementById('inp-wg-search').value.trim();
      if (!q) {
        showToast('Digite o nome de um aplicativo para buscar.', 'info');
        return;
      }
      const btn = document.getElementById('btn-wg-search');
      btn.disabled = true;
      btn.textContent = 'Buscando...';
      wgResultsEl.classList.remove('hidden');
      wgResultsEl.innerHTML = `<div style="display:flex;align-items:center;gap:8px;"><div class="spinner-sm"></div><span>Buscando "${escapeHtml(q)}" na loja Winget...</span></div>`;
      try {
        const res = await window.apexAPI.installer.searchWinget(q);
        if (!res.length) {
          wgResultsEl.innerHTML = `<div class="stat-sub">Nenhum pacote encontrado para "${escapeHtml(q)}". Tente outro nome ou abra a opção avançada abaixo.</div>`;
          return;
        }
        const catalogIds = new Set(catalog.map((c) => c.id.toLowerCase()));
        wgResultsEl.innerHTML = res.slice(0, 10).map((r) => {
          const alreadyIn = catalogIds.has(String(r.id).toLowerCase());
          return `
            <div class="target-row">
              <div class="target-info">
                <div class="target-name">${escapeHtml(r.name)} <span class="badge badge-blue">${escapeHtml(r.id)}</span></div>
                <div class="target-desc">Versão: ${escapeHtml(r.version)}</div>
              </div>
              ${alreadyIn
                ? `<span class="badge badge-green">Já está no catálogo</span>`
                : `<button type="button" class="btn btn-success btn-sm btn-add-custom" data-id="${escapeHtml(r.id)}" data-name="${escapeHtml(r.name)}">+ Adicionar ao Catálogo</button>`}
            </div>
          `;
        }).join('');

        wgResultsEl.querySelectorAll('.btn-add-custom').forEach((b) => {
          b.addEventListener('click', async () => {
            const id = b.dataset.id;
            const name = b.dataset.name;
            const category = document.getElementById('inp-wg-cat').value || 'Personalizados';
            const addRes = await window.apexAPI.installer.addApp({
              id,
              name,
              category,
              desc: `${id} (adicionado via Winget)`,
            });
            applyState(addRes);
            selectedIds.add(id);
            b.outerHTML = `<span class="badge badge-green">Adicionado!</span>`;
            drawProfiles();
            drawCatalog();
            await refreshInstalledBadges();
            showToast(`${name} salvo no catálogo e marcado para instalar!`, 'success');
          });
        });
      } catch (err) {
        wgResultsEl.innerHTML = `<div class="alert alert-warn">${escapeHtml(err.message)}</div>`;
      } finally {
        btn.disabled = false;
        btn.textContent = 'Buscar no Winget';
      }
    });

    btnKit.onclick = () => {
      selectProfile('kit_pos_formatacao');
    };

    btnClear.onclick = () => {
      activeProfileId = null;
      selectedIds.clear();
      profileDescEl.textContent = 'Seleção limpa. Escolha um perfil acima ou marque os aplicativos desejados.';
      drawProfiles();
      drawCatalog();
    };

    btnRun.onclick = async () => {
      if (hasActiveBackgroundTask()) {
        showToast('Já existe uma tarefa em andamento na barra superior.', 'info');
        return;
      }
      const queue = catalog.filter((a) => selectedIds.has(a.id));
      if (!queue.length) return;

      const modal = openExecutionModal({
        title: `Instalando ${queue.length} Aplicativo(s)`,
        description: 'Baixando e instalando os programas selecionados um por um (você pode minimizar para segundo plano).',
        estimate: `~${queue.length}–${Math.max(1, queue.length * 2)} min`,
        steps: queue.map((a) => ({ id: a.id, title: a.name, estimate: a.estimate })),
        onCancel: () => window.apexAPI.installer.cancel(),
      });

      const unsub = window.apexAPI.installer.onLog((p) => modal.pushLine(p.line, p.type || 'stdout'));
      let lastCode = 0;
      let cancelled = false;

      try {
        for (let i = 0; i < queue.length; i++) {
          const item = queue[i];
          modal.setStepState(i, 'running');
          const res = await window.apexAPI.installer.installWinget(item.id);
          if (res.code !== 0 && (lastCode === 0 || lastCode === 3010 || lastCode === 1641)) lastCode = res.code;
          if (res.cancelled) {
            cancelled = true;
            modal.setStepState(i, 'cancelled');
            break;
          }
          if (res.code === 0) {
            installedIds.add(item.id);
            modal.setStepState(i, 'done');
          } else {
            modal.setStepState(i, 'warn');
          }
        }
        modal.finish({ code: lastCode, cancelled });
        drawCatalog();
      } catch (err) {
        modal.finish({ code: 1, error: err.message });
      } finally {
        unsub();
      }
    };

    filterEl.addEventListener('input', drawCatalog);
    drawProfiles();
    drawCatalog();
  }

  async function renderActiveTab() {
    container.querySelectorAll('[data-inst-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.instTab === activeTab);
    });
    if (activeTab === 'offline') {
      await renderOfflineMode();
    } else {
      await renderOnlineMode();
    }
  }

  container.querySelectorAll('[data-inst-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.instTab;
      renderActiveTab();
    });
  });

  await renderActiveTab();
}
