import { escapeHtml } from '../utils.js';

export function readableScanLine(value) {
  const line = String(value || '');
  let match;
  if ((match = line.match(/^(.*): OK$/))) return `Nenhuma ameaça detectada: ${match[1]}`;
  if ((match = line.match(/^Scanning (.+)$/))) return `Analisando: ${match[1]}`;
  if ((match = line.match(/^(.*): (.+) FOUND$/))) return /Heuristics\.(Limits\.Exceeded|Encrypted)/i.test(match[2])
    ? `Análise limitada: ${match[1]} — conteúdo protegido ou acima dos limites.`
    : `Possível ameaça encontrada: ${match[1]} — identificação: ${match[2]}`;
  if ((match = line.match(/^Scanned files:\s*(\d+)/))) return `Arquivos contabilizados pelo verificador: ${match[1]}`;
  if ((match = line.match(/^Infected files:\s*(\d+)/))) return Number(match[1]) === 0 ? 'Resultado: nenhuma ameaça detectada nesta análise.' : `Arquivos sinalizados para revisão: ${match[1]}`;
  if (/SCAN SUMMARY/.test(line)) return '──────── Resumo da análise ────────';
  if ((match = line.match(/^Total errors:\s*(\d+)/))) return `Erros durante a análise: ${match[1]}`;
  if ((match = line.match(/^(.+?) database is up-to-date/))) return `Base de detecção ${match[1]}: já está atualizada.`;
  if ((match = line.match(/^(.*): Virus\(es\) detected ERROR$/i))) return `O verificador retornou um alerta para ${match[1]}. Consulte as detecções e os avisos: limites de análise também podem causar esse retorno.`;
  if (/Heuristics\.Limits\.ExceededMaxFileSize/i.test(line)) return line.replace(/(?:análise limitada \()?Heuristics\.Limits\.ExceededMaxFileSize\)?(?: FOUND)?/i, 'Análise incompleta: o arquivo ou um item interno ultrapassou o limite de tamanho. Esse aviso não confirma vírus.');
  if ((match = line.match(/^(.*): (.+) ERROR$/))) return `Não foi possível analisar: ${match[1]} — ${match[2]}`;
  return line;
}

export function scanResultRows(result) {
  let entries;
  if (Array.isArray(result.results)) entries = result.results;
  else if (result.report?.fileResults?.length) {
    const listed = [...result.report.fileResults];
    for (const item of [...(result.report.detections || []), ...(result.report.trustedDetections || [])]) {
      if (!listed.some(row => row.file === item.file && row.status === 'detected')) listed.push({ ...item, status: 'detected' });
    }
    entries = listed.map(item => ({ file: item.file,
    status: item.status, signature: item.signature, error: item.error,
    limitations: result.report.limitations?.filter(limitation => limitation.file === item.file),
    limited: result.report.warningCount > 0 || result.code !== 0 && result.code !== 1,
    approved: result.report.trustedDetections?.some(trusted => trusted.file === item.file),
    }));
  }
  else entries = [{ ...result, file: result.report?.target || result.target || 'Item selecionado' }];
  const rows = entries.map(item => {
    let tone = 'amber', label = 'Análise incompleta', detail = 'Não foi possível confirmar a análise deste arquivo. Confira os avisos antes de abri-lo.';
    if (item.report?.detectionCount || item.status === 'detected' && !item.approved) {
      tone = 'red'; label = 'Possível ameaça encontrada'; detail = 'O arquivo foi sinalizado. Não abra; revise com seu antivírus principal. O SafeHub não o apagou.';
    } else if (item.cancelled) {
      label = 'Análise interrompida'; detail = 'A análise deste item foi cancelada antes de concluir. Faça uma nova verificação.';
    } else if (item.approved || item.report?.trustedDetections?.length) {
      label = 'Detecção com exceção aprovada'; detail = 'O verificador sinalizou conteúdo que você aprovou. Essa aprovação não comprova segurança.';
    } else if (item.report?.limitations?.length || item.limitations?.length) {
      const limitations = item.report?.limitations || item.limitations;
      label = /MaxFileSize|MaxScanSize/.test(limitations[0].code) ? 'Limite de tamanho atingido' : 'Análise incompleta';
      detail = `${limitations[0].reason} Isso não confirma vírus e não permite considerar o arquivo seguro.`;
    } else if (!item.error && !item.limited && (item.status === 'ok' || item.summary?.tone === 'green')) {
      tone = 'green'; label = 'Nenhuma ameaça detectada'; detail = 'O verificador não identificou ameaças no conteúdo analisado. Isso não garante que o arquivo seja totalmente seguro.';
    } else if (item.status === 'limited' || item.limited || item.report?.warningCount) {
      label = 'Análise com limitações'; detail = 'Há avisos nesta verificação, como base antiga, conteúdo protegido ou limite de tamanho. Confira os detalhes.';
    }
    return { ...item, tone, label, detail };
  });
  return rows.concat((result.pendingFiles || []).map(file => ({ file, tone: 'gray', label: 'Não analisado', detail: 'A fila terminou antes de chegar a este arquivo. Nenhuma conclusão foi obtida para ele.' })));
}

