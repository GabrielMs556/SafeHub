import { formatBytes, escapeHtml, showToast, adminBannerHtml } from '../utils.js';
import { openExecutionModal, hasActiveBackgroundTask } from './executionModal.js';

const WEEKDAY_OPTIONS = [
  { code: 'MON', label: 'Seg' },
  { code: 'TUE', label: 'Ter' },
  { code: 'WED', label: 'Qua' },
  { code: 'THU', label: 'Qui' },
  { code: 'FRI', label: 'Sex' },
  { code: 'SAT', label: 'Sáb' },
  { code: 'SUN', label: 'Dom' },
];

const WEEKDAY_LABEL_MAP = Object.fromEntries(WEEKDAY_OPTIONS.map((d) => [d.code, d.label]));

export async function renderScheduler(container, state) {
  let schedState = null;
  let editingCustomId = null;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Manutenção Programada</h2>
        <p>Configure rotinas automáticas ao ligar o PC, periódicas ou personalizadas nos dias que você escolher. As tarefas do Windows usam permissões padrão; reparos que exigem administrador devem ser executados pelo SafeHub elevado. Backups importados mantêm as rotinas desativadas até você ativá-las.</p>
      </div>
      <div class="header-actions">
        <button class="btn btn-primary" id="btn-sched-new-custom">+ Nova Rotina Personalizada</button>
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
  const btnNewCustom = document.getElementById('btn-sched-new-custom');

  function formatWhen(iso) {
    if (!iso) return 'Ainda não executada';
    try {
      return new Date(iso).toLocaleString('pt-BR');
    } catch {
      return iso;
    }
  }

  function statusBadgeHtml(enabled, taskStatus) {
    if (!enabled) {
      return `<span class="badge badge-gray" style="white-space:nowrap;flex-shrink:0;">Desativada</span>`;
    }
    if (taskStatus?.registered) {
      return `<span class="badge badge-green" style="white-space:nowrap;flex-shrink:0;" title="Registrada e ativa no Agendador de Tarefas do Windows">Ativa no Windows</span>`;
    }
    return `<span class="badge badge-amber" style="white-space:nowrap;flex-shrink:0;" title="Ativa no SafeHub. Clique em Salvar como Administrador para agendar em segundo plano no Windows">Ativa no App</span>`;
  }

  function describeTrigger(r) {
    if (r.triggerType === 'onlogon') return 'Ao ligar o Windows (Login)';
    const time = r.time || '12:00';
    if (r.triggerType === 'weekdays') {
      const labels = (r.weekdays || []).map((c) => WEEKDAY_LABEL_MAP[String(c).toUpperCase()] || c);
      return `${labels.length ? labels.join(', ') : 'Seg, Qua, Sex'} às ${time}`;
    }
    const days = Math.max(1, Number(r.intervalDays) || 4);
    return `A cada ${days} dia(s) às ${time}`;
  }

  function describeActions(actions = {}) {
    const list = [];
    if (actions.deepClean) list.push('Limpeza completa');
    else if (actions.cleanTemp) list.push('Limpeza rápida');
    if (actions.dismCheckHealth) list.push('DISM CheckHealth');
    if (actions.sfcAndDismScan) list.push('DISM + SFC');
    if (actions.fullMalwareScan) list.push('Defender Completo');
    else if (actions.quickMalwareScan) list.push('Defender Rápido');
    if (actions.healthSnapshot) list.push('Snapshot Saúde');
    return list;
  }

  function draw() {
    if (!schedState) return;
    const cfg = schedState.config;
    const tasks = schedState.tasks || {};
    const logs = schedState.logs || [];
    const customRoutines = Array.isArray(cfg.customRoutines) ? cfg.customRoutines : [];

    btnSave.disabled = false;

    bodyEl.innerHTML = `
      <div class="card" style="margin-bottom:16px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
          <div>
            <div style="font-weight:700;font-size:14.5px;">Como a Manutenção Programada funciona</div>
            <div class="stat-sub" style="margin-top:3px;">
              Ao marcar uma rotina, o SafeHub salva na hora e sincroniza com o <strong>Agendador de Tarefas do Windows</strong> para rodar em segundo plano, além de avisar ao abrir o app se alguma estiver pendente.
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
            ${statusBadgeHtml(cfg.onLogon?.enabled, tasks.logon)}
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
            ${statusBadgeHtml(cfg.weekly?.enabled, tasks.weekly)}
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

      <div class="card" style="margin-bottom:16px;">
        <div class="queue-toolbar" style="margin-bottom:12px;">
          <div>
            <div style="font-weight:700;font-size:15px;">3. Minhas Rotinas Personalizadas <span class="badge badge-gray">${customRoutines.length}</span></div>
            <div class="stat-sub">Monte rotinas com os dias exatos da semana (ex.: Seg, Qua, Sex), a cada X dias e as tarefas que você quiser.</div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-custom-inline-new">+ Criar Rotina</button>
        </div>

        ${customRoutines.length === 0
          ? `<div class="stat-sub">Nenhuma rotina personalizada criada ainda. Clique em <strong>+ Criar Rotina</strong> para montar a sua!</div>`
          : `<div class="target-list">
              ${customRoutines.map((r) => {
                const taskStat = tasks.custom?.[r.id];
                const actList = describeActions(r.actions);
                return `
                  <div class="target-row" style="align-items:center;">
                    <input type="checkbox" class="chk-custom-toggle" data-id="${escapeHtml(r.id)}" ${r.enabled ? 'checked' : ''} title="Ativar ou desativar esta rotina" />
                    <div class="target-info">
                      <div class="target-name">
                        ${escapeHtml(r.name)}
                        ${statusBadgeHtml(r.enabled, taskStat)}
                        <span class="badge badge-blue">${escapeHtml(describeTrigger(r))}</span>
                      </div>
                      <div class="target-desc">
                        ${actList.length ? escapeHtml(actList.join(' • ')) : 'Nenhuma ação selecionada'}
                        • Última execução: ${escapeHtml(formatWhen(r.lastRunAt))}
                      </div>
                    </div>
                    <div style="display:flex;gap:6px;flex-shrink:0;">
                      <button type="button" class="btn btn-primary btn-sm btn-run-custom" data-id="${escapeHtml(r.id)}">Executar</button>
                      <button type="button" class="btn btn-secondary btn-sm btn-edit-custom" data-id="${escapeHtml(r.id)}" title="Editar rotina">✎</button>
                      <button type="button" class="btn btn-ghost btn-sm btn-del-custom" data-id="${escapeHtml(r.id)}" title="Excluir rotina" style="color:var(--red);">×</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>`
        }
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
                      ${escapeHtml(l.routineName || (l.routine === 'weekly' ? 'Verificação Completa Periódica' : 'Rotina Rápida (Ao Ligar)'))}
                      <span class="badge ${l.status === 'ok' ? 'badge-green' : 'badge-amber'}">${escapeHtml(l.source || 'SafeHub')} — ${l.status === 'ok' ? 'Concluída' : 'Requer atenção'}</span>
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

    // Auto-salva e atualiza o status ao marcar/desmarcar caixas principais
    ['chk-sched-onopen', 'chk-logon-enabled', 'chk-weekly-enabled', 'sel-weekly-days'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', () => saveCurrentConfig(false));
    });

    document.getElementById('btn-run-logon-now')?.addEventListener('click', () => runRoutine('logon'));
    document.getElementById('btn-run-weekly-now')?.addEventListener('click', () => runRoutine('weekly'));
    document.getElementById('btn-custom-inline-new')?.addEventListener('click', () => openCustomModal(null));

    bodyEl.querySelectorAll('.chk-custom-toggle').forEach((chk) => {
      chk.addEventListener('change', async () => {
        const nextCfg = readFormConfig();
        const item = (nextCfg.customRoutines || []).find((r) => r.id === chk.dataset.id);
        if (item) item.enabled = chk.checked;
        await persistConfig(nextCfg, false);
      });
    });

    bodyEl.querySelectorAll('.btn-run-custom').forEach((btn) => {
      btn.addEventListener('click', () => runRoutine(`custom:${btn.dataset.id}`));
    });

    bodyEl.querySelectorAll('.btn-edit-custom').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = (schedState?.config?.customRoutines || []).find((r) => r.id === btn.dataset.id);
        if (item) openCustomModal(item);
      });
    });

    bodyEl.querySelectorAll('.btn-del-custom').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextCfg = readFormConfig();
        nextCfg.customRoutines = (nextCfg.customRoutines || []).filter((r) => r.id !== btn.dataset.id);
        await persistConfig(nextCfg, false, 'Rotina personalizada removida!');
      });
    });
  }

  function openCustomModal(routineToEdit = null) {
    document.getElementById('safehub-custom-routine-modal')?.remove();
    editingCustomId = routineToEdit ? routineToEdit.id : null;

    const r = routineToEdit || {
      name: '',
      enabled: true,
      triggerType: 'weekdays',
      weekdays: ['MON', 'WED', 'FRI'],
      intervalDays: 4,
      time: '12:00',
      actions: {
        cleanTemp: true,
        deepClean: false,
        dismCheckHealth: true,
        sfcAndDismScan: false,
        quickMalwareScan: true,
        fullMalwareScan: false,
        healthSnapshot: false,
      },
    };

    const selectedDays = new Set((r.weekdays || ['MON', 'WED', 'FRI']).map((d) => String(d).toUpperCase()));

    const backdrop = document.createElement('div');
    backdrop.id = 'safehub-custom-routine-modal';
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-window" style="max-width:600px;width:calc(100% - 32px);padding:22px;max-height:90vh;overflow-y:auto;">
        <div class="modal-header">
          <div>
            <h3>${routineToEdit ? 'Editar Rotina Personalizada' : 'Nova Rotina Personalizada'}</h3>
            <p class="stat-sub">Escolha quando executar e quais automações o SafeHub deve rodar.</p>
          </div>
          <button type="button" id="cr-close" class="btn btn-ghost btn-sm">✕</button>
        </div>

        <form id="cr-form" style="display:flex;flex-direction:column;gap:14px;">
          <div>
            <label style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:4px;">Nome da Rotina</label>
            <input id="cr-name" type="text" value="${escapeHtml(r.name)}" placeholder="Ex.: Limpeza Seg/Qua/Sex ou Revisão a cada 4 dias" style="width:100%;padding:8px 11px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:13px;" required />
          </div>

          <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end;">
            <div style="flex:1;min-width:210px;">
              <label style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:4px;">Frequência</label>
              <select id="cr-trigger" style="width:100%;padding:8px 11px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:13px;">
                <option value="weekdays" ${r.triggerType === 'weekdays' ? 'selected' : ''}>Dias da semana específicos (ex.: Seg, Qua, Sex)</option>
                <option value="interval" ${r.triggerType === 'interval' ? 'selected' : ''}>A cada X dias (ex.: a cada 4 dias)</option>
                <option value="onlogon" ${r.triggerType === 'onlogon' ? 'selected' : ''}>Ao ligar / entrar no Windows</option>
              </select>
            </div>
            <div id="cr-time-wrap" style="width:120px;${r.triggerType === 'onlogon' ? 'display:none;' : ''}">
              <label style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:4px;">Horário</label>
              <input id="cr-time" type="time" value="${escapeHtml(r.time || '12:00')}" style="width:100%;padding:7px 10px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:13px;" />
            </div>
          </div>

          <div id="cr-weekdays-wrap" style="${r.triggerType === 'weekdays' ? '' : 'display:none;'}">
            <label style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:6px;">Selecione os dias da semana</label>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${WEEKDAY_OPTIONS.map((d) => {
                const active = selectedDays.has(d.code);
                return `<button type="button" class="btn btn-sm cr-day-btn ${active ? 'btn-primary' : 'btn-secondary'}" data-day="${d.code}">${d.label}</button>`;
              }).join('')}
            </div>
          </div>

          <div id="cr-interval-wrap" style="${r.triggerType === 'interval' ? '' : 'display:none;'}">
            <label style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:4px;">Repetir a cada quantos dias?</label>
            <input id="cr-interval-days" type="number" min="1" max="90" value="${Number(r.intervalDays) || 4}" style="width:140px;padding:8px 11px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:13px;" />
          </div>

          <div>
            <label style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:6px;">Automações incluídas nesta rotina</label>
            <div style="display:flex;flex-direction:column;gap:7px;padding:10px 12px;border-radius:10px;background:var(--bg-input);border:1px solid var(--border-light);">
              <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;">
                <input type="checkbox" id="cr-act-clean" ${r.actions?.cleanTemp ? 'checked' : ''} />
                <span>Limpeza rápida de arquivos temporários (Temp + miniaturas)</span>
              </label>
              <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;">
                <input type="checkbox" id="cr-act-deep" ${r.actions?.deepClean ? 'checked' : ''} />
                <span>Limpeza completa segura (Temporários + CrashDumps + Windows Update)</span>
              </label>
              <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;">
                <input type="checkbox" id="cr-act-dism" ${r.actions?.dismCheckHealth ? 'checked' : ''} />
                <span>Checagem rápida do Windows (<code>DISM /CheckHealth</code>)</span>
              </label>
              <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;">
                <input type="checkbox" id="cr-act-sfc" ${r.actions?.sfcAndDismScan ? 'checked' : ''} />
                <span>Verificação profunda de corrupção (<code>DISM ScanHealth + sfc /scannow</code>)</span>
              </label>
              <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;">
                <input type="checkbox" id="cr-act-qscan" ${r.actions?.quickMalwareScan ? 'checked' : ''} />
                <span>Verificação rápida de vírus (Microsoft Defender Quick Scan)</span>
              </label>
              <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;">
                <input type="checkbox" id="cr-act-fscan" ${r.actions?.fullMalwareScan ? 'checked' : ''} />
                <span>Verificação completa de vírus (Microsoft Defender Full Scan)</span>
              </label>
              <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;">
                <input type="checkbox" id="cr-act-health" ${r.actions?.healthSnapshot ? 'checked' : ''} />
                <span>Registrar snapshot no Histórico de Saúde</span>
              </label>
            </div>
          </div>

          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" id="cr-cancel" class="btn btn-ghost btn-sm">Cancelar</button>
            <button type="submit" class="btn btn-success btn-sm">${routineToEdit ? 'Salvar Alterações' : 'Criar e Ativar Rotina'}</button>
          </div>
        </form>
      </div>
    `;

    document.body.appendChild(backdrop);

    const close = () => {
      editingCustomId = null;
      backdrop.remove();
    };
    backdrop.querySelector('#cr-close')?.addEventListener('click', close);
    backdrop.querySelector('#cr-cancel')?.addEventListener('click', close);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });

    const trigSel = backdrop.querySelector('#cr-trigger');
    const wkWrap = backdrop.querySelector('#cr-weekdays-wrap');
    const intWrap = backdrop.querySelector('#cr-interval-wrap');
    const timeWrap = backdrop.querySelector('#cr-time-wrap');

    trigSel?.addEventListener('change', () => {
      const v = trigSel.value;
      wkWrap.style.display = v === 'weekdays' ? '' : 'none';
      intWrap.style.display = v === 'interval' ? '' : 'none';
      timeWrap.style.display = v === 'onlogon' ? 'none' : '';
    });

    backdrop.querySelectorAll('.cr-day-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const code = btn.dataset.day;
        if (selectedDays.has(code)) selectedDays.delete(code);
        else selectedDays.add(code);
        btn.classList.toggle('btn-primary', selectedDays.has(code));
        btn.classList.toggle('btn-secondary', !selectedDays.has(code));
      });
    });

    backdrop.querySelector('#cr-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = backdrop.querySelector('#cr-name').value.trim();
      const triggerType = trigSel.value;
      if (!name) {
        showToast('Dê um nome para a rotina.', 'info');
        return;
      }
      if (triggerType === 'weekdays' && selectedDays.size === 0) {
        showToast('Selecione pelo menos 1 dia da semana.', 'info');
        return;
      }

      const actions = {
        cleanTemp: Boolean(backdrop.querySelector('#cr-act-clean').checked),
        deepClean: Boolean(backdrop.querySelector('#cr-act-deep').checked),
        dismCheckHealth: Boolean(backdrop.querySelector('#cr-act-dism').checked),
        sfcAndDismScan: Boolean(backdrop.querySelector('#cr-act-sfc').checked),
        quickMalwareScan: Boolean(backdrop.querySelector('#cr-act-qscan').checked),
        fullMalwareScan: Boolean(backdrop.querySelector('#cr-act-fscan').checked),
        healthSnapshot: Boolean(backdrop.querySelector('#cr-act-health').checked),
      };

      if (!Object.values(actions).some(Boolean)) {
        showToast('Marque pelo menos 1 automação para a rotina executar.', 'info');
        return;
      }

      const nextCfg = readFormConfig();
      const list = [...(nextCfg.customRoutines || [])];
      const entry = {
        id: editingCustomId || `r_${Date.now().toString(36)}`,
        name,
        enabled: true,
        triggerType,
        weekdays: Array.from(selectedDays),
        intervalDays: Math.max(1, Math.min(90, Number(backdrop.querySelector('#cr-interval-days').value) || 4)),
        time: backdrop.querySelector('#cr-time').value || '12:00',
        actions,
        lastRunAt: routineToEdit?.lastRunAt || null,
      };

      const idx = list.findIndex((x) => x.id === entry.id);
      if (idx >= 0) list[idx] = entry;
      else list.push(entry);
      nextCfg.customRoutines = list;

      close();
      await persistConfig(nextCfg, false, routineToEdit ? 'Rotina personalizada atualizada!' : 'Rotina personalizada criada e salva!');
    });

    backdrop.querySelector('#cr-name')?.focus();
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
      customRoutines: [...(schedState?.config?.customRoutines || [])],
    };
  }

  async function persistConfig(nextCfg, silent = false, customMsg = null) {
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
          showToast(`Salvo no app! Para registrar no Agendador do Windows, eleve como Administrador.`, 'info');
        } else {
          showToast(customMsg || 'Agendamento salvo e sincronizado com o Windows!', 'success');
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

  async function saveCurrentConfig(silent = false) {
    return persistConfig(readFormConfig(), silent);
  }

  async function runRoutine(routineKey) {
    if (hasActiveBackgroundTask()) {
      showToast('Já existe uma tarefa em andamento na barra superior.', 'info');
      return;
    }

    await saveCurrentConfig(true);

    const isWeekly = routineKey === 'weekly';
    const customMatch = String(routineKey).startsWith('custom:')
      ? (schedState?.config?.customRoutines || []).find((r) => `custom:${r.id}` === routineKey)
      : null;

    const modal = openExecutionModal({
      title: customMatch
        ? `Executando: ${customMatch.name}`
        : isWeekly
          ? 'Executando Verificação Completa Programada'
          : 'Executando Rotina Rápida Programada',
      description: 'Executando todas as tarefas configuradas nesta rotina.',
      estimate: isWeekly ? '10–30 min' : '2–10 min',
      onCancel: () => window.apexAPI.scheduler.cancel(),
    });

    const unsub = window.apexAPI.scheduler.onLog((p) => modal.pushLine(p.line, p.type || 'stdout'));
    try {
      await window.apexAPI.scheduler.runNow(routineKey);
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
  btnNewCustom.addEventListener('click', () => openCustomModal(null));

  try {
    schedState = await window.apexAPI.scheduler.getState();
    draw();
  } catch (err) {
    bodyEl.innerHTML = `<div class="alert alert-warn">Erro ao carregar Manutenção Programada: ${escapeHtml(err.message)}</div>`;
  }
}
