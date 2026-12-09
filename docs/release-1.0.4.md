# SafeHub 1.0.4

Correção do reinício ao abrir o SafeHub como administrador.

- Corrigido o conflito com o bloqueio de instância única, que podia fechar o app sem reabri-lo após a confirmação do UAC.
- Se a elevação for cancelada ou falhar, a janela atual permanece aberta e o bloqueio é restaurado.
- Evitados pedidos simultâneos de reinício; a confirmação do UAC não tem mais um limite de 30 segundos.
- Mantida a abertura pelo executável original na edição portátil.

## Arquivos da release

- **SafeHub-Setup.exe**: instalador para Windows 10/11 x64.
- **SafeHub-Portable.exe**: edição portátil.
- **latest.yml** e **SafeHub-Setup.exe.blockmap**: necessários para a atualização automática.
- **SHA256SUMS.txt**: verificação opcional da integridade dos downloads.

Validação: 149 testes automatizados aprovados.

Os executáveis não possuem assinatura digital de código. A correção foi verificada por testes automatizados; a confirmação visual do reinício via UAC no computador do usuário permanece necessária.
