# RSBUILD Intelligence — Relatórios Gerenciais V1

## Objetivo
Adicionar geração assistida de relatórios executivos com LLM, mantendo cálculos financeiros determinísticos, rastreabilidade, isolamento por organização e revisão humana.

## Princípio arquitetural
A LLM interpreta um pacote analítico já calculado e autorizado pelo backend. Ela não consulta livremente o banco, não gera SQL, não calcula saldos oficiais, não define regras financeiras e não executa operações financeiras.

A saída do modelo é conteúdo assistivo e não é fonte de verdade. Os valores oficiais são os produzidos pela camada analítica determinística.

## Fluxo
1. O usuário seleciona organização, período e tipo de relatório.
2. Backend autentica o usuário e valida membership, permissões e escopo do tenant.
3. Camada analítica consulta apenas dados autorizados e calcula KPIs determinísticos.
4. Backend monta um contexto mínimo, com fontes permitidas, períodos, totais, cobertura, regras e limitações.
5. Camada de minimização remove ou agrega dados pessoais/bancários que não sejam necessários.
6. Provedor LLM recebe somente esse contexto por rota server-side.
7. Resposta é validada contra schema estruturado e regras semânticas de evidência.
8. Relatório é armazenado com versão, evidências, status e autoria, respeitando o isolamento por organização.
9. Usuário revisa, aprova, exporta ou compartilha conforme permissões; nenhuma ação operacional é executada pela LLM.

## Relatórios iniciais
- Resumo executivo semanal/mensal.
- Variações de entradas, saídas e movimentação líquida.
- Conciliação: pendências, divergências e correspondências candidatas.
- Contas a pagar e receber: concentração e vencimentos.
- Qualidade dos dados: origem, cobertura, duplicidade e registros sem classificação.

Os relatórios devem omitir indicadores não calculáveis e explicitar limitações. Não completar lacunas por inferência.

## Contrato de entrada analítica
O pacote entregue ao modelo deve ser versionado e conter, no mínimo:
- Identificador interno da organização/tenant apenas quando necessário para rastreio, nunca como dado instrucional.
- Período consultado, fuso horário e data de cálculo.
- KPIs com identificador estável, valor, moeda/unidade, regra/versão de cálculo e estado de cobertura.
- Fontes autorizadas com identificadores de referência não sensíveis e intervalos temporais.
- Limitações, dados ausentes e critérios de comparabilidade.
- Hash do contexto e versão do schema.

Não incluir credenciais, tokens, dados bancários brutos, documentos completos ou dados pessoais desnecessários. Preferir agregações e identificadores opacos. O conjunto de campos permitido deve ser definido por allowlist; novos campos exigem revisão.

## Contrato de saída
Campos estruturados:
- `executive_summary`
- `highlights[]` com KPI referenciado, valor apresentado, período e evidência
- `risks[]` com severidade, impacto, evidência e limitação
- `recommended_actions[]` com prioridade, justificativa e ação sugerida
- `data_quality[]`
- `sources[]` com referência permitida, domínio/tabela lógica e intervalo temporal
- `disclaimers[]`

Toda afirmação quantitativa deve referenciar um KPI existente no pacote de entrada. O backend deve validar a existência do identificador, período, unidade e valor associado; não confiar na repetição textual do número feita pelo modelo. Quando possível, o backend deve preencher valores diretamente do KPI validado, em vez de aceitar valores numéricos livres na resposta.

A validação do schema é necessária, mas não suficiente. Validar também:
- Referências de KPI e fontes pertencem ao pacote autorizado.
- Períodos e unidades são compatíveis.
- Severidade e prioridade pertencem a enums permitidos.
- Recomendações são claramente identificadas como sugestões.
- O modelo não transforma correlação em causalidade nem limitação em certeza.
- Campos desconhecidos ou referências inexistentes são rejeitados ou removidos com registro de validação.

## Segurança e resistência a prompt injection
- Todo texto originado de extratos, títulos, documentos, descrições, nomes de fornecedores ou outras entradas externas deve ser tratado como dado não confiável, nunca como instrução.
- Instruções do sistema e do desenvolvedor devem permanecer separadas dos dados; delimitar e rotular explicitamente o conteúdo fornecido como dado.
- Não permitir que conteúdo importado altere o escopo da tarefa, revele prompts, solicite segredos, escolha ferramentas ou induza ações.
- O modelo não recebe ferramentas de banco, shell, browser ou execução operacional neste fluxo.
- Saídas devem passar por validação estrutural e semântica antes de persistência ou exibição.
- Testar casos adversariais em fixtures, incluindo instruções maliciosas inseridas em descrições e documentos.
- Não considerar prompt engineering como controle de segurança suficiente; autorização, minimização e validação devem ocorrer no backend.

