import { escapeHtml } from '../utils.js';
import { onUpdaterChange, getLatestUpdaterStatus, triggerAutoUpdateCheck } from './updaterUI.js';

export async function renderAbout(container, state) {
  const modeLabel = state.isOnline ? 'Modo Online (Internet Ativa)' : 'Modo Offline (100% Local)';
  const adminLabel = state.isAdmin ? 'Administrador (Acesso Completo)' : 'Usuário Padrão';
  const initialUpd = getLatestUpdaterStatus() || (await window.apexAPI.updater?.getInfo().catch(() => null));
  const curVersion = initialUpd?.currentVersion || '1.0.0';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Sobre o SafeHub</h2>
        <p>Informações do projeto, atualizações automáticas, propósito e políticas de privacidade e segurança.</p>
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

    <div class="card" style="margin-bottom:16px;">
      <div class="queue-toolbar">
        <div>
          <div style="font-weight:700;font-size:14.5px;">Atualizações Automáticas &amp; Repositório GitHub</div>
          <div class="stat-sub" id="about-upd-status">
            ${escapeHtml(initialUpd?.message || `Versão atual: v${curVersion}. Quando houver internet, o SafeHub verifica automaticamente novas versões no GitHub.`)}
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" id="btn-about-open-gh" class="btn btn-secondary btn-sm">Abrir GitHub / Releases</button>
          <button type="button" id="btn-about-check-upd" class="btn btn-primary btn-sm" ${state.isOnline ? '' : 'disabled'}>Verificar Atualizações</button>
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
          <li><strong>Limpeza &amp; Reparo:</strong> caches locais seguros, <code>SFC /scannow</code>, <code>DISM</code> e verificação pelo Microsoft Defender.</li>
          <li><strong>Hardware &amp; Saúde:</strong> leitura de peças, temperaturas, status SMART de discos e histórico salvo localmente no PC.</li>
          <li><strong>Drivers Online / Offline:</strong> busca oficial pelo Windows Update, atalhos das marcas detectadas e instalação em lote de pastas <code>.inf</code>/<code>.exe</code> via <code>PnPUtil</code>.</li>
          <li><strong>Apps, Processos &amp; Instalador:</strong> desinstalação limpa (Win32/Loja), gerenciamento seguro de processos/serviços, Pontos de Restauração e instalação em lote via <code>Winget</code> ou pasta offline.</li>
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

  const statusEl = document.getElementById('about-upd-status');
  const btnCheck = document.getElementById('btn-about-check-upd');
  const btnOpenGh = document.getElementById('btn-about-open-gh');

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
