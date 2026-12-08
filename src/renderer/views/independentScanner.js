import { escapeHtml, showToast } from '../utils.js';
import { openExecutionModal, hasActiveBackgroundTask } from './executionModal.js';
import { mountNativeDropArea } from './nativeDropArea.js';
import { openScanResults, readableScanLine } from './scanResults.js';

export async function renderIndependentScanner(container, state) {
  container.innerHTML = `
    <details class="card clamav-panel" data-clamav-panel style="margin-bottom:16px;">
      <summary class="card-title">Verificador independente de arquivos — ClamAV <span class="badge badge-gray" data-clamav-availability>Consultando disponibilidade...</span></summary>
      <div class="clamav-panel-content">
      <p class="stat-sub">Analisa arquivos e pastas sob demanda, mesmo quando você usa Kaspersky ou outro antivírus. Não depende do Defender. O SafeHub não abre os arquivos, não apaga, não move e não coloca as detecções em quarentena automaticamente.</p>
      <div class="alert alert-info">O SafeHub pode ser instalado sem internet e já inclui o mecanismo ClamAV. Para analisar, ele também precisa das bases de detecção: baixe pela internet ou importe de uma cópia do ClamAV no PC ou pendrive. Sem bases, você pode usar a seção Windows Defender abaixo, se o mecanismo estiver disponível e habilitado no Windows.</div>
      <div data-independent-state role="status" aria-live="polite">Consultando o componente...</div>
      <div class="security-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-independent-prepare>Preparar verificador</button>
        <button type="button" class="btn btn-secondary btn-sm" data-independent-update disabled>Atualizar definições</button>
        <button type="button" class="btn btn-secondary btn-sm" data-independent-import>Importar bases do PC / pendrive...</button>
        <button type="button" class="btn btn-primary btn-sm" data-independent-file disabled>Verificar arquivo...</button>
        <button type="button" class="btn btn-primary btn-sm" data-independent-folder disabled>Verificar pasta ou unidade...</button>
        <button type="button" class="btn btn-primary btn-sm" data-independent-full disabled>Varredura da unidade do Windows</button>
      </div>
      <label class="security-check"><input type="checkbox" data-independent-update-first ${state.isOnline ? 'checked' : 'disabled'} /> Conferir atualizações quando a última consulta tiver mais de 1 hora ${state.isOnline ? '' : '(offline: usa as bases locais, sem baixar)'}</label>
      <p class="stat-sub">Arquivos de 1 GB podem ser analisados sem configuração. Para conteúdos maiores ou demorados, o SafeHub amplia a análise automaticamente. O ClamAV tem um limite de aproximadamente 2 GB por arquivo; se não conseguir analisar todo o conteúdo, o resultado mostrará o motivo. Arquivos compactados podem exigir mais tempo e memória.</p>
      <p class="stat-sub" style="margin-top:10px;">É uma segunda verificação sob demanda, não proteção em tempo real. Arquivos criptografados, bloqueados, grandes ou acima dos limites podem não ser totalmente analisados; links de arquivos/pastas não são seguidos e a própria pasta de definições do SafeHub é excluída. Um resultado negativo não garante ausência de malware. O antivírus instalado continua responsável pela proteção residente e pode agir independentemente. O mecanismo incluído é atualizado junto com o SafeHub; as definições são atualizadas pelo botão acima. Licenças e código-fonte do ClamAV acompanham o componente na pasta resources/clamav.</p>
      <div data-independent-result role="status" aria-live="polite" style="margin-top:12px;"></div>
      <div class="clamav-drop-zone" data-clamav-drop aria-disabled="true" role="region" aria-label="Soltar arquivos para analisar com ClamAV">Arraste e solte um ou mais arquivos neste painel para analisar um por um (até 100 por fila).</div>
      <p class="stat-sub" data-clamav-drop-help></p>
      <button type="button" class="btn btn-primary btn-sm" data-clamav-select-files disabled>Selecionar arquivo(s) para verificar...</button>
      <details class="security-details"><summary>Exceções aprovadas por você</summary><p>Valem somente para o mesmo caminho e SHA-256. O arquivo continua sendo analisado; sua aprovação não comprova segurança e não altera outros antivírus.</p><div data-trusted-files></div></details>
      </div>
    </details>`;
  const statusEl = container.querySelector('[data-independent-state]');
  const resultEl = container.querySelector('[data-independent-result]');
  const prepare = container.querySelector('[data-independent-prepare]');
  const update = container.querySelector('[data-independent-update]');
  const file = container.querySelector('[data-independent-file]');
  const folder = container.querySelector('[data-independent-folder]');
  const full = container.querySelector('[data-independent-full]');
  const importButton = container.querySelector('[data-independent-import]');
  const panel = container.querySelector('[data-clamav-panel]');
  const availability = container.querySelector('[data-clamav-availability]');
  const dropZone = container.querySelector('[data-clamav-drop]');
  const dropHelp = container.querySelector('[data-clamav-drop-help]');
  const selectFiles = container.querySelector('[data-clamav-select-files]');
  dropHelp.textContent = 'Solte os arquivos no campo tracejado para analisar um por um. Nenhum arquivo será aberto ou executado.';
  let nativeArea = null;
  let engine = null, busy = false;
  let previousReady = null;
  async function refreshTrust() {
    const box = container.querySelector('[data-trusted-files]');
    try {
      const entries = await window.apexAPI.security.trustedFiles();
      box.innerHTML = entries.length ? entries.map((item, index) => `<div class="card"><code>${escapeHtml(item.file)}</code><p class="stat-sub">SHA-256: ${escapeHtml(item.sha256)}</p><button class="btn btn-secondary btn-sm" data-revoke="${index}">Remover exceção</button></div>`).join('') : '<p>Nenhuma exceção cadastrada.</p>';
      box.querySelectorAll('[data-revoke]').forEach(button => button.addEventListener('click', async () => {
        try { await window.apexAPI.security.revokeTrust(entries[Number(button.dataset.revoke)].sha256); await refreshTrust(); }
        catch (error) { showToast(error.message, 'error'); }
      }));
    } catch (error) { box.textContent = error.message; }
  }
  function sync() {
    prepare.disabled = busy || !state.isOnline;
    update.disabled = busy || !state.isOnline || !engine?.engineInstalled;
    importButton.disabled = busy;
    full.disabled = file.disabled = folder.disabled = busy || !engine?.engineInstalled || !engine?.databaseReady;
    selectFiles.disabled = full.disabled;
    dropZone.setAttribute('aria-disabled', String(full.disabled));
    dropZone.textContent = busy ? 'Análise em andamento. Aguarde a fila terminar antes de soltar outros arquivos.' : full.disabled ? 'Arrastar arquivos ficará disponível depois que o mecanismo e as bases estiverem prontos.' : 'Arraste e solte um ou mais arquivos neste painel para analisar um por um (até 100 por fila).';
    nativeArea?.refresh();
  }
  async function refresh() {
    try {
      engine = await window.apexAPI.security.independentState();
      const ready = engine.engineInstalled && engine.databaseReady;
      availability.textContent = ready ? 'Disponível' : 'Indisponível — precisa de internet para preparar ou importar bases locais';
      availability.className = `badge badge-${ready ? 'green' : 'amber'}`;
      if (previousReady === null || ready !== previousReady) panel.open = Boolean(ready);
      previousReady = ready;
      prepare.textContent = engine.engineInstalled ? 'Baixar / preparar definições' : 'Preparar verificador';
      statusEl.innerHTML = `<div class="kv-list">
        <div class="kv-item"><span>Componente ClamAV</span><span>${engine.bundled ? 'Incluído no SafeHub' : engine.engineInstalled ? 'Localizado' : 'Precisa ser preparado'}</span></div>
        <div class="kv-item"><span>Base de detecção</span><span>${engine.databaseReady ? 'Arquivos disponíveis' : 'Precisa ser baixada'}</span></div>
        <div class="kv-item"><span>Última atualização confirmada pelo SafeHub</span><span>${engine.updatedAt ? escapeHtml(new Date(engine.updatedAt).toLocaleString('pt-BR')) : 'Não confirmada'}</span></div>
      </div>${!engine.databaseReady ? '<p class="alert alert-warn">Sem bases de detecção. Conecte-se para baixar ou importe as bases de um PC / pendrive. Ter somente o executável do ClamAV não basta.</p>' : !engine.definitionsRecent ? '<p class="alert alert-warn">Bases locais disponíveis; atualização antiga ou não confirmada. É possível verificar offline, com cobertura limitada para ameaças recentes.</p>' : ''}`;
    } catch (error) { statusEl.textContent = error.message; }
    sync();
  }
  async function run(kind, target = '') {
    if (busy || hasActiveBackgroundTask()) { showToast('Aguarde a tarefa em andamento.', 'info'); return; }
    if (!container.contains(statusEl)) return;
    const isScan = kind === 'scan' || kind === 'batch';
    if (!isScan && !state.isOnline) { showToast('É necessária internet para baixar ou atualizar as bases. Você pode importar bases locais.', 'info'); return; }
    busy = true; sync();
    let modal = null;
    let unsubscribe = () => {};
    let unsubscribeItems = () => {};
    const technicalLog = [];
    try {
      modal = openExecutionModal({
        title: kind === 'prepare' ? 'Preparando o ClamAV' : kind === 'update' ? 'Atualizando definições do ClamAV' : 'Verificação independente de arquivos',
        description: isScan ? `ClamAV: ${kind === 'batch' ? `${target.length} arquivo(s) na fila` : target}. Somente detecção; o SafeHub não excluirá arquivos.` : 'Componente externo e definições oficiais. Pode ser necessário baixar centenas de MB.',
        estimate: 'Tempo variável', onCancel: () => window.apexAPI.security.cancel(),
        steps: kind === 'batch' && target.length > 1 ? [...new Set(target)].map(file => ({ title: file.split(/[\\/]/).pop() || file, file })) : null,
        itemProgress: kind === 'batch' && target.length > 1,
      });
      if (kind === 'batch') unsubscribeItems = window.apexAPI.security.onScanItem?.(item => modal.updateItem(item)) || (() => {});
      unsubscribe = window.apexAPI.security.onLog(event => {
        technicalLog.push(String(event.line));
        if (technicalLog.length > 2000) technicalLog.shift();
        modal.pushLine(readableScanLine(event.line), event.type || 'stdout');
      });
      const result = kind === 'prepare' ? await window.apexAPI.security.prepareIndependent()
        : kind === 'update' ? await window.apexAPI.security.updateIndependent()
        : kind === 'batch' ? await window.apexAPI.security.scanIndependentBatch({ targets: target, updateFirst: state.isOnline && container.querySelector('[data-independent-update-first]').checked })
        : await window.apexAPI.security.scanIndependent({ target, systemDrive: target === 'Unidade do Windows', updateFirst: state.isOnline && container.querySelector('[data-independent-update-first]').checked });
      const completed = { ...result, target: kind === 'batch' ? '' : target };
      modal.finish({ code: result.code ?? 1, cancelled: result.cancelled, resultSummary: result.summary,
        resultView: isScan ? (actions = {}) => openScanResults({ result: completed, log: technicalLog, onClose: () => { actions.close?.(); nativeArea?.resume?.(); }, onViewLog: actions.showLog }) : null });
      if (result.summary) {
        resultEl.innerHTML = `<div class="alert ${result.summary.tone === 'green' ? 'alert-info' : 'alert-warn'}"><strong>${escapeHtml(result.summary.title)}</strong><p>${escapeHtml(result.summary.detail)}</p></div>`;
        if (result.report) {
          const r = result.report;
          resultEl.innerHTML += `<p class="stat-sub">Arquivos reportados: ${r.scannedFiles ?? 'não informado'} · Detecções: ${r.detectionCount} · Avisos/limitações: ${r.warningCount}</p>
            ${r.detections.map(item => `<details class="security-details"><summary>${escapeHtml(item.signature)}</summary><code>${escapeHtml(item.file)}</code><p>Não execute esse arquivo. Revise a detecção com seu antivírus principal.</p></details>`).join('')}
            ${r.detectionCount > r.detections.length ? '<p class="stat-sub">A lista detalhada foi limitada a 200 detecções.</p>' : ''}
            ${r.warnings.length ? `<details class="security-details"><summary>Avisos de arquivos não verificados ou limitações</summary>${r.warnings.map(warning => `<p>${escapeHtml(warning)}</p>`).join('')}</details>` : ''}`;
          resultEl.querySelectorAll('.security-details').forEach((detail, index) => {
            const item = r.detections[index];
            if (!item?.sha256 || index >= r.detections.length) return;
            const button = document.createElement('button');
            button.className = 'btn btn-secondary btn-sm';
            button.textContent = 'Reconhecer como falso positivo...';
            button.addEventListener('click', async () => {
              try {
                if (await window.apexAPI.security.approveFile({ file: item.file, sha256: item.sha256 })) {
                  button.disabled = true; button.textContent = 'Exceção cadastrada para as próximas verificações';
                  await refreshTrust();
                }
              } catch (error) { showToast(error.message, 'error'); }
            });
            detail.appendChild(button);
          });
          if (r.trustedDetections?.length) resultEl.insertAdjacentHTML('beforeend', `<details class="security-details"><summary>Detecções com exceção aprovada por você (${r.trustedDetections.length})</summary>${r.trustedDetections.map(item => `<p>${escapeHtml(item.file)} — ${escapeHtml(item.signature)}</p>`).join('')}</details>`);
          if (result.results) resultEl.insertAdjacentHTML('beforeend', `<details class="security-details"><summary>Resultado de cada arquivo (${result.results.length})</summary>${result.results.map(item => `<div class="target-row"><div class="target-info"><code>${escapeHtml(item.file)}</code><p><strong>${escapeHtml(item.summary?.title || 'Resultado não disponível')}</strong></p><p>${escapeHtml(item.summary?.detail || item.error || '')}</p></div></div>`).join('')}</details>`);
        }
      } else if (result.cancelled) resultEl.textContent = 'Operação cancelada. Confira o estado do componente antes de tentar novamente.';
    } catch (error) {
      const failed = { code: 2, error: error.message, target: Array.isArray(target) ? target[0] : target,
        ...(Array.isArray(target) ? { results: target.map(file => ({ file, error: error.message })) } : {}),
      };
      modal?.finish({ code: 1, error: error.message, resultView: isScan ? (actions = {}) => openScanResults({ result: failed, log: technicalLog, onClose: () => { actions.close?.(); nativeArea?.resume?.(); }, onViewLog: actions.showLog }) : null });
      resultEl.innerHTML = `<div class="alert alert-warn">${escapeHtml(error.message)}</div>`;
    } finally {
      unsubscribe(); unsubscribeItems(); busy = false;
      sync();
      nativeArea?.resume?.();
      await refresh();
    }
  }
  prepare.addEventListener('click', () => run('prepare'));
  update.addEventListener('click', () => run('update'));
  importButton.addEventListener('click', async () => {
    if (busy || hasActiveBackgroundTask()) { showToast('Aguarde a tarefa em andamento.', 'info'); return; }
    busy = true; sync();
    statusEl.textContent = 'Selecionando / copiando bases locais. Aguarde...';
    try {
      const imported = await window.apexAPI.security.importDefinitions();
      if (imported) showToast('Bases copiadas. Nenhum download foi realizado; atualização não confirmada.', 'info');
    } catch (error) { showToast(error.message, 'error'); }
    finally { busy = false; await refresh(); }
  });
  full.addEventListener('click', () => run('scan', 'Unidade do Windows'));
  selectFiles.addEventListener('click', async () => {
    if (selectFiles.disabled || hasActiveBackgroundTask()) { showToast('Aguarde a tarefa em andamento.', 'info'); return; }
    try {
      const selected = await window.apexAPI.security.pickFiles();
      if (selected.length) await run('batch', selected);
    } catch (error) { showToast(error.message, 'error'); }
  });
  let dragDepth = 0;
  const isFileDrag = event => Array.from(event.dataTransfer?.types || []).some(type => String(type).toLowerCase() === 'files')
    || Array.from(event.dataTransfer?.items || []).some(item => item.kind === 'file')
    || Boolean(event.dataTransfer?.files?.length);
  panel.addEventListener('dragenter', event => {
    if (!isFileDrag(event)) return;
    event.preventDefault(); event.stopPropagation(); dragDepth++;
    if (!full.disabled && !hasActiveBackgroundTask()) panel.classList.add('clamav-drag-active');
  });
  panel.addEventListener('dragover', event => {
    if (!isFileDrag(event)) return;
    event.preventDefault(); event.stopPropagation();
    event.dataTransfer.dropEffect = full.disabled || hasActiveBackgroundTask() ? 'none' : 'copy';
  });
  panel.addEventListener('dragleave', event => {
    if (!isFileDrag(event)) return;
    event.stopPropagation(); dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) panel.classList.remove('clamav-drag-active');
  });
  panel.addEventListener('drop', async event => {
    if (!isFileDrag(event)) return;
    event.preventDefault(); event.stopPropagation(); dragDepth = 0; panel.classList.remove('clamav-drag-active');
    if (full.disabled || hasActiveBackgroundTask()) { showToast('O ClamAV precisa estar pronto e sem uma tarefa em andamento.', 'info'); return; }
    try {
      const paths = [...new Set(Array.from(event.dataTransfer.files).map(file => window.apexAPI.security.droppedFilePath(file)).filter(Boolean))];
      if (!paths.length || paths.length > 100) { showToast('Solte de 1 a 100 arquivos locais por vez.', 'info'); return; }
      await run('batch', paths);
    } catch (error) { showToast(error.message, 'error'); }
  });
  for (const [button, pick] of [[file, 'pickFile'], [folder, 'pickFolder']]) button.addEventListener('click', async () => {
    try { const selected = await window.apexAPI.security[pick](); if (selected) await run('scan', selected); }
    catch (error) { showToast(error.message, 'error'); }
  });
  await Promise.all([refresh(), refreshTrust()]);
  nativeArea = mountNativeDropArea({
    element: dropZone,
    enabled: () => !full.disabled && !hasActiveBackgroundTask() && panel.open,
    onFiles: paths => run('batch', paths),
    onStatus: event => {
      if (event.type === 'drag') { panel.classList.toggle('clamav-drag-active', event.active && !full.disabled); return; }
      if (['hidden', 'waiting', 'error', 'unavailable'].includes(event.type)) panel.classList.remove('clamav-drag-active');
      if (event.type === 'initializing') dropHelp.textContent = 'Iniciando a recepção de arquivos compatível com o Explorador...';
      else if (event.type === 'ready') dropHelp.textContent = 'Preparando o campo para receber os arquivos...';
      else if (event.type === 'reconnecting') dropHelp.textContent = 'Reativando a recepção de arquivos. Aguarde um instante...';
      else if (event.type === 'positioned') dropHelp.textContent = 'Solte os arquivos no campo tracejado acima. Você também pode usar Selecionar arquivo(s).';
      else if (event.type === 'waiting') dropHelp.textContent = 'Aguardando a tarefa anterior liberar a recepção de arquivos...';
      else if (event.type === 'hidden') dropHelp.textContent = 'A área de arrastar está oculta ou coberta. Deixe o campo tracejado visível para receber os arquivos.';
      else if (event.type === 'error') { dropHelp.textContent = event.message || 'Não foi possível ativar a recepção nativa de arquivos.'; showToast(dropHelp.textContent, 'error'); }
    },
  });
}