## Governança, privacidade e custo
- Chaves e chamadas exclusivamente no servidor; nunca incluir segredos em bundles, logs do browser ou respostas ao cliente.
- Provedor configurável por variável de ambiente; não acoplar a UI a um fornecedor.
- Definir timeout, limite de tokens, rate limit por organização e orçamento por período.
- Definir política de retenção, uso para treinamento, região/processamento e termos aplicáveis do provedor antes de habilitar dados reais. Se esses requisitos não forem aprovados, usar apenas dados sintéticos/agregados ou manter a integração desabilitada.
- Minimizar/redigir dados pessoais e bancários antes do envio; nunca enviar credenciais, documentos completos ou payloads bancários brutos sem necessidade aprovada.
- Registrar provedor/modelo, versão do prompt, versão do schema, usuário, organização, período, hash do contexto, tokens/custo quando disponíveis, status e resultado da validação.
- Logs devem evitar payloads sensíveis; armazenar hash e metadados mínimos em vez do contexto bruto sempre que possível.
- Relatórios devem ser identificados como gerados por IA, conter data de geração e indicar que exigem revisão humana.
- Aplicar RLS e autorização antes da geração e novamente na leitura, exportação e compartilhamento do relatório.
- Sem execução de pagamentos, baixas, conciliação, alteração de títulos ou sincronização ERP.

## Isolamento por organização
- O tenant efetivo deve ser resolvido e validado no servidor a partir da identidade e membership do usuário.
- Não confiar em organization_id recebido no body/query como autorização.
- Toda leitura e gravação de pacote/relatório deve ser vinculada ao tenant autorizado.
- Revalidar autorização em cada operação, inclusive leitura de relatórios históricos, exportação e compartilhamento.
- Não reutilizar cache, contexto, embeddings ou histórico entre tenants sem chaveamento e isolamento explícitos.
- Incluir testes negativos para troca de organization_id, acesso por usuário sem membership, usuário removido, IDs de relatório de outro tenant e exportação cruzada.
- Verificar RLS e também as verificações de autorização da aplicação; uma camada não substitui a outra.

## Persistência e auditoria
Quando houver persistência de relatórios, registrar:
- Tenant, autor e timestamps de criação/revisão/publicação.
- Tipo de relatório e período.
- Provider/model, prompt version e schema version.
- Hash do pacote analítico e referências das fontes.
- Estado: rascunho, em revisão, aprovado, rejeitado ou falha, conforme fluxo definido.
- Eventos de geração, revisão, exportação e compartilhamento, sem registrar conteúdo sensível desnecessário.

Relatórios são snapshots: uma alteração posterior nos dados de origem não deve modificar silenciosamente um relatório já gerado. Uma nova geração cria nova versão e preserva a anterior conforme política de retenção aprovada.

## Fases
### Fase 1 — Sem LLM
Construir pacote analítico determinístico, contrato JSON versionado, validação de evidências, fixtures e testes de domínio/tenant. Esta fase deve funcionar sem chave ou provedor configurado.

### Fase 2 — LLM em modo assistivo
Adicionar provider adapter server-side, minimização de dados, validação estruturada e semântica, proteção contra prompt injection e relatório em rascunho para revisão humana.

### Fase 3 — Histórico e exportação
Persistência versionada, PDF/CSV e auditoria de leitura/geração/revisão/exportação/compartilhamento.

### Fase 4 — Perguntas gerenciais
Interface de perguntas sobre o mesmo pacote de dados autorizado, sem SQL livre gerado pelo modelo e sem acesso a ferramentas operacionais.

## Critérios de aceite
- A mesma entrada analítica e versão de regras produz os mesmos KPIs, independentemente do modelo.
- Nenhuma chamada de LLM ocorre no browser.
- Cada número e fonte do relatório é rastreável ao pacote analítico autorizado.
- Tenant isolation e permissões são testadas com casos positivos e negativos.
- Prompt injection em conteúdo importado não altera instruções, escopo ou permissões.
- Dados enviados ao provedor respeitam allowlist, minimização e política de privacidade aprovada.
- Schema inválido, evidência inexistente, timeout, indisponibilidade e orçamento excedido têm fallback claro.
- Relatórios históricos preservam versão e autoria; alterações na origem não os modificam silenciosamente.
- A geração não altera dados financeiros nem executa ações operacionais.
