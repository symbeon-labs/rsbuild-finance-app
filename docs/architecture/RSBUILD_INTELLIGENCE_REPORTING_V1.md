# RSBUILD Intelligence — Relatórios Gerenciais V1

## Objetivo
Adicionar geração assistida de relatórios executivos com LLM, mantendo cálculos financeiros determinísticos, rastreabilidade e revisão humana.

## Princípio arquitetural
A LLM interpreta um pacote analítico já calculado pelo backend. Ela não consulta livremente o banco, não calcula saldos oficiais e não executa operações financeiras.

## Fluxo
1. O usuário seleciona organização, período e tipo de relatório.
2. Backend valida membership, permissões e escopo do tenant.
3. Camada analítica consulta dados autorizados e calcula KPIs determinísticos.
4. O backend monta um contexto mínimo, com fontes, períodos, totais, cobertura e limitações.
5. Provedor LLM recebe apenas esse contexto por rota server-side.
6. Resposta é validada contra schema estruturado.
7. Relatório é armazenado com versão, evidências, status e autoria.
8. Usuário revisa, exporta ou compartilha; nenhuma ação operacional é executada pela LLM.

## Relatórios iniciais
- Resumo executivo semanal/mensal.
- Variações de entradas, saídas e saldo.
- Conciliação: pendências, divergências e correspondências candidatas.
- Contas a pagar e receber: concentração e vencimentos.
- Qualidade dos dados: origem, cobertura, duplicidade e registros sem classificação.

## Contrato de saída
Campos estruturados:
- `executive_summary`
- `highlights[]` com métrica, valor, período e evidência
- `risks[]` com severidade, impacto, evidência e limitação
- `recommended_actions[]` com prioridade, justificativa e ação sugerida
- `data_quality[]`
- `sources[]` com tabela, referência e intervalo temporal
- `disclaimers[]`

Toda afirmação quantitativa deve referenciar um KPI calculado. Se o contexto for insuficiente, o modelo deve declarar insuficiência e não completar lacunas por inferência.

## Governança, segurança e custo
- Chaves e chamadas exclusivamente no servidor.
- Provedor configurável por variável de ambiente; não acoplar a UI a um fornecedor.
- Limite de tokens, timeout, rate limit por organização e orçamento por período.
- Redação/minimização de dados pessoais e bancários antes do envio ao provedor.
- Nunca enviar credenciais, dados completos de documentos ou payloads bancários brutos sem necessidade.
- Registrar provedor/modelo, versão do prompt, usuário, organização, período, hash do contexto, tokens/custo quando disponíveis e resultado.
- RLS e autorização verificadas antes da geração e na leitura do relatório.
- Relatórios marcados como gerados por IA e sujeitos à revisão humana.
- Sem execução de pagamentos, baixas, conciliação ou sincronização ERP.

## Fases
### Fase 1 — Sem LLM
Construir pacote analítico determinístico e contrato JSON, com fixtures e testes.
### Fase 2 — LLM em modo assistivo
Adicionar provider adapter server-side, validação estruturada e relatório rascunho.
### Fase 3 — Histórico e exportação
Persistência versionada, PDF/CSV e auditoria de leitura/geração/exportação.
### Fase 4 — Perguntas gerenciais
Interface de perguntas sobre o mesmo pacote de dados autorizado, sem SQL livre gerado pelo modelo.

## Critérios de aceite
- A mesma entrada analítica produz os mesmos KPIs, independentemente do modelo.
- Nenhuma chamada de LLM ocorre no browser.
- Cada número do relatório é rastreável ao pacote analítico.
- Tenant isolation e permissões são testadas.
- Erros, timeout, indisponibilidade e orçamento excedido têm fallback claro.
- A geração não altera dados financeiros nem executa ações.
