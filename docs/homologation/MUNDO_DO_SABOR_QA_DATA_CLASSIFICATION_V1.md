# Mundo do Sabor QA — Classificação e Governança de Amostras Reais

**Status:** Norma de tratamento proposta para revisão  
**Escopo:** ambiente QA do projeto Mundo do Sabor  
**Versão:** 1.0  
**Data:** 2026-11-29

## 1. Correção de classificação

O ambiente Mundo do Sabor QA utiliza **amostras de dados reais**, conforme informação do responsável pelo projeto. Essas amostras não devem ser descritas como dados sintéticos. A existência de controles efetivos sobre essas amostras ainda precisa ser verificada; portanto, neste documento, 'amostra real controlada' designa a classe de tratamento exigida, não uma certificação de que os controles já estão implementados.

Esta classificação corrige descrições anteriores que caracterizavam genericamente os dados do ambiente como sintéticos. A correção de classificação, por si só, não comprova anonimização, autorização jurídica, isolamento técnico ou aprovação funcional.

## 2. Vocabulário obrigatório

| Classe | Definição | Tratamento |
|---|---|---|
| Amostra real controlada | Recorte ou cópia de dados originados de operação real e disponibilizados para QA | Tratar como dado real; acesso restrito, finalidade definida e minimização |
| Dado real anonimizado | Dado real submetido a processo de anonimização cuja eficácia foi avaliada | Não presumir anonimização apenas por mascaramento ou remoção de nomes |
| Dado real pseudonimizado/mascarado | Dado real com identificadores substituídos ou ocultados, mantendo possibilidade de associação ou reidentificação | Continua sujeito a controles de dado real/pessoal |
| Dado sintético | Dado artificial criado para teste, sem correspondência direta com registros reais | Identificar dataset e versão; não misturar silenciosamente com amostras reais |
| Dado operacional | Registro utilizado pela operação corrente do cliente | Não utilizar para testes que possam alterar a operação; não executar mutações reais |

## 3. Requisitos para uso de amostras reais

Antes de executar ou ampliar testes com amostras reais, registrar:

1. **Origem e proveniência:** sistema de origem, responsável pelo fornecimento, data de extração e identificador/versionamento do conjunto.
2. **Autorização e finalidade:** responsável que autorizou o uso, finalidade de QA e escopo permitido. A autorização técnica não substitui validação jurídica/contratual quando aplicável.
3. **Minimização:** utilizar somente campos e registros necessários ao cenário de teste.
4. **Classificação:** registrar se o conjunto contém dados pessoais, financeiros, confidenciais ou identificadores indiretos. Na ausência de avaliação, classificar conservadoramente como potencialmente sensível.
5. **Acesso:** restringir por organização, projeto, ambiente e papel; não presumir que papel institucional concede acesso ao conteúdo.
6. **Segregação:** confirmar que a execução e as credenciais apontam para o ambiente QA autorizado, sem escrita em produção.
7. **Integridade:** preservar hash do artefato de entrada e registrar a versão do conjunto, sem publicar conteúdo ou identificadores sensíveis.
8. **Retenção e descarte:** definir prazo, responsável e procedimento de descarte de cópias e artefatos derivados.
9. **Evidências:** armazenar logs, capturas e relatórios sanitizados; não anexar extratos, documentos ou linhas identificáveis em PRs, issues ou workflows públicos.
10. **Incidentes:** interromper a execução e escalar se houver exposição indevida, mistura de tenants ou escrita fora do ambiente autorizado.

## 4. Limites de execução

- Testes de leitura podem usar amostras reais controladas quando houver autorização e escopo documentados.
- Testes que criem, atualizem, conciliem ou excluam registros devem ocorrer em cópia/tenant QA isolado e descartável, nunca na operação corrente.
- Não executar migrations destrutivas, resets ou rotinas de limpeza em ambiente que contenha amostras reais sem plano explícito, backup/recuperação validado e autorização específica.
- Não copiar amostras reais para Sandbox, desenvolvimento local, ferramentas externas ou serviços de terceiros por padrão. Qualquer transferência exige autorização, minimização e avaliação do destino.
- Fixtures sintéticas continuam úteis para testes unitários e casos extremos; devem ser identificadas como sintéticas e não apresentadas como evidência de comportamento sobre amostras reais.

## 5. Evidência mínima por execução

Cada execução que use amostras reais deve registrar, sem expor o conteúdo:

- environment_id e organização/tenant autorizados;
- data_classification = REAL_CONTROLLED_SAMPLE;
- identificador/versionamento do dataset e hash do artefato de entrada;
- origem e referência da autorização, em local de acesso restrito;
- commit SHA, versão do teste, schema/migration version;
- actor, timestamp, duração e correlation ID;
- operações realizadas (read-only ou mutação em cópia QA);
- checks executados, resultado e referências para evidências sanitizadas;
- confirmação de que nenhum registro operacional foi alterado.

Não registrar conteúdo integral de lançamentos, nomes, documentos, contas, números bancários ou outros identificadores em logs compartilhados.

## 6. Efeito sobre a matriz de homologação

A presença de amostras reais melhora a representatividade potencial dos testes, mas não altera automaticamente o status dos casos A1.4, A1.5, A1.6 e A1.7. Cada caso só pode ser aprovado quando o critério original for exercitado no fluxo correspondente e houver evidência verificável.

Testes unitários com fixtures artificiais permanecem evidência de comportamento do componente isolado. Eles não devem ser descritos como execução integrada com amostras reais.

## 7. Aplicação a novos laboratórios

Todo novo laboratório RSBUILD deve declarar no onboarding:

- classe de dados permitida;
- proveniência e autorização;
- política de minimização e retenção;
- se os testes são somente leitura ou podem mutar cópia isolada;
- limites de transferência entre QA, Sandbox, desenvolvimento e produção;
- padrão de sanitização das evidências.

O laboratório não pode ser marcado como pronto para homologação enquanto a classificação e os limites de uso dos dados não estiverem documentados.

## 8. Divergência com a especificação histórica

A migration `supabase/migrations/20261116230315_sandbox_validation_foundation.sql` contém o comentário `synthetic-only financial checks` e descreve fixtures sintéticas para alguns casos bancários. Isso documenta a intenção original daquele catálogo/harness, mas não descreve corretamente a origem das amostras atualmente presentes no ambiente Mundo do Sabor QA. A migration não deve ser interpretada como prova de que o conteúdo atual do QA é sintético. A divergência entre a classificação do ambiente e a documentação histórica deve ser resolvida em revisão própria, preservando o histórico e sem alterar migrations aplicadas de forma retroativa.

## 9. Pendências de comprovação do Mundo do Sabor QA

Este documento registra a classificação informada pelo responsável do projeto. Não afirma que os seguintes pontos já foram tecnicamente verificados:

- origem exata e data de extração das amostras;
- presença/ausência de dados pessoais ou financeiros identificáveis;
- autorização e base contratual para cada uso;
- eficácia de mascaramento/anonimização, se existente;
- isolamento efetivo de escrita em relação à operação;
- política de retenção e descarte;
- inventário dos serviços que recebem cópias ou artefatos derivados.

Esses itens devem permanecer como **PENDENTES DE VERIFICAÇÃO**, e não como controles aprovados.
