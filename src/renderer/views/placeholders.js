const ROADMAP = {
  health: {
    title: 'Saúde do Hardware, Histórico & Overclock',
    stage: 'Etapa 2',
    offlineReady: true,
    items: [
      'Monitoramento em tempo real de CPU, RAM, GPU e SSD/HDD (temperaturas, uso, clocks e voltagens)',
      'Detecção automática de Overclock / XMP / Turbo Boost comparando clock atual vs base de fábrica',
      'Saúde detalhada SMART do SSD/HD (desgaste %, horas ligadas, erros de leitura/escrita, temperatura)',
      'Histórico persistente local em gráficos + histórico de falhas/BSOD via Event Viewer do Windows',
    ],
  },
  drivers: {
    title: 'Atualizador de Drivers (Online & Offline)',
    stage: 'Etapa 2',
    offlineReady: true,
    items: [
      'Listagem de todos os drivers instalados com versão, data e Hardware ID (PCI\\VEN_...)',
      'Modo Online: busca via Windows Update API + catálogos e links diretos oficiais (NVIDIA, AMD, Intel, Dell, Lenovo, HP, ASUS)',
      'Modo Offline: seleciona pasta local com drivers baixados (.inf / .exe) e instala via pnputil automaticamente',
      'Backup dos drivers atuais antes de atualizar',
    ],
  },
  apps: {
    title: 'Gerenciador de Apps, Uso & Remoção Forçada',
    stage: 'Etapa 3',
    offlineReady: true,
    items: [
      'Lista todos os apps Win32, Microsoft Store (UWP/Appx) e pacotes Winget instalados',
      'Classificação visual de segurança: Verde (Bloatware/Seguro remover), Amarelo (Cuidado), Vermelho (Essencial do Windows)',
      'Análise de frequência de uso (mais usados vs nunca/raramente usados) via dados do Windows',
      'Desinstalação forçada de apps bloqueados da Loja + limpeza opcional de sobras',
    ],
  },
  processes: {
    title: 'Processos, Serviços & Ponto de Restauração',
    stage: 'Etapa 3',
    offlineReady: true,
    items: [
      'Ligar/desligar processos ativos, programas de inicialização e serviços do Windows',
      'Classificação por risco: Seguro desativar (Verde), Depende do uso (Amarelo), Crítico do Sistema (Vermelho)',
      'Criação automática de Ponto de Restauração antes de alterações e painel para restaurar quando precisar',
    ],
  },
  installer: {
    title: 'Instalador em Lote de Aplicativos',
    stage: 'Etapa 3',
    offlineReady: false,
    items: [
      'Catálogo organizado por categorias (Navegadores, Utilitários, Runtimes C++/DirectX, Jogos, Trabalho)',
      'Selecione quantos apps quiser e o app instala todos em fila automaticamente via Winget (Modo Online)',
      'Suporte extra no Modo Offline para instalar pacotes .exe/.msi de uma pasta local em sequência',
    ],
  },
};

export function renderPlaceholder(container, viewKey, state) {
  const info = ROADMAP[viewKey];
  if (!info) return;

  const modeMsg = !info.offlineReady && !state.isOnline
    ? '<div class="alert alert-warn"><strong>Modo Offline ativo:</strong> O catálogo online via Winget exige internet, mas na Etapa 3 este módulo também terá fila para instaladores locais (.exe/.msi).</div>'
    : '';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>${info.title}</h2>
        <p>Módulo planejado para a <strong>${info.stage}</strong> do desenvolvimento.</p>
      </div>
      <span class="badge badge-blue">${info.stage}</span>
    </div>
    ${modeMsg}
    <div class="card">
      <div class="card-title">O que será implementado neste módulo</div>
      <ul style="padding-left:20px;display:flex;flex-direction:column;gap:10px;font-size:13.5px;color:var(--text-muted);margin-top:8px;">
        ${info.items.map((i) => `<li>${i}</li>`).join('')}
      </ul>
    </div>
  `;
}

