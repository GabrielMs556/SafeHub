<div align="center">
  <img src="artes/icone_app.png" alt="SafeHub Logo" width="110" />
  <h1>SafeHub</h1>
  <p><strong>Suite Completa de Manutenção, Diagnóstico, Otimização e Pós-Formatação para Windows</strong></p>

  <p>
    <a href="https://github.com/GabrielMs556/SafeHub/releases/latest">
      <img src="https://img.shields.io/github/v/release/GabrielMs556/SafeHub?label=Vers%C3%A3o&style=for-the-badge&color=0ea5e9" alt="Versão" />
    </a>
    <a href="https://github.com/GabrielMs556/SafeHub/releases">
      <img src="https://img.shields.io/github/downloads/GabrielMs556/SafeHub/total?label=Downloads&style=for-the-badge&color=10b981" alt="Downloads" />
    </a>
    <img src="https://img.shields.io/badge/Windows-10%20%2F%2011%20(x64)-0078D6?style=for-the-badge&logo=windows&logoColor=white" alt="Windows 10/11 x64" />
    <img src="https://img.shields.io/badge/Electron-35-47848F?style=for-the-badge&logo=electron&logoColor=white" alt="Electron" />
    <img src="https://img.shields.io/badge/Licen%C3%A7a-MIT-64748b?style=for-the-badge" alt="Licença MIT" />
  </p>

  <p>
    <a href="https://github.com/GabrielMs556/SafeHub/releases/latest">
      <img src="https://img.shields.io/badge/%E2%AC%87%EF%B8%8F%20Baixar%20Instalador%20(Setup%20.exe)-10b981?style=for-the-badge" alt="Baixar Setup .exe" />
    </a>
    &nbsp;
    <a href="https://github.com/GabrielMs556/SafeHub/releases/latest">
      <img src="https://img.shields.io/badge/%F0%9F%92%BE%20Baixar%20Vers%C3%A3o%20Port%C3%A1til%20(Pendrive%20.exe)-38bdf8?style=for-the-badge" alt="Baixar Portable .exe" />
    </a>
  </p>

  <p>
    <a href="#download-e-instala%C3%A7%C3%A3o">Download</a> •
    <a href="#funcionalidades">Funcionalidades</a> •
    <a href="#modo-online-vs-offline">Online vs Offline</a> •
    <a href="#privacidade-e-seguran%C3%A7a">Privacidade</a> •
    <a href="#como-compilar-a-partir-do-c%C3%B3digo">Compilar</a>
  </p>
</div>

---

## Sobre o Projeto

O **SafeHub** reúne em um único aplicativo desktop para Windows tudo o que você precisa para **limpar, diagnosticar, otimizar, atualizar e preparar computadores após formatação** — de forma **100% local, transparente e sem telemetria**.

Ele foi pensado tanto para **técnicos de informática** (incluindo versão portátil para pendrive em PCs sem internet) quanto para **usuários comuns** que querem manter o computador rápido e saudável sem instalar dezenas de programas separados.

---

## Download e Instalação

