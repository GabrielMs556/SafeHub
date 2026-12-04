import { formatBytes, escapeHtml, showToast, adminBannerHtml } from '../utils.js';
import { openExecutionModal, hasActiveBackgroundTask } from './executionModal.js';

export async function renderScheduler(container, state) {
  let schedState = null;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Manutenção Programada</h2>
        <p>Configure rotinas automáticas para rodar ao ligar o PC e a cada 7 dias pelo Agendador de Tarefas do Windows.</p>
      </div>
      <div class="header-actions">
        <button class="btn btn-success" id="btn-sched-save" disabled>Salvar &amp; Aplicar no Windows</button>
      </div>
    </div>
    ${adminBannerHtml(state.isAdmin)}

    <div id="sched-body">
      <div class="card" style="display:flex;align-items:center;gap:10px;">
        <div class="spinner-sm"></div>
        <span>Carregando agendamentos e histórico...</span>
      </div>
    </div>
  `;

  const bodyEl = document.getElementById('sched-body');
  const btnSave = document.getElementById('btn-sched-save');

  function formatWhen(iso) {
    if (!iso) return 'Ainda não executada';
    try {
      return new Date(iso).toLocaleString('pt-BR');
    } catch {
      return iso;
    }
  }

  function draw() {
    if (!schedState) return;
    const cfg = schedState.config;
    const tasks = schedState.tasks || {};
    const logs = schedState.logs || [];

    btnSave.disabled = false;

    bodyEl.innerHTML = `
      <div class="card" style="margin-bottom:16px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
          <div>
            <div style="font-weight:700;font-size:14.5px;">Como a Manutenção Programada funciona</div>
            <div class="stat-sub" style="margin-top:3px;">
              Ao salvar com as rotinas ativadas, o SafeHub registra tarefas silenciosas no <strong>Agendador de Tarefas do Windows</strong> (sem precisar abrir a janela) e também avisa ao abrir o aplicativo caso alguma rotina esteja pendente.
            </div>
          </div>
          <label style="display:inline-flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;padding:6px 10px;border-radius:8px;background:var(--bg-input);border:1px solid var(--border-light);">
            <input type="checkbox" id="chk-sched-onopen" ${cfg.runOnAppOpen ? 'checked' : ''} />
            <span>Avisar se houver rotina pendente ao abrir o SafeHub</span>
          </label>
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:16px;">
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:10px;">
            <div>
              <div class="card-title" style="margin-bottom:4px;">1. Rotina ao Ligar o PC (Login)</div>
              <div class="stat-sub">Limpeza rápida + checagem leve automática quando você liga o computador.</div>
            </div>
            <span class="badge ${tasks.logon?.registered ? 'badge-green' : 'badge-gray'}" style="white-space:nowrap;flex-shrink:0;" title="Status no Agendador de Tarefas do Windows">
              ${tasks.logon?.registered ? 'Ativa no Windows' : 'Não agendada'}
            </span>
          </div>

          <label class="target-row" style="margin-bottom:10px;border-color:var(--border-light);">
            <input type="checkbox" id="chk-logon-enabled" ${cfg.onLogon?.enabled ? 'checked' : ''} />
            <div class="target-info">
              <div class="target-name">Ativar execução automática ao ligar o Windows</div>
              <div class="target-desc">Última execução: ${escapeHtml(formatWhen(cfg.onLogon?.lastRunAt))}</div>
            </div>
          </label>

          <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px;">
            <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;">
              <input type="checkbox" id="chk-logon-temp" ${cfg.onLogon?.cleanTemp ? 'checked' : ''} />
              <span>Limpeza rápida de arquivos temporários (Temp do Usuário, Windows e miniaturas)</span>
            </label>
            <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;">
              <input type="checkbox" id="chk-logon-dism" ${cfg.onLogon?.dismCheckHealth ? 'checked' : ''} />
              <span>Checar integridade rápida do sistema (<code>DISM /CheckHealth</code>)</span>
            </label>
            <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;">
              <input type="checkbox" id="chk-logon-scan" ${cfg.onLogon?.quickMalwareScan ? 'checked' : ''} />
              <span>Verificação rápida de arquivos maliciosos (Microsoft Defender Quick Scan)</span>
            </label>
          </div>

          <div style="display:flex;justify-content:flex-end;">
            <button type="button" class="btn btn-primary btn-sm" id="btn-run-logon-now">Executar Rotina Rápida Agora</button>
          </div>
        </div>

        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:10px;">
            <div>
              <div class="card-title" style="margin-bottom:4px;">2. Verificação Completa Periódica</div>
              <div class="stat-sub">Limpeza profunda, reparo de arquivos corrompidos e varredura completa.</div>
            </div>
            <span class="badge ${tasks.weekly?.registered ? 'badge-green' : 'badge-gray'}" style="white-space:nowrap;flex-shrink:0;" title="Status no Agendador de Tarefas do Windows">
              ${tasks.weekly?.registered ? 'Ativa no Windows' : 'Não agendada'}
            </span>
          </div>

          <label class="target-row" style="margin-bottom:10px;border-color:var(--border-light);">
            <input type="checkbox" id="chk-weekly-enabled" ${cfg.weekly?.enabled ? 'checked' : ''} />
            <div class="target-info">
              <div class="target-name">Ativar verificação completa periódica</div>
              <div class="target-desc">Última execução: ${escapeHtml(formatWhen(cfg.weekly?.lastRunAt))}</div>
            </div>
          </label>

          <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;font-size:12.5px;">
            <span>Frequência:</span>
            <select id="sel-weekly-days" style="padding:6px 10px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:12.5px;">
              <option value="3" ${Number(cfg.weekly?.intervalDays) === 3 ? 'selected' : ''}>A cada 3 dias</option>
              <option value="7" ${!cfg.weekly?.intervalDays || Number(cfg.weekly?.intervalDays) === 7 ? 'selected' : ''}>A cada 7 dias (Recomendado)</option>
              <option value="15" ${Number(cfg.weekly?.intervalDays) === 15 ? 'selected' : ''}>A cada 15 dias</option>
              <option value="30" ${Number(cfg.weekly?.intervalDays) === 30 ? 'selected' : ''}>A cada 30 dias</option>
            </select>
          </div>

          <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px;">
            <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;">
              <input type="checkbox" id="chk-weekly-clean" ${cfg.weekly?.deepClean ? 'checked' : ''} />
              <span>Limpeza completa segura (temporários, CrashDumps, miniaturas e Windows Update)</span>
            </label>
            <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;">
              <input type="checkbox" id="chk-weekly-sfc" ${cfg.weekly?.sfcAndDismScan ? 'checked' : ''} />
              <span>Verificação profunda de arquivos corrompidos (<code>DISM ScanHealth</code> + <code>sfc /scannow</code>)</span>
            </label>
            <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;">
              <input type="checkbox" id="chk-weekly-scan" ${cfg.weekly?.fullMalwareScan ? 'checked' : ''} />
              <span>Varredura completa contra ameaças (Microsoft Defender Full Scan)</span>
            </label>
            <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;">
              <input type="checkbox" id="chk-weekly-health" ${cfg.weekly?.healthSnapshot ? 'checked' : ''} />
              <span>Registrar snapshot automático no Histórico de Saúde</span>
            </label>
          </div>

          <div style="display:flex;justify-content:flex-end;">
            <button type="button" class="btn btn-primary btn-sm" id="btn-run-weekly-now">Executar Verificação Completa Agora</button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">Histórico de Manutenções Programadas <span class="badge badge-gray">${logs.length}</span></div>
        ${logs.length === 0
          ? `<div class="stat-sub">Nenhuma manutenção programada foi executada ainda.</div>`
          : `<div class="target-list">
              ${logs.slice(0, 15).map((l) => `
                <div class="target-row" style="cursor:default;">
                  <div class="target-info">
                    <div class="target-name">
                      ${l.routine === 'weekly' ? 'Verificação Completa Periódica' : 'Rotina Rápida (Ao Ligar)'}
                      <span class="badge badge-green">${escapeHtml(l.source || 'SafeHub')}</span>
                      ${l.freedBytes > 0 ? `<span class="badge badge-blue">${formatBytes(l.freedBytes)} liberados</span>` : ''}
                    </div>
                    <div class="target-desc">
                      ${escapeHtml(formatWhen(l.timestamp))}
                      ${Array.isArray(l.steps) && l.steps.length ? ` • ${escapeHtml(l.steps.join(', '))}` : ''}
                    </div>
                  </div>
                </div>
              `).join('')}
            </div>`
        }
      </div>
    `;

    document.getElementById('btn-run-logon-now')?.addEventListener('click', () => runRoutine('logon'));
    document.getElementById('btn-run-weekly-now')?.addEventListener('click', () => runRoutine('weekly'));
  }

  function readFormConfig() {
    return {
      runOnAppOpen: Boolean(document.getElementById('chk-sched-onopen')?.checked),
      onLogon: {
        ...(schedState?.config?.onLogon || {}),
        enabled: Boolean(document.getElementById('chk-logon-enabled')?.checked),
        cleanTemp: Boolean(document.getElementById('chk-logon-temp')?.checked),
        dismCheckHealth: Boolean(document.getElementById('chk-logon-dism')?.checked),
        quickMalwareScan: Boolean(document.getElementById('chk-logon-scan')?.checked),
      },
      weekly: {
        ...(schedState?.config?.weekly || {}),
        enabled: Boolean(document.getElementById('chk-weekly-enabled')?.checked),
        intervalDays: Number(document.getElementById('sel-weekly-days')?.value || 7),
        deepClean: Boolean(document.getElementById('chk-weekly-clean')?.checked),
        sfcAndDismScan: Boolean(document.getElementById('chk-weekly-sfc')?.checked),
        fullMalwareScan: Boolean(document.getElementById('chk-weekly-scan')?.checked),
        healthSnapshot: Boolean(document.getElementById('chk-weekly-health')?.checked),
      },
    };
  }

  async function saveCurrentConfig(silent = false) {
    const nextCfg = readFormConfig();
    btnSave.disabled = true;
    btnSave.textContent = 'Aplicando...';
    try {
      const res = await window.apexAPI.scheduler.saveConfig(nextCfg);
      schedState = {
        config: res.config,
        tasks: res.tasks,
        logs: res.logs,
      };
      draw();
      if (!silent) {
        if (res.warnings?.length) {
          showToast(`Configuração salva no app, mas o Windows pediu Administrador para o Agendador: ${res.warnings[0]}`, 'info');
        } else {
          showToast('Agendamento salvo e sincronizado com o Agendador de Tarefas do Windows!', 'success');
        }
      }
      return true;
    } catch (err) {
      showToast(`Erro ao salvar agendamento: ${err.message}`, 'error');
      return false;
    } finally {
      btnSave.disabled = false;
      btnSave.textContent = 'Salvar & Aplicar no Windows';
    }
  }

  async function runRoutine(routine) {
    if (hasActiveBackgroundTask()) {
      showToast('Já existe uma tarefa em andamento na barra superior.', 'info');
      return;
    }

    await saveCurrentConfig(true);

    const isWeekly = routine === 'weekly';
    const modal = openExecutionModal({
      title: isWeekly ? 'Executando Verificação Completa Programada' : 'Executando Rotina Rápida Programada',
      description: isWeekly
        ? 'Executando limpeza completa, verificação de arquivos do Windows e varredura Defender.'
        : 'Executando limpeza rápida de temporários, checagem DISM e verificação rápida Defender.',
      estimate: isWeekly ? '10–30 min' : '2–5 min',
      onCancel: () => window.apexAPI.scheduler.cancel(),
    });

    const unsub = window.apexAPI.scheduler.onLog((p) => modal.pushLine(p.line, p.type || 'stdout'));
    try {
      await window.apexAPI.scheduler.runNow(routine);
      modal.finish({ code: 0, cancelled: false });
      schedState = await window.apexAPI.scheduler.getState();
      draw();
    } catch (err) {
      modal.finish({ code: 1, error: err.message });
    } finally {
      unsub();
    }
  }

  btnSave.addEventListener('click', () => saveCurrentConfig(false));

  try {
    schedState = await window.apexAPI.scheduler.getState();
    draw();
  } catch (err) {
    bodyEl.innerHTML = `<div class="alert alert-warn">Erro ao carregar Manutenção Programada: ${escapeHtml(err.message)}</div>`;
  }
}
