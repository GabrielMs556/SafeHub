<div align="center">

[<img src="./artes/icone_app.png" width="144"/>](https://github.com/GabrielMs556/SafeHub/releases/latest)

  <h1 align="center">SafeHub</h1>

  <p align="center">
    <strong>SafeHub é uma suíte open-source para Windows criada para ser a ferramenta única de que você precisa para diagnosticar, limpar, otimizar, atualizar drivers e preparar computadores após formatação — online ou offline. Escrito em Node.js (Electron) com integração nativa PowerShell, WMI/CIM, PnPUtil e Winget.</strong>
  </p>

<p align="center">
  <a href="https://github.com/GabrielMs556/SafeHub/releases/latest">
    <img alt="Última versão do SafeHub" src="https://img.shields.io/github/v/release/GabrielMs556/SafeHub?style=flat-square&amp;label=VERS%C3%83O&amp;labelColor=252B30&amp;color=2E7D55&amp;logo=github&amp;logoColor=white" />
  </a>
  <img alt="Compatível com Windows 10 e 11 de 64 bits" src="https://img.shields.io/badge/WINDOWS-10%20%2F%2011%20%C2%B7%20x64-0078D4?style=flat-square&amp;labelColor=252B30" />
  <a href="https://github.com/GabrielMs556/SafeHub/releases">
    <img alt="Downloads das releases" src="https://img.shields.io/github/downloads/GabrielMs556/SafeHub/total?style=flat-square&amp;label=%E2%86%93%20DOWNLOADS&amp;labelColor=252B30&amp;color=2563A6" />
  </a>
  <a href="https://github.com/GabrielMs556/SafeHub/stargazers">
    <img alt="Estrelas no GitHub" src="https://img.shields.io/github/stars/GabrielMs556/SafeHub?style=flat-square&amp;label=%E2%98%85%20ESTRELAS&amp;labelColor=252B30&amp;color=946518" />
  </a>
  <a href="./LICENSE">
    <img alt="Licença MIT" src="https://img.shields.io/badge/%E2%9A%96%20LICEN%C3%87A-MIT-586574?style=flat-square&amp;labelColor=252B30" />
  </a>
</p>

<p>
  <a href="https://github.com/GabrielMs556/SafeHub/releases/latest"><img src="./artes/btn-setup.svg" alt="Baixar Instalador (Setup .exe)" height="60" /></a>&nbsp;&nbsp;<a href="https://github.com/GabrielMs556/SafeHub/releases/latest"><img src="./artes/btn-portable.svg" alt="Baixar Portátil (Pendrive .exe)" height="60" /></a>
</p>

![SafeHub Visão Geral](./docs/screenshot.png)

</div>

## Funcionalidades

### Visão Geral & Modo Online / Offline

- Detecta automaticamente a conexão na abertura e permite escolher entre **Modo Online** e **Modo Offline** (com alternância a qualquer momento pela barra superior)
- Monitora uso de memória RAM, espaço em disco, tempo de atividade, status do Microsoft Defender e último registro de limpeza
- Reinicie com privilégios de **Administrador** em 1 clique direto pela barra superior (suportado tanto no instalador quanto na versão portátil)
- Mantém todas as ferramentas locais operando normalmente em máquinas sem acesso à internet

### Limpeza, Reparo & Segurança

- Limpe com segurança arquivos temporários do usuário e do Windows, Prefetch, cache do Windows Update, relatórios de erro/BSOD, miniaturas e caches de shaders (DirectX/NVIDIA/AMD)
- Remova caches de navegadores (Edge, Chrome, Brave e Firefox preservando senhas e favoritos) e de aplicativos (Discord, Steam, Epic, Spotify e VS Code)
- Execute ferramentas nativas de reparo do Windows ao vivo com log em tempo real: `DISM /CheckHealth`, `DISM /ScanHealth`, `DISM /RestoreHealth`, `sfc /scannow`, `chkdsk` (somente leitura) e `ipconfig /flushdns`
- Dispare varreduras do Microsoft Defender (`MpCmdRun.exe` — Rápida, Completa ou Pasta Específica) e audite pontos locais de persistência (`hosts` e inicialização)

### Hardware, Saúde & Overclock

- Inventário completo de CPU, Placa-Mãe e BIOS, pentes individuais de memória RAM e slots livres, GPUs (com leitura real de VRAM acima de 4 GB), SSD/NVMe/HDD, rede, áudio, monitores e bateria
- Acompanhamento de temperaturas, saúde SMART de discos e detecção automática de perfis XMP/Overclock
- Histórico persistente salvo localmente em gráficos para comparar a evolução do computador e exportação completa do inventário em `.json`

### Drivers (Online & Offline)

- Listagem e diagnóstico detalhado dos drivers atualmente instalados no sistema
- **Online:** busca atualizações oficiais pendentes diretamente nos servidores do Windows Update e oferece atalhos diretos para os sites oficiais das marcas detectadas no PC
- **Offline:** selecione uma pasta ou pendrive com pacotes `.inf` ou `.exe` para instalar em lote via `PnPUtil` em computadores desconectados
- Backup completo de drivers e sugestão prévia de **Ponto de Restauração** antes de aplicar atualizações

### Sistema, Usuários & Reset

- Listagem e gerenciamento de contas de usuário locais do Windows (criação e ativação/desativação)
- Atalhos rápidos para restauração e recuperação do sistema, além de criação guiada de **Pontos de Restauração**

### Apps, Processos & Restauração

- Catálogo completo de aplicativos instalados (Win32, Loja/UWP e Winget) com classificação clara de segurança (*Pode Remover*, *Atenção*, *Crítico*), estimativa de uso e opção de remoção forçada
- Gerenciamento inteligente de processos abertos (agrupando instâncias repetidas de navegadores/apps para evitar confusão)
- Controle de serviços do Windows filtrados por nível de risco e gerenciador dedicado de Pontos de Restauração

### Instalador em Lote & Perfis

- Detecta automaticamente quais programas do catálogo já estão instalados no computador (cruzando Registro do Windows, StartApps, Loja/Appx e Winget)
- **Kit Pós-Formatação pronto:** inclui Google Chrome, WinRAR, Visual C++ 2015–2022 (x64 e x86), .NET Desktop Runtime 8 e Adobe Acrobat Reader
- Crie, edite e exclua **Perfis Personalizados** com seus próprios conjuntos de programas, além de adicionar ou remover aplicativos do catálogo livremente (via busca no Winget ou manualmente)
- **Analisador de Pasta / Pendrive Offline:** selecione uma pasta local com seus instaladores `.exe` e `.msi`; o SafeHub varre subpastas e metadados dos arquivos, cruza automaticamente com seus Perfis e Kit e mostra o que está disponível para instalar em fila

### Auto-Atualização & Tudo Mais

- Verificação automática de novas versões publicadas no GitHub Releases ao abrir o app no Modo Online (`electron-updater`)
- Na edição instalada (`SafeHub-Setup`), baixa em segundo plano, reinicia e aplica a atualização sozinho com 1 clique em **Atualizar Agora**
- 100% local e sem telemetria: perfis, catálogo e histórico de saúde ficam salvos apenas no computador do usuário (`safehub-history.json`)
- Abertura cinematográfica em 3D, barra de janela integrada personalizada e aba **Sobre o SafeHub** com políticas de privacidade e funcionamento técnico

## Download e Instalação

Acesse a página de [**Releases**](https://github.com/GabrielMs556/SafeHub/releases/latest) para baixar a última versão para Windows 10 e Windows 11 (x64):

- **`SafeHub-Setup-1.0.0.exe`**: instalador padrão no Windows com atalhos e atualização automática completa
- **`SafeHub-Portable-1.0.0.exe`**: executável único portátil para rodar direto de um pendrive sem instalar

<details>
<summary><strong>Para desenvolvedores: como rodar ou compilar o projeto a partir do código</strong></summary>

Requer **Node.js 18+** e **Git** no **Windows x64**:

```powershell
# Clonar o repositório e instalar dependências
git clone https://github.com/GabrielMs556/SafeHub.git
cd SafeHub
npm install

# Rodar em desenvolvimento
npm start

# Gerar Setup + Portable em dist/
npm run build
```

</details>

## Licença

SafeHub é licenciado sob a [Licença MIT](LICENSE).