Acesse a página de [**Releases do GitHub**](https://github.com/GabrielMs556/SafeHub/releases/latest) e escolha a edição ideal para o seu uso:

| Edição | Indicado para | Auto-Atualização |
| :--- | :--- | :--- |
| **`SafeHub-Setup-1.0.0.exe`** | Instalação padrão no Windows 10/11 (cria atalhos no Menu Iniciar e Área de Trabalho). | **Sim (100% automática)** — avisa quando há nova versão, baixa, reinicia e instala sozinho. |
| **`SafeHub-Portable-1.0.0.exe`** | Uso direto sem instalar (ótimo para levar em **pendrive** e rodar em outros PCs). | Avisa quando há atualização disponível e abre a página da Release para download. |

> [!TIP]
> Para liberar ações administrativas do Windows (`sfc /scannow`, `DISM`, limpeza de cache do Windows Update, controle de serviços e Pontos de Restauração), clique em **Usuário Padrão (Elevar)** no topo direito do aplicativo para reiniciar como **Administrador**.

---

## Funcionalidades

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🧹 Limpeza, Reparo &amp; Segurança</h3>
      <ul>
        <li>Limpeza segura de temporários do Windows/usuário, Prefetch, cache do Windows Update, relatórios de erro/BSOD, miniaturas e shaders (DirectX/NVIDIA/AMD).</li>
        <li>Limpeza de caches de navegadores (preservando senhas e favoritos) e apps (Discord, Steam, Epic, Spotify, VS Code).</li>
        <li>Reparo ao vivo com <code>DISM</code>, <code>sfc /scannow</code>, <code>chkdsk</code> (somente leitura) e <code>ipconfig /flushdns</code>.</li>
        <li>Varredura com Microsoft Defender (Rápida, Completa ou Pasta) + auditoria local de persistência.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🖥️ Hardware, Saúde &amp; Overclock</h3>
      <ul>
        <li>Inventário completo de CPU, Placa-Mãe/BIOS, pentes individuais de RAM e slots, GPUs (com leitura de VRAM acima de 4 GB), SSD/NVMe/HDD, rede, áudio, monitores e bateria.</li>
        <li>Monitoramento de saúde, temperaturas, status SMART de discos e detecção de XMP/Overclock.</li>
        <li>Histórico persistente salvo localmente no PC e exportação do relatório completo em <code>.json</code>.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🧩 Drivers (Online &amp; Offline)</h3>
      <ul>
        <li>Diagnóstico dos drivers instalados atualmente no computador.</li>
        <li><strong>Online:</strong> busca atualizações oficiais pendentes via Windows Update + atalhos diretos para os sites oficiais das marcas detectadas no PC.</li>
        <li><strong>Offline:</strong> instala pacotes <code>.inf</code> e <code>.exe</code> em lote a partir de uma pasta local/pendrive via <code>PnPUtil</code>, com opção de backup e sugestão de Ponto de Restauração.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>📦 Apps, Processos &amp; Instalador em Lote</h3>
      <ul>
        <li>Desinstalador unificado (Win32 + Loja/UWP + Winget) com classificação clara de segurança e remoção forçada.</li>
        <li>Controle agrupado de processos abertos, serviços do Windows com filtro de risco e criação de Pontos de Restauração.</li>
        <li><strong>Instalador em Lote:</strong> detecção automática de apps já instalados, <strong>Kit Pós-Formatação</strong> pronto, criação/edição/exclusão de <strong>Perfis Personalizados</strong>, adição/remoção livre no catálogo e <strong>Analisador de Pasta/Pendrive Offline</strong> que reconhece seus instaladores <code>.exe</code>/<code>.msi</code> automaticamente.</li>
      </ul>
    </td>
  </tr>
</table>

---

## Modo Online vs Offline

Ao abrir o SafeHub, o app verifica a conexão automaticamente e permite escolher entre dois modos (que podem ser alternados a qualquer momento pelo topo da janela):

- **Modo Online:** habilita busca de drivers no Windows Update, atualização de definições do Defender, `DISM /RestoreHealth` online, catálogo **Winget** e verificação automática de atualizações do próprio SafeHub.
- **Modo Offline:** opera 100% localmente sem depender de internet, mantendo limpeza, reparos locais, diagnóstico de hardware, gestão de apps/processos e instalação em lote de drivers e programas guardados em pasta local ou pendrive.

---

## Privacidade e Segurança

- **Zero Telemetria:** nenhum dado de hardware, lista de aplicativos, arquivos ou histórico sai do seu computador. Tudo é armazenado localmente em `safehub-history.json`.
- **Execução Transparente:** o SafeHub utiliza comandos e utilitários nativos do Windows (`DISM`, `SFC`, `PnPUtil`, `Winget`, `WMI/CIM`, `MpCmdRun`) com logs exibidos ao vivo na tela.
- **Atenção e Reversão:** ações sensíveis contam com avisos claros e incentivo à criação de **Pontos de Restauração** antes de alterações de sistema ou drivers.

---

## Como Compilar a partir do Código

Requisitos: **Node.js 18+** no **Windows x64**.

```powershell
# 1. Clonar o repositório
git clone https://github.com/GabrielMs556/SafeHub.git
cd SafeHub

# 2. Instalar dependências
npm install

# 3. Executar em modo desenvolvimento
npm start

# 4. Gerar instalador Setup + versão Portable na pasta dist/
npm run build
```

<details>
<summary><strong>Fluxo de publicação de novas versões (Auto-Update)</strong></summary>

1. Atualize o campo `"version"` em `package.json` (ex.: `1.0.0` → `1.0.1`).
2. Rode `npm run build` para gerar os arquivos atualizados em `dist/`.
3. Crie uma nova **Release** no GitHub com a tag da versão (ex.: `v1.0.1`) e anexe todos os arquivos gerados (`SafeHub-Setup-1.0.1.exe`, `SafeHub-Setup-1.0.1.exe.blockmap`, `SafeHub-Portable-1.0.1.exe` e `latest.yml`).
4. Usuários com a versão `Setup` instalada receberão o aviso automaticamente ao abrir o app.

</details>

---

<div align="center">
  Desenvolvido por <strong>Gabriel Medeiros</strong> • Licença <strong>MIT</strong>
</div>
