import { escapeHtml, showToast } from '../utils.js';
import { onUpdaterChange, getLatestUpdaterStatus, triggerAutoUpdateCheck } from './updaterUI.js';

export async function renderAbout(container, state) {
  const modeLabel = state.isOnline ? 'Modo Online (Internet Ativa)' : 'Modo Offline (100% Local)';
  const adminLabel = state.isAdmin ? 'Administrador (Acesso Completo)' : 'Usuário Padrão';
  const initialUpd = getLatestUpdaterStatus() || (await window.apexAPI.updater?.getInfo().catch(() => null));
  const storageInfo = await window.apexAPI.system?.getStorageInfo().catch(() => null);
  const curVersion = initialUpd?.currentVersion || '1.0.1';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Sobre o SafeHub</h2>
        <p>Informações do projeto, atualizações automáticas, feedback e políticas de privacidade.</p>
      </div>
    </div>

    <div class="card" style="margin-bottom:16px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:16px;">
          <div class="brand-logo brand-img" style="width:56px;height:56px;border-radius:14px;">
            <img src="../artes/icone_app.png" alt="SafeHub" />
          </div>
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span style="font-size:20px;font-weight:700;">SafeHub</span>
              <span class="badge badge-blue">Versão ${escapeHtml(curVersion)}</span>
              <span class="badge badge-green">Windows 10 / 11 (x64)</span>
            </div>
            <div class="stat-sub" style="margin-top:4px;">
              Idealizado e desenvolvido por <strong>Gabriel Medeiros</strong> • Suite completa de manutenção, diagnóstico e pós-formatação para Windows.
            </div>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <span class="badge badge-gray">${escapeHtml(modeLabel)}</span>
          <span class="badge ${state.isAdmin ? 'badge-blue' : 'badge-amber'}">${escapeHtml(adminLabel)}</span>
        </div>
      </div>
    </div>

    <div class="grid-2" style="margin-bottom:16px;">
      <div class="card">
        <div class="queue-toolbar">
          <div>
            <div style="font-weight:700;font-size:14.5px;">Atualizações Automáticas &amp; GitHub</div>
            <div class="stat-sub" id="about-upd-status">
              ${escapeHtml(initialUpd?.message || `Versão atual: v${curVersion}. No Modo Online, o SafeHub verifica novas versões automaticamente.`)}
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" id="btn-about-open-gh" class="btn btn-secondary btn-sm">Releases</button>
            <button type="button" id="btn-about-check-upd" class="btn btn-primary btn-sm" ${state.isOnline ? '' : 'disabled'}>Verificar Atualizações</button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="queue-toolbar">
          <div>
            <div style="font-weight:700;font-size:14.5px;">Feedback, Bugs &amp; Sugestões</div>
            <div class="stat-sub">Encontrou algum erro ou tem uma ideia de melhoria? Envie direto para o GitHub.</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" id="btn-open-feedback-modal" class="btn btn-success btn-sm">Enviar Feedback</button>
          </div>
        </div>
      </div>
    </div>

    <div class="card" style="margin-bottom:16px;">
      <div class="queue-toolbar">
        <div>
          <div style="font-weight:700;font-size:14.5px;">
            Backup &amp; Pasta das Configurações
            <span class="badge ${storageInfo?.isPortableFolder ? 'badge-blue' : 'badge-gray'}" style="margin-left:6px;">
              ${storageInfo?.isPortableFolder ? 'Salvo junto ao Pendrive/Portátil' : 'Salvo no Windows (AppData)'}
            </span>
          </div>
          <div class="stat-sub" style="margin-top:3px;">
            Perfis de instalação, apps adicionados e rotinas personalizadas ficam em: <code>${escapeHtml(storageInfo?.storageDir || 'AppData\\Roaming\\safehub')}</code>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" id="btn-export-backup" class="btn btn-secondary btn-sm">Exportar Backup (.json)</button>
          <button type="button" id="btn-import-backup" class="btn btn-primary btn-sm">Importar Backup (.json)</button>
        </div>
      </div>
    </div>

    <div class="grid-2" style="margin-bottom:16px;">
      <div class="card">
        <div class="card-title">Intenção do Aplicativo</div>
        <p class="stat-sub" style="font-size:13px;line-height:1.65;color:var(--text-main);">
          O <strong>SafeHub</strong> nasceu para reunir em um único lugar todas as ferramentas essenciais para cuidar, diagnosticar, otimizar e preparar um computador Windows após formatação ou no uso diário — sem depender de vários programas separados, sem propagandas, sem instaladores embutidos e sem coleta de dados.
        </p>
        <p class="stat-sub" style="font-size:12.5px;line-height:1.6;margin-top:10px;">
          Ele foi projetado tanto para técnicos de informática quanto para usuários comuns, funcionando inclusive em máquinas <strong>sem internet</strong> por meio de pastas locais / pendrives para drivers e instaladores.
        </p>
      </div>

      <div class="card">
        <div class="card-title">Como o SafeHub Funciona</div>
        <p class="stat-sub" style="font-size:13px;line-height:1.65;color:var(--text-main);">
          Em vez de usar métodos invasivos ou arquivos suspeitos, o SafeHub executa comandos nativos e oficiais do próprio sistema operacional Windows em segundo plano, exibindo exatamente o que está fazendo em tempo real:
        </p>
        <ul style="margin-top:10px;padding-left:18px;font-size:12.5px;color:var(--text-muted);line-height:1.7;">
          <li><strong>Limpeza &amp; Reparo:</strong> caches locais seguros, <code>SFC /scannow</code>, <code>DISM</code>, rotinas programadas e verificação pelo Microsoft Defender.</li>
          <li><strong>Hardware &amp; Saúde:</strong> leitura de peças, temperaturas, status SMART de discos e histórico salvo localmente no PC.</li>
          <li><strong>Drivers Online / Offline:</strong> busca oficial pelo Windows Update, atalhos das marcas detectadas e instalação em lote de pastas <code>.inf</code>/<code>.exe</code> via <code>PnPUtil</code>.</li>
          <li><strong>Apps, Processos &amp; Instalador:</strong> desinstalação limpa, atualização de apps do PC (<code>Winget</code>), gerenciamento seguro de processos/serviços, Pontos de Restauração e instalação em lote online/offline.</li>
        </ul>
      </div>
    </div>

    <div class="card" style="margin-bottom:16px;">
      <div class="card-title">Políticas de Privacidade, Segurança &amp; Uso</div>
      <div class="grid-3" style="margin-top:8px;">
        <div class="target-row" style="cursor:default;">
          <div class="target-info">
            <div class="target-name">Privacidade &amp; Zero Telemetria</div>
            <div class="target-desc" style="line-height:1.55;">
              O SafeHub não coleta, rastreia nem envia dados pessoais, inventário de hardware ou lista de programas para servidores externos. Seu histórico de saúde e perfis ficam gravados apenas no seu computador.
            </div>
          </div>
        </div>

        <div class="target-row" style="cursor:default;">
          <div class="target-info">
            <div class="target-name">Segurança &amp; Restauração</div>
            <div class="target-desc" style="line-height:1.55;">
              Antes de atualizar drivers, alterar serviços do sistema ou remover aplicativos protegidos, o SafeHub recomenda criar um <strong>Ponto de Restauração</strong> do Windows para permitir reversão rápida caso algo dê errado.
            </div>
          </div>
        </div>

        <div class="target-row" style="cursor:default;">
          <div class="target-info">
            <div class="target-name">Responsabilidade &amp; Licença</div>
            <div class="target-desc" style="line-height:1.55;">
              Distribuído sob licença <strong>MIT</strong> (uso livre e transparente). Ações marcadas como <em>Atenção</em> ou <em>Crítico</em> (serviços, drivers ou remoção forçada) são confirmadas e executadas sob responsabilidade do usuário.
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">Stack &amp; Informações Técnicas</div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:12.5px;color:var(--text-muted);">
        <span class="badge badge-gray">Electron Desktop (Windows x64)</span>
        <span class="badge badge-gray">Node.js + IPC Isolado</span>
        <span class="badge badge-gray">PowerShell / WMI / CIM</span>
        <span class="badge badge-gray">Windows Update Agent &amp; PnPUtil</span>
        <span class="badge badge-gray">Microsoft Winget &amp; Instaladores Locais</span>
        <span class="badge badge-gray">Auto-Update via GitHub Releases (electron-updater)</span>
      </div>
    </div>
  `;

  function openFeedbackModal() {
    document.getElementById('safehub-feedback-modal')?.remove();

    const backdrop = document.createElement('div');
    backdrop.id = 'safehub-feedback-modal';
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-window" style="max-width:560px;width:calc(100% - 32px);padding:22px;">
        <div class="modal-header">
          <div>
            <h3>Enviar Feedback</h3>
            <p class="stat-sub">Escolha o tipo, informe o título e escreva o assunto para abrir no GitHub.</p>
          </div>
          <button type="button" id="fb-modal-close" class="btn btn-ghost btn-sm">✕</button>
        </div>

        <form id="form-modal-feedback" style="display:flex;flex-direction:column;gap:12px;margin-top:8px;">
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <div style="flex:1;min-width:190px;">
              <label style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:4px;">Tipo</label>
              <select id="fb-type" style="width:100%;padding:8px 11px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:13px;">
                <option value="bug">Reportar Bug / Erro</option>
                <option value="feature">Sugestão de Melhoria</option>
              </select>
            </div>
            <div style="flex:1;min-width:190px;">
              <label style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:4px;">Aba (opcional)</label>
              <select id="fb-module" style="width:100%;padding:8px 11px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:13px;">
                <option value="">Não especificar</option>
                <option value="Visão Geral">Visão Geral</option>
                <option value="Limpeza, Reparo & Segurança">Limpeza, Reparo &amp; Segurança</option>
                <option value="Hardware & Saúde">Hardware &amp; Saúde</option>
                <option value="Drivers Online/Offline">Drivers Online/Offline</option>
                <option value="Sistema, Usuários & Reset">Sistema, Usuários &amp; Reset</option>
                <option value="Apps, Atualizações & Desinstalador">Apps, Atualizações &amp; Desinstalador</option>
                <option value="Processos & Restauração">Processos &amp; Restauração</option>
                <option value="Instalador em Lote">Instalador em Lote</option>
                <option value="Manutenção Programada">Manutenção Programada</option>
              </select>
            </div>
          </div>

          <div>
            <label style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:4px;">Título</label>
            <input id="fb-title" type="text" placeholder="Ex.: Erro ao verificar atualizações ou sugestão de nova função" style="width:100%;padding:8px 11px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:13px;" required />
          </div>

          <div>
            <label style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:4px;">Assunto</label>
            <textarea id="fb-desc" rows="5" placeholder="Descreva o problema que aconteceu ou a melhoria que você gostaria..." style="width:100%;padding:9px 11px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-input);color:var(--text-main);font-size:13px;resize:vertical;font-family:inherit;" required></textarea>
          </div>

          <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:4px;">
            <button type="button" id="fb-modal-cancel" class="btn btn-ghost btn-sm">Cancelar</button>
            <button type="button" id="btn-fb-copy" class="btn btn-secondary btn-sm">Copiar</button>
            <button type="submit" id="btn-fb-send" class="btn btn-success btn-sm" ${state.isOnline ? '' : 'disabled'}>Enviar no GitHub</button>
          </div>
        </form>
      </div>
    `;

    document.body.appendChild(backdrop);

    const close = () => backdrop.remove();
    backdrop.querySelector('#fb-modal-close')?.addEventListener('click', close);
    backdrop.querySelector('#fb-modal-cancel')?.addEventListener('click', close);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });

    function buildIssuePayload() {
      const kind = backdrop.querySelector('#fb-type').value;
      const mod = backdrop.querySelector('#fb-module').value;
      const titleInput = backdrop.querySelector('#fb-title').value.trim();
      const descInput = backdrop.querySelector('#fb-desc').value.trim();

      const prefix = kind === 'bug' ? '[Bug]: ' : '[Sugestão]: ';
      const fullTitle = `${prefix}${titleInput}`;

      const lines = [
        kind === 'bug' ? '### Bug / Erro' : '### Sugestão de Melhoria',
        descInput,
      ];
      if (mod) {
        lines.push('', `**Aba:** ${mod}`);
      }

      const body = lines.join('\n');
      const labels = kind === 'bug' ? 'bug' : 'enhancement';
      const url = `https://github.com/GabrielMs556/SafeHub/issues/new?title=${encodeURIComponent(fullTitle)}&body=${encodeURIComponent(body)}&labels=${encodeURIComponent(labels)}`;
      return { fullTitle, body, url };
    }

    backdrop.querySelector('#btn-fb-copy')?.addEventListener('click', async () => {
      const titleInput = backdrop.querySelector('#fb-title').value.trim();
      const descInput = backdrop.querySelector('#fb-desc').value.trim();
      if (!titleInput && !descInput) {
        showToast('Preencha o título e o assunto antes de copiar.', 'info');
        return;
      }
      const { fullTitle, body } = buildIssuePayload();
      try {
        await navigator.clipboard.writeText(`${fullTitle}\n\n${body}`);
        showToast('Copiado! Cole na página de Issues do GitHub quando estiver online.', 'success');
      } catch {
        showToast('Não foi possível copiar para a área de transferência.', 'error');
      }
    });

    backdrop.querySelector('#form-modal-feedback')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const { url } = buildIssuePayload();
      await window.apexAPI.system.openGithubUrl(url);
      showToast('Abrindo formulário no GitHub!', 'success');
      close();
    });

    backdrop.querySelector('#fb-title')?.focus();
  }

  const statusEl = document.getElementById('about-upd-status');
  const btnCheck = document.getElementById('btn-about-check-upd');
  const btnOpenGh = document.getElementById('btn-about-open-gh');

  document.getElementById('btn-open-feedback-modal')?.addEventListener('click', openFeedbackModal);

  document.getElementById('btn-export-backup')?.addEventListener('click', async () => {
    try {
      const res = await window.apexAPI.system.exportBackup();
      if (!res?.canceled) showToast('Backup de perfis e rotinas exportado com sucesso!', 'success');
    } catch (err) {
      showToast(`Erro ao exportar backup: ${err.message}`, 'error');
    }
  });

  document.getElementById('btn-import-backup')?.addEventListener('click', async () => {
    try {
      const res = await window.apexAPI.system.importBackup();
      if (!res?.canceled) showToast('Backup importado! Perfis e rotinas atualizados.', 'success');
    } catch (err) {
      showToast(`Erro ao importar backup: ${err.message}`, 'error');
    }
  });

  btnOpenGh?.addEventListener('click', () => {
    window.apexAPI.updater?.openReleases();
  });

  btnCheck?.addEventListener('click', async () => {
    btnCheck.disabled = true;
    btnCheck.textContent = 'Verificando...';
    await triggerAutoUpdateCheck({ manual: true });
    btnCheck.disabled = false;
    btnCheck.textContent = 'Verificar Atualizações';
  });

  const unsub = onUpdaterChange((s) => {
    if (!document.body.contains(statusEl)) {
      unsub();
      return;
    }
    if (s?.message) {
      statusEl.textContent = s.message;
    }
  });
}
