# Importação e exportação — plano de homologação

## Objetivo

Comprovar cada fluxo de importação e exportação do RSBUILD Finance App no ambiente de QA, separando inspeção de código, validação técnica e homologação funcional.

## Regras de execução

- Executar somente em organização/laboratório QA autorizado e isolado.
- Não usar operações financeiras reais nem alterar workspaces operacionais de clientes.
- Para arquivos de entrada, utilizar cópias sanitizadas ou fixtures sintéticas.
- Não registrar dados pessoais, documentos, chaves bancárias ou valores reais nas evidências públicas.
- Um fluxo só recebe status **PASS** após executar a operação, confirmar o resultado e verificar a releitura quando houver persistência.

## Matriz de operações

| Módulo | Operação | Entrada/saída esperada | Evidência mínima |
|---|---|---|---|
| Movimentações | Importar CSV | Prévia, validação e persistência após confirmação | Resposta da API, contagem inserida/duplicada e releitura |
| Movimentações | Importar OFX | Prévia, FITID/datas/valores e persistência | Arquivo sintético, resultado do parser e releitura |
| Movimentações | Exportar Excel | XLSX dos registros filtrados | Arquivo reaberto e cabeçalhos/linhas conferidos |
| Movimentações | Exportar CSV ERP | CSV no formato selecionado | Arquivo reaberto, delimitador e colunas conferidos |
| Movimentações | Exportar OFX Omie | OFX normalizado | Arquivo reaberto e estrutura/transações conferidas |
| Importações | Confirmar importação | Persistência no tenant ativo | Contagens e releitura via GET |
| Conciliação | Importar movimentos Omie CSV | Snapshot e movimentos persistidos | Snapshot identificado e releitura |
| Conciliação/Baixas | Importar títulos CSV/XLSX | Mapeamento e persistência após aprovação | Contagens por tipo e releitura |
| Baixas | Sincronizar títulos Omie | Consulta autenticada de títulos | Resposta sem expor credenciais e estado da interface |
| Baixas | Exportar lote | CSV de conferência, sem liquidar títulos | Arquivo reaberto e quantidade de itens conferida |
| Canhotos | Importar CSV | Comprovantes persistidos | Contagem e releitura via GET |
| Canhotos | Exportar relatório | CSV de evidências | Arquivo reaberto e linhas conferidas |
| Pedidos HA | Exportar CSV Omie | CSV de conferência | Arquivo reaberto e colunas conferidas |

## Casos negativos obrigatórios

- Arquivo vazio, formato não suportado e arquivo acima do limite.
- CSV com cabeçalho ausente ou desconhecido.
- Datas, valores e direções inválidas.
- Arquivo com codificação UTF-8/acentuação.
- Duplicatas e reimportação idempotente, quando aplicável.
- Falha HTTP, resposta não JSON e indisponibilidade de configuração ERP.
- Usuário sem permissão de importação/exportação.
- Nenhum registro selecionado ou resultado vazio.
- Falha de releitura após uma gravação: não apresentar sucesso confirmado.

## Alterações desta PR

- Exportação de lote de baixas passa a validar a resposta da configuração ERP, tratar exceções e rejeitar conteúdo vazio.
- Downloads OFX e CSV mantêm a URL temporária até depois do início do download.
- Exportações CSV de baixas, canhotos e pedidos Omie usam UTF-8 com BOM, validam conteúdo não vazio e apresentam falhas de geração sem anunciar sucesso.
- O BOM da exportação de baixas é o caractere U+FEFF, não uma sequência textual escapada.
- Importação de canhotos passa a capturar erros de leitura/parsing, validar resultado vazio e confirmar a releitura antes de anunciar sucesso.
- Texto da tela de canhotos passa a refletir que a API persiste os registros no banco da organização.

## Estado

**Pendente de homologação funcional.** As alterações de código não comprovam, por si só, a execução dos cenários da matriz. Registrar PASS/FAIL/BLOCKED por operação somente após execução no QA.
