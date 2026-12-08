# Revisão para SafeHub 1.0.3

Data: 08/12/2026. Revisão do código, testes automatizados e teste isolado do runtime. Após resolver os alertas, a publicação da 1.0.3 foi autorizada pelo mantenedor; versão e notas foram preparadas. As validações manuais abaixo continuam pendentes e estão informadas nas notas da versão.

## Correções feitas nesta revisão

| Área | Problema encontrado | Correção |
| --- | --- | --- |
| Electron | Runtime 35 antigo, com alertas na auditoria | Atualização para 45.6.1 e atualização compatível do lockfile. |
| Interface privilegiada | Sandbox desativado, validação de origem em apenas alguns IPCs | Sandbox ativo, todos os handlers passam pela validação da janela, frame principal e URL local; navegação e novas janelas bloqueadas; permissões web negadas. |
| Execução simultânea | Instalações/desinstalações podiam substituir o cancelamento de outra tarefa; falhas deixavam o slot ocupado | Reserva central antes de qualquer operação assíncrona, liberação em finally e limpeza do cancelamento. Instância única do app. |
| Serviços | Nome com curinga podia corresponder a vários serviços | Controle exige nome específico, sem curingas ou caracteres de controle. |
| Pesquisa WinGet | Texto em aspas duplas permitia expansão de expressões PowerShell | Argumento literal com escape de aspas simples e limite de tamanho; falhas de consulta são informadas. |
| Instaladores offline | JSON de um único instalador tratado como array; extensão enviada pela interface era aceita | Normalização do resultado único; extensão real e arquivo regular validados antes de executar. |
| Drivers | Falhas/parcial de Windows Update podiam resultar em código 0; EXE destacado indicava sucesso antes de terminar | Validação de resultados de download/instalação e espera pelo instalador EXE. MSI usa /norestart. |
| Filas de apps/drivers | Sucesso do último item escondia erro anterior | Preservação do código de erro da fila. Códigos 3010/1641 recebem mensagem de reinicialização necessária. |
| Recuperação | Reinício usava fechamento forçado, com risco a trabalho não salvo | Removido /f e espera temporizada que implicava fechamento forçado; pedido de reinício imediato sujeito às proteções do Windows, após confirmação já existente. |
| Ferramentas do Windows | spawn sem tratar erro podia derrubar o processo principal quando a ferramenta não existisse | Helper de abertura trata erro e só informa abertura após evento spawn. |
| Resultados PowerShell | JSON válido podia esconder código de saída não zero | Resultado não zero é rejeitado antes de interpretar JSON. Criação de usuário exige confirmação do resultado. |
| Agendamento | API inexistente para snapshot de saúde, exceção descartada; runner marcava reparos/Defender como sucesso após falhas | API e formato corretos, registro de erro; runner verifica retornos e disponibilidade do Defender; interface apresenta avisos. |
| Agendamento elevado | Script em diretório de dados gravável pelo usuário usado com tarefa HIGHEST | Tarefas novas/ressincronizadas usam LIMITED. Reparos administrativos devem ser iniciados no SafeHub elevado. IDs de rotinas são validados antes de salvar e criar tarefas. |
| Histórico/backup | Formatos de registros inválidos derrubavam operações; gravação direta podia truncar dados; importação reativava tarefas | Normalização dos registros, gravação em temporário seguida de rename, falhas de escrita informadas; backups SafeHub importados mantêm rotinas desativadas. Falhas de sincronização não são descartadas. |
| Limpeza | Mensagem de sucesso mesmo quando parte das etapas falhava | Notificação e toast indicam resultado parcial. Proteções de idade, caminhos e links existentes foram mantidas. |
| Telemetria | Atualização lenta de sensores bloqueava CPU/RAM após a coleta inicial | Atualização de sensores em segundo plano com cache e timestamp; saída de aba encerra o monitoramento. |
| Atualizador | Instalação podia ser solicitada sem estado downloaded | Instalação condicionada a download concluído, versão instalada e formato não portátil. |

## Cobertura e limites da revisão

