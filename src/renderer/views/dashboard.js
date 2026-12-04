import { formatBytes, escapeHtml, adminBannerHtml } from '../utils.js';

export async function renderDashboard(container, state, navigate) {
  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Visão Geral do Sistema</h2>
        <p>Resumo rápido da máquina, status de proteção e atalhos principais.</p>
      </div>
      <div class="header-actions">
        <button class="btn btn-secondary" id="btn-refresh-dash">Atualizar Dados</button>
      </div>
    </div>
    ${adminBannerHtml(state.isAdmin)}
    <div id="dash-content">
      <div class="card" style="display:flex;align-items:center;gap:12px;">
        <div class="spinner-sm"></div>
        <span>Coletando informações do Windows...</span>
      </div>
    </div>
  `;

  async function load(forceRefresh = false) {
    const content = document.getElementById('dash-content');
    try {
      const overviewPromise = (!forceRefresh && (state.overview ? Promise.resolve(state.overview) : state.overviewPromise))
        || window.apexAPI.system.getOverview();

      const [overview, history] = await Promise.all([
        overviewPromise,
        window.apexAPI.system.getHistory(),
      ]);
      state.overview = overview;

      const hostFooter = document.getElementById('sidebar-host-info');
      if (hostFooter && overview) {
        hostFooter.textContent = `${overview.hostname} • ${overview.osCaption}`;
      }

      const ramUsed = Math.max(0, (overview.totalRamBytes || 0) - (overview.freeRamBytes || 0));
      const ramPct = overview.totalRamBytes ? Math.round((ramUsed / overview.totalRamBytes) * 100) : 0;
      const diskTotal = (overview.driveFreeBytes || 0) + (overview.driveUsedBytes || 0);
      const diskPct = diskTotal ? Math.round(((overview.driveUsedBytes || 0) / diskTotal) * 100) : 0;
      const lastClean = history?.cleaningLogs?.[0];

      content.innerHTML = `
        <div class="grid-4" style="margin-bottom:16px;">
          <div class="card">
            <div class="card-title">Modo Atual <span class="badge ${state.isOnline ? 'badge-green' : 'badge-amber'}">${state.isOnline ? 'ONLINE' : 'OFFLINE'}</span></div>
            <div class="stat-value">${state.isOnline ? 'Conectado' : 'Local'}</div>
            <div class="stat-sub">${state.isOnline ? 'Todos os recursos ativos' : 'Recursos de rede pausados'}</div>
          </div>
          <div class="card">
            <div class="card-title">Memória RAM <span class="badge badge-blue">${ramPct}% em uso</span></div>
            <div class="stat-value">${formatBytes(ramUsed)}</div>
            <div class="stat-sub">de ${formatBytes(overview.totalRamBytes)} instalados</div>
            <div class="progress-bar"><div class="progress-fill" style="width:${ramPct}%"></div></div>
          </div>
          <div class="card">
            <div class="card-title">Disco (${escapeHtml(overview.driveLetter || 'C:')}) <span class="badge ${diskPct > 85 ? 'badge-red' : 'badge-green'}">${diskPct}% usado</span></div>
            <div class="stat-value">${formatBytes(overview.driveFreeBytes)} livres</div>
            <div class="stat-sub">de ${formatBytes(diskTotal)} totais</div>
            <div class="progress-bar"><div class="progress-fill" style="width:${diskPct}%"></div></div>
          </div>
          <div class="card">
            <div class="card-title">Última Limpeza <span class="badge badge-gray">${history?.cleaningLogs?.length || 0} registros</span></div>
            <div class="stat-value">${lastClean ? formatBytes(lastClean.freedBytes) : 'Nenhuma'}</div>
            <div class="stat-sub">${lastClean ? new Date(lastClean.timestamp).toLocaleString('pt-BR') : 'Execute sua primeira limpeza'}</div>
          </div>
        </div>

        <div class="grid-2" style="margin-bottom:16px;">
          <div class="card">
            <div class="card-title">Resumo do Computador</div>
            <div class="kv-list">
              <div class="kv-item"><span class="kv-label">Computador / Usuário</span><span class="kv-val">${escapeHtml(overview.hostname)} / ${escapeHtml(overview.username)}</span></div>
              <div class="kv-item"><span class="kv-label">Sistema Operacional</span><span class="kv-val">${escapeHtml(overview.osCaption)} (Build ${escapeHtml(overview.osBuild)})</span></div>
              <div class="kv-item"><span class="kv-label">Processador</span><span class="kv-val">${escapeHtml(overview.cpuName)}</span></div>
              <div class="kv-item"><span class="kv-label">Fabricante / Modelo</span><span class="kv-val">${escapeHtml(overview.manufacturer)} ${escapeHtml(overview.model)}</span></div>
              <div class="kv-item"><span class="kv-label">Tempo Ligado (Uptime)</span><span class="kv-val">${overview.uptimeHours} horas</span></div>
              <div class="kv-item"><span class="kv-label">Defender Tempo Real</span><span class="kv-val">${overview.defenderRealtime === true ? 'Ativado' : overview.defenderRealtime === false ? 'Desativado' : 'Não disponível'}</span></div>
            </div>
          </div>

          <div class="card">
            <div class="card-title">Ações Rápidas</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px;">
              <button class="btn btn-primary btn-sm" data-go="cleaner">Limpeza, Reparo & Antivírus</button>
              <button class="btn btn-secondary btn-sm" data-go="hardware">Peças do PC (Hardware)</button>
              <button class="btn btn-secondary btn-sm" data-go="health">Saúde, Histórico & OC</button>
              <button class="btn btn-secondary btn-sm" data-go="drivers">Drivers Online / Offline</button>
              <button class="btn btn-secondary btn-sm" data-go="apps">Apps & Desinstalador</button>
              <button class="btn btn-secondary btn-sm" data-go="processes">Processos & Restauração</button>
              <button class="btn btn-success btn-sm" data-go="installer">Instalador em Lote</button>
              <button class="btn btn-ghost btn-sm" id="btn-reopen-gate">Modo Online / Offline</button>
            </div>
            <div style="margin-top:12px;font-size:12.5px;color:var(--text-muted);">
              ${state.isOnline
                ? 'No <strong>Modo Online</strong>, todos os recursos de nuvem (Winget, Windows Update de drivers, assinaturas Defender e DISM online) estão liberados.'
                : 'No <strong>Modo Offline</strong>, limpeza, SFC/DISM local, hardware, saúde, drivers locais, remoção de apps, processos e instaladores locais funcionam normalmente.'}
            </div>
          </div>
        </div>
      `;

      content.querySelectorAll('[data-go]').forEach((btn) => {
        btn.addEventListener('click', () => navigate(btn.dataset.go));
      });
      document.getElementById('btn-reopen-gate')?.addEventListener('click', () => {
        document.getElementById('startup-gate').classList.remove('hidden');
      });
    } catch (err) {
      content.innerHTML = `<div class="alert alert-warn">Erro ao carregar dados do sistema: ${escapeHtml(err.message)}</div>`;
    }
  }

  document.getElementById('btn-refresh-dash')?.addEventListener('click', () => load(true));
  await load(false);
}

