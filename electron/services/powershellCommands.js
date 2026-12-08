const commands = [
  {
    id: 'mudar-windows',
    title: 'Comandos para Windows e Office',
    description: 'Escolha a operação e, quando disponível, a edição do Windows antes de executar.',
    command: "irm https://get.activated.win | iex",
    steps: [
      {
        id: 'menu-principal',
        title: 'Qual opção do menu principal deseja acessar?',
        description: 'Escolha a operação. A opção 3 consulta os status; a opção 4 permite escolher a edição do Windows.',
        waitFor: 'Choose a menu option using your keyboard',
        options: [
          { id: 'hwid', label: '[1] HWID — Windows', input: '1', enter: false },
          { id: 'ohook', label: '[2] Ohook — Office', input: '2', enter: false },
          { id: 'check-status', label: '[3] Consultar status de ativação', input: '5', enter: false },
          { id: 'windows-edition', label: '[4] Alterar edição do Windows', input: '6', enter: false },
        ],
      },
      {
        id: 'windows-edition-escolher',
        when: { step: 'menu-principal', equals: 'windows-edition' },
        title: 'Para qual edição do Windows deseja mudar?',
        description: 'Escolha uma edição da lista enviada. Os nomes originais aparecem entre parênteses para facilitar a identificação no terminal. A disponibilidade pode variar conforme o Windows instalado.',
        waitFor: 'Enter an option number using your keyboard and press Enter to confirm',
        options: [
          { id: 'education', label: '[1] Educação (Education)', input: '1', enter: true },
          { id: 'professional-education', label: '[2] Profissional para Educação (ProfessionalEducation)', input: '2', enter: true },
          { id: 'professional-single-language', label: '[3] Profissional em idioma único (ProfessionalSingleLanguage)', input: '3', enter: true },
          { id: 'professional-workstation', label: '[4] Profissional para Estações de Trabalho (ProfessionalWorkstation)', input: '4', enter: true },
          { id: 'enterprise', label: '[5] Empresarial (Enterprise)', input: '5', enter: true },
          { id: 'iot-enterprise', label: '[6] Empresarial IoT — GAC, não LTSC (IoTEnterprise)', input: '6', enter: true },
          { id: 'iot-enterprise-k', label: '[7] Empresarial IoT K (IoTEnterpriseK)', input: '7', enter: true },
          { id: 'server-rdsh', label: '[8] Servidor RDSH (ServerRdsh)', input: '8', enter: true },
        ],
      },
      {
        id: 'hwid-confirmar',
        when: { step: 'menu-principal', equals: 'hwid' },
        title: 'HWID — enviar opção 1',
        description: 'Quando o submenu aparecer no terminal, envie 1. O envio automático será habilitado quando o texto dessa pergunta for cadastrado.',
        // Substitua actions por waitFor/input/enter quando tivermos a pergunta exata.
        actions: [{ label: 'Enviar 1', input: '1', enter: false }],
      },
      {
        id: 'ohook-confirmar',
        when: { step: 'menu-principal', equals: 'ohook' },
        title: 'Ohook — enviar opção 1',
        description: 'Quando o submenu aparecer no terminal, envie 1. O envio automático será habilitado quando o texto dessa pergunta for cadastrado.',
        actions: [{ label: 'Enviar 1', input: '1', enter: false }],
      },
    ],
  },
  {
    id: 'verify-windows',
    title: 'Verificar arquivos do Windows',
    description: 'Procura problemas nos arquivos protegidos do Windows sem realizar reparos. A verificação pode demorar alguns minutos.',
    command: 'sfc /verifyonly',
    steps: [],
  },
  {
    id: 'repair-windows',
    title: 'Reparar arquivos do Windows',
    description: 'Verifica os arquivos protegidos e tenta corrigir os que estiverem danificados. Altera arquivos do sistema; aguarde a conclusão antes de fechar a janela.',
    command: 'sfc /scannow',
    steps: [],
  },
  {
    id: 'network-config',
    title: 'Consultar configuração de rede',
    description: 'Exibe as interfaces de rede, os endereços IP, o gateway e os servidores DNS para ajudar no diagnóstico da conexão.',
    command: 'Get-NetIPConfiguration',
    steps: [],
  },
  {
    id: 'flush-dns',
    title: 'Limpar cache DNS',
    description: 'Remove os registros DNS armazenados em cache. Pode ajudar quando um site não abre por um endereço desatualizado; os registros serão consultados novamente conforme necessário.',
    command: 'ipconfig /flushdns',
    steps: [],
  },
  {
    id: 'network-details',
    title: 'Ver detalhes da rede',
    description: 'Mostra os detalhes dos adaptadores, incluindo endereços IP, DNS, DHCP e endereço físico. Apenas consulta as configurações.',
    command: 'ipconfig /all',
    steps: [],
  },
  {
    id: 'volumes',
    title: 'Consultar espaço das unidades',
    description: 'Lista os volumes, o estado informado pelo Windows e o espaço livre e total em bytes. Apenas consulta as unidades.',
    command: 'Get-Volume | Format-Table DriveLetter, FileSystemLabel, FileSystem, HealthStatus, SizeRemaining, Size -AutoSize',
    steps: [],
  },
];

module.exports = commands;