export function openScanResults({ result, log = [], onClose = null, onViewLog = null }) {
  document.getElementById('scan-results-dialog')?.remove();
  const rows = scanResultRows(result);
  const root = document.createElement('div');
  root.id = 'scan-results-dialog';
  root.className = 'modal-backdrop scan-results-backdrop';
  const previousFocus = document.activeElement;
  root.innerHTML = `<section class="modal-window scan-results-window" role="dialog" aria-modal="true" aria-labelledby="scan-results-title" tabindex="-1">
    <div class="modal-header"><div><h3 id="scan-results-title">Resultado da análise de arquivos</h3><p>${escapeHtml(result.summary?.title || 'Análise finalizada')}</p></div><button type="button" class="btn btn-primary btn-sm" data-close-results>Fechar resultados</button></div>
    <div class="scan-results-counts">${[['green', 'Sem detecção'], ['red', 'Para revisão'], ['amber', 'Com avisos'], ['gray', 'Não analisados']].map(([tone, label]) => `<span class="badge badge-${tone}">${label}: ${rows.filter(row => row.tone === tone).length}</span>`).join('')}</div>
    <p class="stat-sub">“Nenhuma ameaça detectada” significa que o verificador não encontrou sinais conhecidos de malware. Não é uma garantia de segurança. Nenhum arquivo foi apagado pelo SafeHub.</p>
    <div class="scan-results-list">${rows.map(row => `<article class="scan-result-item ${row.tone}"><div class="scan-result-heading"><strong>${escapeHtml(row.file.split(/[\\/]/).pop() || row.file)}</strong><span class="badge badge-${row.tone}">${escapeHtml(row.label)}</span></div><p class="scan-result-path">${escapeHtml(row.file)}</p><p>${escapeHtml(row.detail)}</p>
      ${row.report?.detections?.length || row.signature ? `<p>Identificação: ${escapeHtml(row.signature || row.report.detections.map(item => item.signature).join(', '))}</p>` : ''}
      ${row.error ? `<p>Motivo: ${escapeHtml(row.error)}</p>` : ''}
      ${row.report?.limits ? `<p class="stat-sub">Limites utilizados: ${row.report.limits.maxFileMb} MiB por arquivo; ${row.report.limits.maxScanMb} MiB de dados por pacote; ${row.report.limits.maxTimeMs / 60000} minuto(s) por arquivo.</p>` : ''}
      ${row.report?.warnings?.length ? `<details><summary>Ver avisos deste arquivo</summary>${row.report.warnings.map(warning => `<p>${escapeHtml(readableScanLine(warning))}</p>`).join('')}</details>` : ''}</article>`).join('')}
      ${result.report?.fileResultsTruncated ? '<p class="alert alert-warn">A lista detalhada foi limitada a 1.000 arquivos. Consulte o resumo geral e os registros da execução.</p>' : ''}
      ${result.report?.warnings?.length ? `<details class="security-details"><summary>Avisos da análise</summary>${result.report.warnings.map(warning => `<p>${escapeHtml(readableScanLine(warning))}</p>`).join('')}</details>` : ''}
      <details class="security-details"><summary>Registro técnico original</summary><pre class="terminal-log">${escapeHtml(log.join('\n'))}</pre><p class="stat-sub">${log.length >= 2000 ? 'Mostrando as últimas 2.000 linhas.' : 'Mensagens originais do mecanismo para consulta técnica.'}</p></details>
    </div><div class="modal-footer"><p class="stat-sub">Fechar os resultados retorna ao painel e permite iniciar outra análise.</p>${onViewLog ? '<button type="button" class="btn btn-secondary btn-sm" data-view-scan-log>Ver registro da execução</button>' : ''}</div>
  </section>`;
  const close = () => { root.remove(); onClose?.(); if (previousFocus?.isConnected) previousFocus.focus?.(); };
  root.querySelector('[data-close-results]').addEventListener('click', close);
  if (onViewLog) root.querySelector('[data-view-scan-log]').addEventListener('click', () => { root.remove(); onViewLog(); });
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.stopPropagation(); close(); }
    if (event.key === 'Tab') {
      const focusable = [...root.querySelectorAll('button, summary, [tabindex="0"]')].filter(item => item.getClientRects().length);
      const first = focusable[0], last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  });
  document.body.appendChild(root);
  root.querySelector('[data-close-results]').focus();
}
