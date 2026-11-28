# Homologação — Operações em Lote e fila de revisão DRE

## Escopo desta entrega

Esta alteração fecha duas lacunas de fluxo identificadas em QA:
- O encaminhamento do Centro de Operações em Lote para a mesa de conciliação deve preservar a seleção e informar o que foi recebido, concluído ou não pôde ser carregado.
- A fila de revisão da DRE deve manter seus campos de decisão legíveis e utilizáveis, mesmo quando a tabela excede a largura disponível.

## Operações em Lote

### Comportamento implementado
1. Ao solicitar a abertura da conciliação, a seleção é deduplicada e armazenada em sessionStorage, vinculada ao organizationId.
2. A seleção é recuperada ao montar o workspace, permitindo sobreviver a uma recarga da página na mesma sessão do navegador.
3. A mesa aguarda o carregamento do ledger da organização antes de consumir os IDs e procura somente os registros ainda pendentes.
4. O usuário recebe indicação explícita do total recebido, itens aguardando revisão, itens concluídos e itens já conciliados/indisponíveis.
5. Cada decisão continua individual, com justificativa e validação das alçadas já existentes. Não há confirmação automática de sugestões.
6. Depois que a mesa consome a seleção, a chave temporária é removida para evitar reprocessamento ao voltar à tela.

A mesa de conciliação consulta o conjunto completo de registros da organização, sem herdar o filtro de período usado em outras telas. Isso evita que itens selecionados no Centro de Operações desapareçam por estarem fora do período ativo.

### Limites
- A seleção temporária não é um job persistente no servidor.
- Não há execução automática, confirmação em massa, retry de gravação ou retomada entre dispositivos.
- O estado conciliado continua dependendo das rotas e da trilha de auditoria já existentes.
- Sugestões do motor não são tratadas como autorização.

## Fila de revisão DRE
- Mantém os dados e a lógica de classificação da PR #171.
- Garante largura mínima aos controles de rubrica, unidade e justificativa.
- Mantém a tabela dentro de uma região com rolagem horizontal explícita, sem comprimir os campos de decisão.
- Não cria rateios nem classifica registros automaticamente.

## Roteiro de homologação — Mundo do Sabor QA

### Operações em Lote
- [ ] Abrir Centro de Operações em Lote e selecionar registros pendentes de contas diferentes.
- [ ] Acionar Abrir Conciliação e confirmar que a mesa abre na aba de pendentes.
- [ ] Confirmar que todos os IDs selecionados aparecem, mesmo quando fora do período ativo.
- [ ] Recarregar a página antes de consumir a seleção e confirmar recuperação na mesma sessão.
- [ ] Confirmar que itens já conciliados/indisponíveis são contabilizados como não pendentes, sem erro silencioso.
- [ ] Conciliar manualmente um item com par Omie exato e justificativa.
- [ ] Confirmar que o próximo item da fila é selecionado e o progresso é atualizado.
- [ ] Testar divergência sem alçada e confirmar bloqueio.
- [ ] Testar divergência com perfil autorizado em QA e confirmar justificativa obrigatória.
- [ ] Sair e retornar à tela para confirmar que a seleção consumida não reaparece.

### DRE
- [ ] Conferir valor, natureza, origem, rubrica, unidade, justificativa e ação.
- [ ] Testar rolagem horizontal em desktop e viewport estreito.
- [ ] Confirmar que os campos não ficam comprimidos ou sobrepostos.
- [ ] Salvar uma classificação de teste apenas com aprovação explícita do responsável financeiro.
- [ ] Confirmar que rateios sem fonte documental permanecem sem preenchimento.

## Segurança e dados

Esta implementação não executa conciliações, não salva classificações, não altera registros financeiros, não cria migrations e não altera RLS ou memberships. Toda homologação financeira deve ocorrer no tenant QA e com aprovação humana explícita.