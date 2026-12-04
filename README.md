<p align="center">
  <img src="artes/icone_app.png" alt="SafeHub Logo" width="96" />
</p>

<h1 align="center">SafeHub — Suite Completa de Manutenção Windows</h1>

<p align="center">
  Diagnóstico de hardware, limpeza profunda, reparo do sistema, drivers Online/Offline, controle de apps e serviços, e instalador em lote pós-formatação em um único aplicativo 100% local e transparente.
</p>

<p align="center">
  <a href="https://github.com/GabrielMs556/SafeHub/releases/latest"><strong>Baixar Última Versão (.exe)</strong></a> •
  <a href="#funcionalidades">Funcionalidades</a> •
  <a href="#modo-online-vs-offline">Modo Online e Offline</a> •
  <a href="#como-compilar-a-partir-do-c%C3%B3digo">Como Compilar</a>
</p>

---

## Download e Instalação

Acesse a página de [**Releases do GitHub**](https://github.com/GabrielMs556/SafeHub/releases/latest) e escolha a opção ideal para você:

| Arquivo | Para que serve | Auto-Atualização |
| :--- | :--- | :--- |
| **`SafeHub-Setup-1.0.0.exe`** | Instalador padrão para Windows 10 / 11 (x64). Cria atalho na Área de Trabalho e Menu Iniciar. | **Sim (100% automática)** — avisa ao abrir, baixa, reinicia e atualiza sozinho. |
| **`SafeHub-Portable-1.0.0.exe`** | Executável direto sem instalação. Ideal para levar no **pendrive** e usar em PCs de clientes. | Avisa quando há versão nova e abre a página da Release para baixar. |

> **Dica de uso:** Para liberar ações avançadas do Windows (`sfc /scannow`, `DISM`, limpeza de cache do Windows Update, alteração de serviços e Ponto de Restauração), clique em **Usuário Padrão (Elevar)** no canto superior direito do SafeHub para reiniciar como **Administrador**.

---

## Funcionalidades

### 1. Visão Geral & Diagnóstico Inicial
- Detecção automática de conexão no início, permitindo escolher entre **Modo Online** e **Modo Offline**.
- Monitoramento rápido de RAM, disco, tempo de atividade, proteção do Microsoft Defender e histórico recente.

### 2. Limpeza, Reparo & Segurança
- **Limpeza segura:** arquivos temporários do usuário e do Windows, Prefetch, cache do Windows Update, relatórios de erro/BSOD, cache de miniaturas e shaders (DirectX/NVIDIA/AMD), caches de navegadores (preservando senhas e favoritos), caches de apps (Discord, Steam, Epic, Spotify, VS Code) e Lixeira.
- **Reparo do Sistema:** execução ao vivo de `DISM /CheckHealth`, `DISM /ScanHealth`, `DISM /RestoreHealth`, `sfc /scannow`, `chkdsk` (somente leitura) e `ipconfig /flushdns`.
- **Segurança Local:** varredura via Microsoft Defender (`MpCmdRun.exe` — Rápida, Completa ou Pasta Específica) e auditoria de persistência (`hosts` e inicialização).

### 3. Hardware, Saúde, Histórico & Overclock
- Inventário detalhado de CPU, Placa-Mãe/BIOS, pentes individuais de RAM e slots, GPUs (com leitura de VRAM acima de 4 GB), discos SSD/NVMe/HDD com status SMART, rede, áudio, monitores e bateria, com exportação em `.json`.
- Acompanhamento histórico de temperatura, uso e saúde dos componentes salvo localmente (`safehub-history.json`), além de detecção de perfil XMP/overclock.

### 4. Drivers (Online & Offline)
- Diagnóstico dos drivers instalados no Windows.
- **Modo Online:** busca de atualizações oficiais pendentes pelo **Windows Update Agent** + atalhos diretos para os sites oficiais das marcas detectadas no PC, com sugestão prévia de **Ponto de Restauração**.
- **Modo Offline:** instalação em lote de pacotes de drivers `.inf` e `.exe` guardados em pasta local/pendrive via `PnPUtil` + função de backup de drivers.

### 5. Apps, Processos, Serviços & Restauração
- Listagem unificada de aplicativos Win32 e Loja/UWP com classificação clara de segurança (*Pode Remover*, *Atenção*, *Crítico*), frequência de uso e opção de remoção forçada.
- Controle agrupado de processos abertos (evitando duplicatas confusas de navegadores/apps), gerenciamento de serviços do Windows por filtro de risco e criação/abertura de **Pontos de Restauração**.

### 6. Instalador em Lote de Aplicativos (Online & Offline)
- **Detecção automática de apps já instalados** via Registro do Windows, StartApps, Store/Appx e Winget.
- **Perfis personalizáveis:** traz o **Kit Pós-Formatação** pronto (`Google Chrome`, `WinRAR`, `Visual C++ 2015-2022 x64/x86`, `.NET Desktop Runtime 8` e `Adobe Acrobat Reader`) e permite criar, editar e excluir seus próprios perfis personalizados, além de adicionar ou remover apps do catálogo.
- **Analisador de Pasta / Pendrive Offline:** selecione uma pasta ou pendrive com arquivos `.exe` e `.msi`; o SafeHub analisa subpastas e metadados dos instaladores, identifica automaticamente quais apps do seu Kit/Perfis existem na pasta e instala tudo em fila.

---

## Modo Online vs Offline

- **Modo Online:** libera busca de drivers no Windows Update, atualização de definições do Defender, `DISM /RestoreHealth` online, catálogo **Winget** e verificação automática de novas versões do próprio SafeHub.
- **Modo Offline:** pensado para manutenção em bancada ou computadores sem rede. Todas as ferramentas locais continuam ativas, e tanto **Drivers** quanto o **Instalador em Lote** analisam pastas locais / pendrives automaticamente.

---

## Privacidade & Segurança

- **Zero Telemetria:** o SafeHub não envia dados do seu computador, lista de programas ou histórico para servidores externos.
- **100% Transparente:** as operações rodam localmente com ferramentas nativas do Windows e exibem o log em tempo real na tela.

---

## Como Compilar a partir do Código

Requisitos: **Node.js 18+** no **Windows x64**.

```powershell
# 1. Clonar o repositório
git clone https://github.com/GabrielMs556/SafeHub.git
cd SafeHub

# 2. Instalar dependências
npm install

# 3. Rodar em modo desenvolvimento
npm start

# 4. Gerar instalador Setup + Portable na pasta dist/
npm run build
```

---

## Como Publicar uma Nova Atualização (Auto-Update)

1. Atualize `"version"` no `package.json` (ex.: `1.0.0` → `1.0.1`).
2. Rode `npm run build` para gerar os novos arquivos em `dist/` (`SafeHub-Setup-1.0.1.exe`, `SafeHub-Portable-1.0.1.exe`, `latest.yml` e `.blockmap`).
3. Crie uma nova **Release** no GitHub com a tag correspondente (ex.: `v1.0.1`) e anexe **todos os arquivos gerados em `dist/`** (especialmente `SafeHub-Setup-1.0.1.exe`, `SafeHub-Setup-1.0.1.exe.blockmap`, `latest.yml` e `SafeHub-Portable-1.0.1.exe`).
4. Todos os PCs com `SafeHub-Setup` instalado receberão o aviso automático ao abrir e atualizarão sozinhos ao clicar em **Atualizar Agora**!

---

Desenvolvido por **Gabriel Medeiros** • Licença **MIT**
