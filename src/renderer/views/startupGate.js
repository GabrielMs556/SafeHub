import { escapeHtml } from '../utils.js';

export function initStartupGate({ onSelectMode, preloadedProbePromise = null }) {
  const gate = document.getElementById('startup-gate');
  const probeBox = document.getElementById('gate-probe-box');
  const btnOnline = document.getElementById('btn-choose-online');
  const btnOffline = document.getElementById('btn-choose-offline');
  const btnRecheck = document.getElementById('btn-recheck-net');
  const badgeOnline = document.getElementById('badge-detected-online');
  const badgeOffline = document.getElementById('badge-detected-offline');
  const adminHint = document.getElementById('gate-admin-hint');

  let lastProbe = { hasInternet: false };
  let initialPromise = preloadedProbePromise;

  async function probe(usePreloaded = false) {
    probeBox.className = 'probe-box';
    probeBox.innerHTML = `<div class="spinner-sm"></div><span>Verificando conexão de rede e permissões do sistema...</span>`;
    badgeOnline.classList.add('hidden');
    badgeOffline.classList.add('hidden');
    btnOnline.classList.remove('recommended');
    btnOffline.classList.remove('recommended');

    try {
      const pending = usePreloaded && initialPromise
        ? initialPromise
        : Promise.all([
            window.apexAPI.system.checkConnectivity(),
            window.apexAPI.system.isAdmin(),
          ]);
      initialPromise = null;
      const [net, adminInfo] = await pending;
      lastProbe = net;

      if (net.hasInternet) {
        const adapters = net.activeAdapters || [];
        const adapterDesc = adapters.length
          ? adapters.map((a) => escapeHtml(a.displayLabel || a.kindLabel || a.name)).join(' • ')
          : 'Adaptador físico ativo';
        probeBox.className = 'probe-box ok';
        probeBox.innerHTML = `<strong>Conexão detectada:</strong> Internet ativa via ${adapterDesc}. Você pode usar o Modo Online completo.`;
        badgeOnline.classList.remove('hidden');
        btnOnline.classList.add('recommended');
      } else {
        probeBox.className = 'probe-box offline';
        probeBox.innerHTML = `<strong>Sem acesso à internet detectado:</strong> Recomendamos iniciar no Modo Offline (todas as ferramentas locais funcionarão normalmente).`;
        badgeOffline.classList.remove('hidden');
        btnOffline.classList.add('recommended');
      }

      adminHint.textContent = adminInfo?.isAdmin
        ? `Executando como Administrador (${adminInfo.user})`
        : `Executando como usuário padrão (${adminInfo?.user || 'Local'})`;
    } catch (err) {
      probeBox.className = 'probe-box offline';
      probeBox.innerHTML = `<strong>Não foi possível verificar a rede automaticamente.</strong> Escolha manualmente abaixo.`;
    }
  }

  btnOnline.addEventListener('click', () => {
    gate.classList.add('hidden');
    onSelectMode({ isOnline: true, detectedInternet: lastProbe.hasInternet });
  });

  btnOffline.addEventListener('click', () => {
    gate.classList.add('hidden');
    onSelectMode({ isOnline: false, detectedInternet: lastProbe.hasInternet });
  });

  btnRecheck.addEventListener('click', () => probe(false));

  probe(true);
}

