import { escapeHtml, showToast } from '../utils.js';
import { openExecutionModal, hasActiveBackgroundTask } from './executionModal.js';
import { renderIndependentScanner } from './independentScanner.js';
const list = value => Array.isArray(value) ? value : value ? [value] : [];
const dateLabel = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('pt-BR') : 'Não informado';
const boolLabel = value => value === true ? 'Ativa' : value === false ? 'Inativa' : 'Não identificado';
const providerStateLabel = { on: 'Proteção ativa', off: 'Proteção desativada', snoozed: 'Proteção em pausa', expired: 'Proteção expirada', unknown: 'Atividade não confirmada' };

export async function renderSecurity(body, state) {
  body.innerHTML = `
    <div data-independent-scanner></div>
    <div class="alert alert-info">A proteção é realizada pelo antivírus instalado no computador. O SafeHub identifica os provedores que o Windows informa e mostra as ferramentas compatíveis. Limpeza de cache e SFC/DISM não substituem um antivírus.</div>
    <div class="card" style="margin-bottom:16px;">
      <div class="card-title">Estado da proteção <button type="button" class="btn btn-secondary btn-sm" data-refresh-security>Atualizar estado</button></div>
      <div data-provider-overview role="status" aria-live="polite">Identificando o antivírus instalado...</div>
      <details class="security-details" data-defender-details open><summary>Detalhes específicos do Microsoft Defender e firewall</summary><div data-security-status role="status" aria-live="polite">Consultando Microsoft Defender...</div></details>
      <button type="button" class="btn btn-ghost btn-sm" data-open-security style="margin-top:12px;">Abrir Segurança do Windows / Histórico de Proteção</button>
    </div>
    <div class="grid-2" style="margin-bottom:16px;">
      <div class="card">
        <div class="card-title">Varreduras pelo Microsoft Defender</div>
        <div data-provider-advice></div>
        <p class="stat-sub">Rápida: áreas comuns de infecção. Completa: todos os locais abrangidos pelo Defender; pode levar horas. Arquivo/pasta: analisa o item escolhido sem executá-lo. As exclusões e políticas do antivírus continuam valendo.</p>
        <div class="security-actions">
          <button type="button" class="btn btn-primary btn-sm" data-security-scan="quick" disabled>Varredura rápida</button>
          <button type="button" class="btn btn-secondary btn-sm" data-security-scan="full" disabled>Varredura completa</button>
          <button type="button" class="btn btn-secondary btn-sm" data-security-pick="file" disabled>Verificar arquivo...</button>
          <button type="button" class="btn btn-secondary btn-sm" data-security-pick="folder" disabled>Verificar pasta...</button>
        </div>
        <label class="security-check"><input type="checkbox" data-update-signatures ${state.isOnline ? 'checked' : 'disabled'} /> Atualizar definições do Defender antes de verificar ${state.isOnline ? '' : '(indisponível no modo offline)'}</label>
        <p class="stat-sub" style="margin-top:10px;">Ao iniciar, você permite que o Defender aplique as ações configuradas, incluindo quarentena. Revise os detalhes no Histórico de Proteção. Nunca abra um arquivo suspeito para testá-lo.</p>
        <div data-scan-result role="status" aria-live="polite" style="margin-top:12px;"></div>
      </div>
      <div class="card">
        <div class="card-title">Verificação offline do Defender</div>
        <p class="stat-sub">Para suspeitas persistentes, a verificação offline é iniciada pela Segurança do Windows e pode reiniciar o computador. Salve o trabalho e confira as instruções do Windows antes de confirmar.</p>
        <button type="button" class="btn btn-secondary btn-sm" data-open-security style="margin-top:12px;">Abrir opções de verificação do Windows</button>
        <p class="stat-sub" style="margin-top:10px;">Este botão apenas abre o Windows; não inicia uma reinicialização.</p>
      </div>
    </div>
    <div class="card" style="margin-bottom:16px;"><div class="card-title">Ameaças e histórico do Microsoft Defender</div><div data-threat-results>Consultando detecções...</div></div>
    <div class="card"><div class="card-title">Revisão de inicialização, tarefas e HOSTS <button type="button" class="btn btn-secondary btn-sm" data-audit-security>Analisar indícios</button></div>
      <p class="stat-sub">Scripts e entradas no HOSTS podem ser legítimos. Esta análise é somente leitura: indícios não são confirmação de vírus e nenhum item será excluído ou desativado automaticamente.</p>
      <div data-audit-results style="margin-top:12px;">Clique em Analisar indícios para consultar.</div>
    </div>`;
  const statusEl = body.querySelector('[data-security-status]');
  const threatsEl = body.querySelector('[data-threat-results]');
  const resultEl = body.querySelector('[data-scan-result]');
  const refreshButton = body.querySelector('[data-refresh-security]');
  const scanButtons = [...body.querySelectorAll('[data-security-scan], [data-security-pick]')];
  let report = null, busy = false, refreshing = false;

  function syncButtons() {
    scanButtons.forEach(button => { button.disabled = busy || refreshing || !state.isAdmin || !report?.canScan; });
    refreshButton.disabled = refreshing || busy;
  }
  function renderReport(value) {
    report = value;
    const s = value.status;
    const providers = value.providerContext || { providers: [], external: [], mode: 'unknown', health: 'unknown', productsRead: false };
    const healthLabels = { good: 'Proteção antivírus adequada segundo o Windows', unmonitored: 'O Windows não está monitorando esta proteção', attention: 'O Windows informa que a proteção precisa de atenção', snoozed: 'O Windows informa proteção em pausa', unknown: 'Estado geral da proteção não identificado' };
    body.querySelector('[data-provider-overview]').innerHTML = `
      <div class="alert ${['attention', 'snoozed'].includes(providers.health) ? 'alert-warn' : 'alert-info'}"><strong>${escapeHtml(healthLabels[providers.health] || healthLabels.unknown)}</strong><p>Esse é o estado informado pela Central de Segurança; não é um resultado de varredura nem uma garantia de ausência de vírus.</p></div>
      ${providers.providers.length ? providers.providers.map(provider => `<div class="target-row"><div class="target-info"><div class="target-name">${escapeHtml(provider.name)} <span class="badge badge-${provider.protectionState === 'on' ? 'green' : provider.protectionState === 'unknown' ? 'gray' : 'amber'}">${escapeHtml(providerStateLabel[provider.protectionState] || providerStateLabel.unknown)}</span></div><div class="target-desc">${provider.registered ? 'Registrado na Central de Segurança' : 'Identificado no computador'} · ${provider.stateSource === 'defender-status' ? 'Estado consultado diretamente no Defender' : provider.stateSource ? 'Estado individual informado pelo Windows' : 'Não foi possível confirmar se está protegendo agora'}${provider.version ? ` · Versão: ${escapeHtml(provider.version)}` : ''}. ${provider.vendor === 'defender' ? 'Varreduras pelo SafeHub disponíveis somente quando o mecanismo do Defender permitir.' : 'Consulte varreduras e histórico no aplicativo deste fabricante.'}</div></div></div>`).join('') : '<p class="stat-sub">Não foi possível identificar um produto. Isso não comprova ausência de proteção.</p>'}
      ${!providers.productsRead ? '<p class="stat-sub">A lista de provedores registrados não pôde ser confirmada. Instalações encontradas são apenas uma indicação.</p>' : ''}
      ${providers.external.length ? '<div class="alert alert-info">Um antivírus pode continuar registrado mesmo estando desativado. A etiqueta de cada produto indica seu estado nesta consulta; registro ou instalação, sozinhos, não comprovam proteção ativa.</div>' : ''}`;
    body.querySelector('[data-defender-details]').open = providers.mode !== 'third-party';
    body.querySelector('[data-provider-advice]').innerHTML = providers.external.length
      ? `<div class="alert alert-info">Antivírus identificado: ${escapeHtml(providers.external.map(provider => provider.name).join(', '))}. Os botões abaixo usam apenas o Defender; não iniciam verificação no antivírus de terceiros. Use o botão de Segurança do Windows acima para gerenciar o seu antivírus.</div>` : '';
    statusEl.innerHTML = `${!state.isAdmin && value.canScan ? '<div class="alert alert-warn">Abra o SafeHub como administrador pelo botão de elevação na barra superior para iniciar uma varredura pelo Defender.</div>' : ''}
      ${!value.canScan ? `<div class="alert alert-warn">${escapeHtml(value.scanUnavailableReason)}</div>` : ''}
      <div class="kv-list">
        <div class="kv-item"><span>Antivírus do Defender</span><span>${boolLabel(s?.antivirusEnabled)}</span></div>
        <div class="kv-item"><span>Proteção em tempo real</span><span>${boolLabel(s?.realtimeEnabled)}</span></div>
        <div class="kv-item"><span>Monitoramento de comportamento</span><span>${boolLabel(s?.behaviorEnabled)}</span></div>
        <div class="kv-item"><span>Proteção contra adulteração</span><span>${boolLabel(s?.tamperProtected)}</span></div>
        <div class="kv-item"><span>Definições de ameaças</span><span>${escapeHtml(s?.signatureVersion || 'Não identificado')}</span></div>
        <div class="kv-item"><span>Última atualização das definições</span><span>${escapeHtml(dateLabel(s?.signatureUpdated))}</span></div>
        <div class="kv-item"><span>Última verificação rápida / completa</span><span>${escapeHtml(dateLabel(s?.quickScanEnd))} / ${escapeHtml(dateLabel(s?.fullScanEnd))}</span></div>
        ${value.firewall.map(profile => `<div class="kv-item"><span>Firewall: ${escapeHtml(profile.Name)}</span><span>${boolLabel(profile.Enabled)}</span></div>`).join('')}
      </div>
      ${s?.signaturesOutdated === true ? '<div class="alert alert-warn">O Defender informou que as definições estão desatualizadas.</div>' : ''}
      ${s?.rebootRequired === true ? '<div class="alert alert-warn">O Defender informou que há reinicialização pendente.</div>' : ''}
      ${value.products.length ? `<p class="stat-sub">Antivírus registrados no Windows: ${escapeHtml(value.products.map(item => typeof item === 'string' ? item : item.name).join(', '))}. O registro não confirma que todos estejam ativos.</p>` : ''}
      ${value.errors.length ? `<details class="security-details"><summary>Consultas incompletas (${value.errors.length})</summary>${value.errors.map(error => `<p>${escapeHtml(error)}</p>`).join('')}</details>` : ''}`;
    threatsEl.innerHTML = `
      <div class="alert ${value.activeThreats.length ? 'alert-warn' : 'alert-info'}">${!value.threatsRead ? 'Consulta de ameaças indisponível; não é possível confirmar o estado.' : value.activeThreats.length ? `${value.activeThreats.length} ameaça(s) ativa(s) reportada(s). Revise as ações na Segurança do Windows.` : 'Nenhuma ameaça ativa reportada na consulta. Isso não equivale a uma varredura nem comprova ausência de malware.'}</div>
      ${value.activeThreats.map(threat => `<div class="target-row"><div class="target-info"><strong>${escapeHtml(threat.name)}</strong><div class="target-desc">${list(threat.resources).map(escapeHtml).join('<br>')}</div></div><span class="badge badge-red">Ativa</span></div>`).join('')}
      <p class="stat-sub">Histórico: detecções antigas podem já ter sido tratadas. A lista não deve ser interpretada como infecção atual.</p>
      ${!value.historyRead ? '<p class="alert alert-warn">Histórico indisponível nesta sessão.</p>' : value.detections.length ? value.detections.slice(0, 30).map(detection => `<details class="security-details"><summary>${escapeHtml(detection.name)} · ${escapeHtml(dateLabel(detection.detectedAt))}</summary>
        <p>${detection.actionSuccess === true ? 'Ação reportada como concluída nesta detecção.' : 'Ação não confirmada como concluída; confira o Histórico de Proteção.'}</p>
        <p>${list(detection.resources).map(escapeHtml).join('<br>') || 'Caminho não informado.'}</p>
        ${detection.process ? `<p>Processo: ${escapeHtml(detection.process)}</p>` : ''}</details>`).join('') : '<p class="stat-sub">Sem registros no histórico consultado.</p>'}
      ${value.detections.length > 30 ? '<p class="stat-sub">Mostrando 30 registros. Consulte o histórico completo no Windows.</p>' : ''}`;
    syncButtons();
  }
  async function refresh() {
    if (refreshing) return;
    refreshing = true; syncButtons();
    statusEl.innerHTML = '<div class="security-check"><span class="spinner-sm"></span> Consultando proteção e histórico...</div>';
    try { renderReport(await window.apexAPI.security.status()); }
    catch (error) {
      report = null;
      body.querySelector('[data-provider-overview]').textContent = 'Não foi possível confirmar o provedor de antivírus nesta consulta. Confira na Segurança do Windows.';
      statusEl.innerHTML = `<div class="alert alert-warn">Não foi possível consultar a proteção: ${escapeHtml(error.message)}</div>`;
      threatsEl.textContent = 'Não foi possível consultar as detecções. Abra a Segurança do Windows.';
    } finally { refreshing = false; syncButtons(); }
  }
  async function runScan(scanType, customPath = '') {
    if (!body.contains(statusEl)) return;
    if (busy || hasActiveBackgroundTask()) { showToast('Já existe uma tarefa em andamento.', 'info'); return; }
    if (!state.isAdmin || !report?.canScan) return;
    busy = true; syncButtons();
    const modal = openExecutionModal({
      title: scanType === 'full' ? 'Verificação completa do Microsoft Defender' : scanType === 'custom' ? 'Verificação de arquivo/pasta' : 'Verificação rápida do Microsoft Defender',
      description: 'O Defender verifica ameaças e pode aplicar ações de proteção, incluindo quarentena. O tempo varia conforme o computador e o escopo.',
      estimate: scanType === 'full' ? 'Pode levar horas' : 'Tempo variável', onCancel: () => window.apexAPI.security.cancel(),
    });
    const unsubscribe = window.apexAPI.security.onLog(event => modal.pushLine(event.line, event.type || 'stdout'));
    try {
      const result = await window.apexAPI.security.scan({ scanType, customPath, updateFirst: state.isOnline && body.querySelector('[data-update-signatures]').checked });
      modal.finish({ code: result.code, cancelled: result.cancelled, resultSummary: result.summary });
      resultEl.innerHTML = `<div class="alert ${result.summary.tone === 'green' ? 'alert-info' : 'alert-warn'}"><strong>${escapeHtml(result.summary.title)}</strong><p>${escapeHtml(result.summary.detail)}</p></div>`;
      if (result.report) renderReport(result.report);
    } catch (error) {
      modal.finish({ code: 1, error: error.message });
      resultEl.innerHTML = `<div class="alert alert-warn">${escapeHtml(error.message)}</div>`;
    } finally { unsubscribe(); busy = false; syncButtons(); }
  }
  body.querySelectorAll('[data-security-scan]').forEach(button => button.addEventListener('click', () => runScan(button.dataset.securityScan)));
  body.querySelectorAll('[data-security-pick]').forEach(button => button.addEventListener('click', async () => {
    const file = button.dataset.securityPick === 'file' ? await window.apexAPI.security.pickFile() : await window.apexAPI.security.pickFolder();
    if (file) runScan('custom', file);
  }));
  body.querySelectorAll('[data-open-security]').forEach(button => button.addEventListener('click', async () => {
    try { await window.apexAPI.security.openWindowsSecurity(); } catch (error) { showToast(error.message, 'error'); }
  }));
  refreshButton.addEventListener('click', refresh);
  body.querySelector('[data-audit-security]').addEventListener('click', async event => {
    const button = event.currentTarget, output = body.querySelector('[data-audit-results]');
    button.disabled = true;
    output.textContent = 'Consultando inicialização, tarefas agendadas e HOSTS...';
    try {
      const audit = await window.apexAPI.security.audit();
      const startup = list(audit?.suspiciousStartup), tasks = list(audit?.reviewTasks), hosts = list(audit?.hostsCustomEntries);
      output.innerHTML = `<p>${startup.length} entrada(s) de inicialização e ${tasks.length} tarefa(s) para revisão; ${hosts.length} linha(s) personalizada(s) no HOSTS. São indícios de configuração, não diagnósticos de vírus.</p>
        ${[...startup, ...tasks].map(item => `<details class="security-details"><summary>${escapeHtml(item.name)}</summary><p>${escapeHtml(item.reason)}</p><p>${escapeHtml(item.location)}</p><code>${escapeHtml(item.command)}</code></details>`).join('')}
        ${hosts.length ? `<details class="security-details"><summary>Linhas personalizadas no HOSTS</summary><pre class="terminal-log">${escapeHtml(hosts.join('\n'))}</pre></details>` : ''}
        ${list(audit?.errors).map(error => `<p class="alert alert-warn">${escapeHtml(error)}</p>`).join('')}`;
    } catch (error) { output.textContent = `Auditoria não concluída: ${error.message}`; }
    finally { button.disabled = false; }
  });
  await Promise.all([refresh(), renderIndependentScanner(body.querySelector('[data-independent-scanner]'), state)]);
}
