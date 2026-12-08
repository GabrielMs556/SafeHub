# SafeHub 1.0.3

Melhorias de segurança, análise de arquivos e manutenção do Windows.

- ClamAV integrado para verificação sob demanda, importação de definições offline, fila de arquivos, resultados individuais e exceções por hash.
- Área de arrastar arquivos com destaque visual e receptor separado para uso com o SafeHub elevado.
- Notificações ao concluir tarefas e resultados mais claros, incluindo limitações e cancelamentos.
- Avaliação mais cautelosa de aplicativos, processos, serviços e estado dos antivírus.
- Tema claro/escuro, carregamento com fundo desfocado e melhorias na abertura e na consulta de atualizações.
- Planos de energia identificados pelo Windows, telemetria corrigida e monitoramento mais responsivo.
- Correções em drivers, instaladores, filas, históricos, backups e tarefas agendadas.
- Electron atualizado e dependências com zero alertas na auditoria realizada para esta publicação.

## Mudanças de comportamento

- Tarefas agendadas usam permissões padrão. Reparos administrativos devem ser iniciados no SafeHub elevado. Ressincronize rotinas antigas em Manutenção Programada para aplicar essa mudança.
- Ao importar um backup, as rotinas ficam desativadas até você ativá-las.
- Os resultados do antivírus indicam o que foi analisado e suas limitações; ausência de detecção não garante ausência de ameaças.

## Downloads

- **SafeHub-Setup.exe**: instalador para Windows 10/11 x64.
- **SafeHub-Portable.exe**: edição portátil para PC ou pendrive.
- **SHA256SUMS.txt**: hashes dos arquivos distribuídos.
- **latest.yml** e **SafeHub-Setup.exe.blockmap**: arquivos usados pela atualização automática.

Validação automatizada: 144 testes aprovados e empacotamento de teste concluído. Testes manuais completos em todos os cenários de Windows 10/11 ainda não foram concluídos; veja o relatório de revisão no código-fonte.

Os executáveis desta publicação não possuem assinatura de código digital.
