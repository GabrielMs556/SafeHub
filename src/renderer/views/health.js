import { formatBytes, escapeHtml, showToast, adminBannerHtml } from '../utils.js';

function buildSparklineSvg(values, color = '#38bdf8', maxVal = 100) {
  if (!values || values.length < 2) {
    return `<div class="stat-sub">Colete pelo menos 2 medições para gerar o gráfico.</div>`;
  }
  const ordered = [...values].reverse(); // oldest -> newest
  const w = 320;
  const h = 64;
  const pad = 4;
  const max = Math.max(maxVal, ...ordered, 1);
  const pts = ordered.map((v, idx) => {
    const x = pad + (idx / (ordered.length - 1)) * (w - pad * 2);
    const y = h - pad - ((Math.max(0, v) / max) * (h - pad * 2));
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const areaPts = `${pad},${h - pad} ${pts.join(' ')} ${w - pad},${h - pad}`;
  return `
    <svg viewBox="0 0 ${w} ${h}" class="sparkline-svg" preserveAspectRatio="none">
      <polygon points="${areaPts}" fill="${color}" fill-opacity="0.14" />
      <polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  `;
}

export async function renderHealth(container, state) {
  let autoMonitorTimer = null;
  let measuring = false;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Saúde do Hardware, Histórico & Overclock</h2>
        <p>Monitore CPU, RAM, SSD/HD (SMART), frequência/XMP, planos de desempenho e histórico de eventos do Windows.</p>
      </div>
      <div class="header-actions">
        <label class="toggle-chip">
          <input type="checkbox" id="chk-health-auto" />
          <span>Monitorar a cada 2s</span>
        </label>
        <button class="btn btn-primary" id="btn-health-measure">Medir & Salvar Histórico</button>
      </div>
    </div>
    ${adminBannerHtml(state.isAdmin)}

    <div id="health-body">
      <div class="card" style="display:flex;align-items:center;gap:12px;">
        <div class="spinner-sm"></div>
        <span>Coletando telemetria de CPU, RAM, SSD/HD e eventos do sistema...</span>
      </div>
    </div>
  `;

  const body = document.getElementById('health-body');
  const btnMeasure = document.getElementById('btn-health-measure');
  const chkAuto = document.getElementById('chk-health-auto');

  function stopAutoIfDetached() {
    if (!document.body.contains(body)) {
      if (autoMonitorTimer) clearInterval(autoMonitorTimer);
      autoMonitorTimer = null;
      return true;
    }
    return false;
  }

  async function refresh(saveToHistory = true) {
    if (stopAutoIfDetached() || measuring) return;
    measuring = true;
    btnMeasure.disabled = true;
    btnMeasure.textContent = 'Medindo...';

    try {
      const [snap, events] = await Promise.all([
        window.apexAPI.health.getSnapshot(saveToHistory),
        state.hardwareEvents ? Promise.resolve(state.hardwareEvents) : window.apexAPI.health.getEvents(),
      ]);
      const history = await window.apexAPI.system.getHistory();
      state.hardwareEvents = events;
      if (stopAutoIfDetached()) return;

      const cpu = snap.cpu || {};
      const ram = snap.ram || {};
      const disks = snap.disks || [];
      const healthHist = history?.healthSnapshots || [];

      const cpuBadge = /overclock|turbo/i.test(cpu.clockStatus) ? 'badge-blue' : 'badge-green';
      const xmpBadge = /abaixo/i.test(ram.xmpStatus) ? 'badge-amber' : 'badge-green';

      const cpuLoads = healthHist.slice(0, 24).filter(s => s.cpuLoad != null && Number.isFinite(Number(s.cpuLoad))).map(s => Number(s.cpuLoad));
      const ramPcts = healthHist.slice(0, 24).map((s) => Number(s.ramUsagePct) || 0);
      const clockMhzs = healthHist.slice(0, 24).map((s) => Number(s.cpuClockMhz) || 0);

      body.innerHTML = `
        <div class="grid-3" style="margin-bottom:16px;">
          <div class="card">
            <div class="card-title">
              Processador (CPU)
              <span class="badge ${cpuBadge}">${escapeHtml(cpu.clockStatus || 'Nominal')}</span>
            </div>
            <div class="stat-value">${cpu.loadPercent == null ? 'Aguardando leitura' : `${cpu.loadPercent}%`} <span style="font-size:14px;color:var(--text-muted);font-weight:500;">uso</span></div>
            <div class="stat-sub">${escapeHtml(cpu.name)}</div>
            <div class="progress-bar" style="margin-bottom:10px;"><div class="progress-fill" style="width:${cpu.loadPercent ?? 0}%"></div></div>
            <div class="kv-list">
              <div class="kv-item"><span class="kv-label">Clock estimado / Referência</span><span class="kv-val">${cpu.currentClockMhz || '-'} MHz / ${cpu.baseClockMhz || '-'} MHz</span></div>
              <div class="kv-item"><span class="kv-label">Temperatura da zona térmica (ACPI)</span><span class="kv-val">${cpu.temperatureC != null ? `${cpu.temperatureC} °C` : 'Sensor indisponível'}</span></div>
              <div class="kv-item"><span class="kv-label">Plano de Energia</span><span class="kv-val">${escapeHtml(cpu.powerMode || '-')}</span></div>
            </div>
          </div>

          <div class="card">
            <div class="card-title">
              Memória RAM
              <span class="badge ${xmpBadge}">${ram.usagePercent ?? 0}% usada</span>
            </div>
            <div class="stat-value">${formatBytes(ram.usedBytes)} <span style="font-size:14px;color:var(--text-muted);font-weight:500;">de ${formatBytes(ram.totalBytes)}</span></div>
            <div class="stat-sub">${escapeHtml(ram.xmpStatus)}</div>
            <div class="progress-bar" style="margin-bottom:10px;"><div class="progress-fill" style="width:${ram.usagePercent ?? 0}%"></div></div>
            <div class="kv-list">
              <div class="kv-item"><span class="kv-label">Livre agora</span><span class="kv-val">${formatBytes(ram.freeBytes)}</span></div>
              <div class="kv-item"><span class="kv-label">Velocidade ativa / Nominal</span><span class="kv-val">${ram.configuredSpeedMhz || '-'} / ${ram.ratedSpeedMhz || '-'} MT/s</span></div>
              <div class="kv-item"><span class="kv-label">Teste de integridade</span><span class="kv-val"><button type="button" class="btn btn-ghost btn-sm" id="btn-mem-diag" style="padding:2px 8px;">Diagnóstico Windows</button></span></div>
            </div>
          </div>

          <div class="card">
            <div class="card-title">
              Planos de energia do Windows
              <span class="badge badge-gray">${snap.powerPlans?.some(p => p.active) ? 'Plano identificado' : 'Leitura indisponível'}</span>
            </div>
            <p class="stat-sub" style="margin-bottom:10px;">Plano ativo: <strong>${escapeHtml(snap.powerPlans?.find(p => p.active)?.name || 'Não identificado')}</strong>. Estes planos controlam energia e desempenho; não aplicam overclock. As opções variam conforme o computador e podem aumentar o consumo e o aquecimento.</p>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:10px;">
              ${(snap.powerPlans || []).map(plan => `<button type="button" class="btn ${plan.active ? 'btn-primary' : 'btn-secondary'} btn-sm power-plan-btn" data-plan="${escapeHtml(plan.guid)}" aria-pressed="${Boolean(plan.active)}" ${plan.active ? 'disabled' : ''}>${escapeHtml(plan.name)}${plan.active ? ' — Ativo' : ''}</button>`).join('') || '<span class="stat-sub">Não foi possível consultar os planos disponíveis.</span>'}
            </div>
            <p class="stat-sub">Ferramentas externas de sensores e overclock: a compatibilidade depende do hardware. O SafeHub apenas abre a ferramenta; não confirma overclock ativo.</p>
            <div class="kv-list">
              ${(snap.ocTools || []).filter((t) => t.installed).map((t) => `
                <div class="kv-item">
                  <span class="kv-label">${escapeHtml(t.name)}</span>
                  <span class="kv-val"><button type="button" class="btn btn-ghost btn-sm oc-launch-btn" data-path="${escapeHtml(t.path)}" style="padding:2px 8px;">Abrir</button></span>
                </div>
              `).join('') || '<div class="stat-sub">Nenhum app externo de OC (Afterburner/XTU/Ryzen Master) detectado.</div>'}
            </div>
          </div>
        </div>

        <p class="stat-sub">CPU e RAM: leitura de ${escapeHtml(new Date(snap.timestamp).toLocaleTimeString())}. Sensores, frequências e discos: atualização a cada 30s${snap.hardwareTimestamp ? ` (última: ${escapeHtml(new Date(snap.hardwareTimestamp).toLocaleTimeString())})` : ' — leitura indisponível'}. A zona térmica ACPI pode não representar a temperatura interna da CPU.</p>
        <div class="card" style="margin-bottom:16px;">
          <div class="card-title">
            Saúde dos Discos (SSD / NVMe / HDD — SMART)
            <span class="badge badge-gray">${disks.length} unidade(s)</span>
          </div>
          <div class="target-list">
            ${disks.length ? disks.map((d) => {
              const tone = d.score >= 85 ? 'badge-green' : d.score >= 60 ? 'badge-amber' : 'badge-red';
              return `
                <div class="target-row">
                  <div class="target-info">
                    <div class="target-name">
                      ${escapeHtml(d.friendlyName)}
                      <span class="badge badge-blue">${escapeHtml(d.mediaType)} • ${escapeHtml(d.busType)}</span>
                      <span class="badge ${tone}">Avaliação estimada: ${escapeHtml(d.scoreLabel)}</span>
                    </div>
                    <div class="target-desc">
                      Status: ${escapeHtml(d.healthStatus)} • Capacidade: ${formatBytes(d.sizeBytes)}
                      ${d.temperatureC !== null ? ` • Temperatura: ${d.temperatureC} °C` : ''}
                      ${d.wearPercent !== null ? ` • Desgaste SSD: ${d.wearPercent}%` : ''}
                      ${d.powerOnHours !== null ? ` • Horas ligado: ${d.powerOnHours}h` : ''}
                      ${d.readErrors !== null ? ` • Erros Leitura/Escrita: ${d.readErrors}/${d.writeErrors ?? 0}` : ''}
                    </div>
                  </div>
                </div>
              `;
            }).join('') : '<div class="stat-sub">Leitura SMART detalhada indisponível neste contexto (execute o app normalmente fora de sandbox para leitura completa).</div>'}
          </div>
        </div>

        <div class="grid-2" style="margin-bottom:16px;">
          <div class="card">
            <div class="card-title">
              Histórico de Medições (Últimas ${healthHist.length} coletas)
              <button type="button" class="btn btn-ghost btn-sm" id="btn-clear-health-hist">Limpar Histórico</button>
            </div>
            <div style="display:flex;flex-direction:column;gap:12px;">
              <div>
                <div class="stat-sub" style="margin-bottom:4px;">Uso da CPU (%)</div>
                ${buildSparklineSvg(cpuLoads, '#38bdf8', 100)}
              </div>
              <div>
                <div class="stat-sub" style="margin-bottom:4px;">Uso da Memória RAM (%)</div>
                ${buildSparklineSvg(ramPcts, '#10b981', 100)}
              </div>
              <div>
                <div class="stat-sub" style="margin-bottom:4px;">Clock da CPU (MHz)</div>
                ${buildSparklineSvg(clockMhzs, '#a78bfa', Math.max(cpu.baseClockMhz || 4000, ...clockMhzs))}
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-title">
              Histórico de Erros de Hardware no Windows (30 dias)
              <span class="badge ${events.length === 0 ? 'badge-green' : 'badge-amber'}">${events.length} evento(s)</span>
            </div>
            <div class="target-list" style="max-height:270px;overflow-y:auto;">
              ${events.length ? events.map((ev) => `
                <div class="target-row">
                  <div class="target-info">
                    <div class="target-name">
                      ${escapeHtml(ev.provider)} <span class="badge badge-amber">ID ${ev.id}</span>
                      <span class="badge badge-gray">${escapeHtml(ev.time)}</span>
                    </div>
                    <div class="target-desc">${escapeHtml(ev.message)}</div>
                  </div>
                </div>
              `).join('') : '<div class="stat-sub">Nenhum erro crítico de disco, memória, WHEA ou tela azul registrado nos últimos 30 dias.</div>'}
            </div>
          </div>
        </div>
      `;

      document.getElementById('btn-mem-diag')?.addEventListener('click', async () => {
        await window.apexAPI.health.launchMemDiag();
        showToast('Diagnóstico de Memória do Windows aberto!', 'info');
      });

      body.querySelectorAll('.power-plan-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          body.querySelectorAll('.power-plan-btn').forEach(button => { button.disabled = true; });
          try {
            await window.apexAPI.health.setPowerPlan(btn.dataset.plan);
            showToast('Plano de energia alterado com sucesso!', 'success');
            await refresh(false);
          } catch (err) {
            showToast(err.message, 'error');
            await refresh(false);
          }
        });
      });

      body.querySelectorAll('.oc-launch-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await window.apexAPI.health.launchTool(btn.dataset.path);
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });

      document.getElementById('btn-clear-health-hist')?.addEventListener('click', async () => {
        await window.apexAPI.health.clearHistory();
        showToast('Histórico de medições limpo.', 'info');
        await refresh(false);
      });
    } catch (err) {
      body.innerHTML = `<div class="alert alert-warn">Erro ao carregar saúde do sistema: ${escapeHtml(err.message)}</div>`;
    } finally {
      measuring = false;
      btnMeasure.disabled = false;
      btnMeasure.textContent = 'Medir & Salvar Histórico';
    }
  }

  btnMeasure.addEventListener('click', () => refresh(true));
  chkAuto.addEventListener('change', () => {
    if (chkAuto.checked) {
      if (autoMonitorTimer) clearInterval(autoMonitorTimer);
      autoMonitorTimer = setInterval(() => refresh(true), 2000);
      showToast('Monitoramento a cada 2s ativado. Se uma leitura demorar mais, a próxima aguardará sua conclusão.', 'info');
    } else if (autoMonitorTimer) {
      clearInterval(autoMonitorTimer);
      autoMonitorTimer = null;
    }
  });

  await refresh(true);
}