- Módulos examinados: visão geral, inventário/exportação, limpeza, reparos, Defender/auditoria, ClamAV, exceções, lotes e cancelamento, receptor de arquivos, usuários/recuperação, processos/serviços, planos de energia, drivers, apps/desinstalação, instalador, agendador, histórico/backup, tema/abertura e atualizador.
- Os testes usam mocks, arquivos temporários inofensivos e análise sintática de scripts. Não foram feitas limpezas reais, alterações de usuários/serviços/planos, instalações de drivers/apps ou varreduras reais no computador.
- Teste isolado com Electron 45.6.1 confirmou preload no sandbox, ponte de arquivos disponível e ausência de Node no contexto da página. Isso não substitui testes do aplicativo empacotado.
- Validação após as correções das dependências: 144 testes automatizados aprovados. Inclui regressões do glob em caminhos com chaves, escape literal do minimatch, limpeza de temporários com a API antiga, criação de ASAR com exclusões e criação/extração de TAR. Scripts PowerShell revisados passam pelo parser sem executar manutenção.
- Dependências de produção: `npm audit --omit=dev` sem alertas na consulta desta revisão. O Electron é devDependency no npm, mas compõe o aplicativo distribuído: foi atualizado e testado separadamente.
- **Alertas de dependências resolvidos:** auditoria completa e árvore npm válidas, com zero alertas na consulta de 08/12/2026. O resultado está em [dependency-audit.json](dependency-audit.json). Não foi usado `audit fix --force`.
- Overrides explícitos: @electron/asar 4.3.4, glob 14.0.6, minimatch 11.0.12 para consumidores de versões >=7, tar 8.1.5. A preparação exige Node >=22.12.0. O pacote antigo temp usa um adaptador local de callback para rimraf 6.1.4; ele remove somente caminhos literais, sem expandir curingas. O adaptador é de desenvolvimento e não integra as dependências de produção. Manter os overrides até que os empacotadores adotem as versões corrigidas e repetir os testes ao removê-los.
- Build de teste `--win --dir --publish never` concluído em `dist/revisao-dependencias/win-unpacked`, com edição/assinatura do executável desativada apenas para esse teste. ASAR, arquivos externos do receptor, mecanismo ClamAV e código-fonte correspondente foram conferidos. O script de preparação importa explicitamente os módulos Utility/Archive do PowerShell para funcionar também no processo iniciado pelo builder.
- Comandos externos cadastrados, incluindo `irm ... | iex`, executam conteúdo de terceiros que pode mudar. A confirmação e o UAC continuam presentes; o conteúdo remoto não foi executado nem auditado nesta revisão. Não há garantia de segurança desses scripts.

## Pendências antes de liberar a 1.0.3

1. Auditoria de dependências e pacote descompactado: concluídos. Repetir a auditoria imediatamente antes da publicação, pois os avisos e versões disponíveis podem mudar.
2. Gerar NSIS e portátil em ambiente de teste, verificar integridade, licenças/recursos ClamAV e política de assinatura do executável. Não publicar automaticamente.
3. Testar em Windows 10 e 11, usuário padrão e administrador: instalação, abertura/tema, elevação/cancelamento UAC, atualização real entre versões e notificações.
4. Testar drag-and-drop com Explorer padrão e SafeHub elevado: rolar, cancelar, fechar resultados, iniciar outra análise, múltiplos arquivos e troca de aba. O smoke do Electron não prova o gesto real do Explorer.
5. Em ambiente descartável, conferir limpeza de arquivos em uso/links, recusa de processos/serviços críticos, erros e cancelamentos no meio de filas, reinicialização necessária e ferramentas ausentes.
6. ClamAV/Defender: testes controlados de detecção, arquivo limpo, base ausente/antiga/offline, pacote criptografado/grande, leitura negada e exceção por hash que muda. Confirmar resultados e notificações por arquivo.
7. Ressincronizar agendamentos antigos para substituir tarefas HIGHEST já existentes; a revisão de código não alterou tarefas instaladas neste PC. Conferir registro de falhas sob permissões padrão e importação de backup sem execução automática.

## Como reproduzir

`npm.cmd test` executa a suíte automatizada. `npm.cmd run test:electron` executa a janela oculta isolada; a variável ELECTRON_RUN_AS_NODE não pode estar definida para esse teste. O teste de Electron não registra IPCs de manutenção nem carrega dados do usuário.

Referências: [segurança no Electron](https://www.electronjs.org/docs/latest/tutorial/security), [política de versões](https://www.electronjs.org/docs/latest/tutorial/electron-timelines), [powercfg](https://learn.microsoft.com/en-us/windows-hardware/design/device-experiences/powercfg-command-line-options).

**Situação: revisão de código e verificações automatizadas concluídas; publicação autorizada pelo mantenedor, com as limitações de validação de campo explicitadas nas notas.**
