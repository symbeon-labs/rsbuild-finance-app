# Proposta: ambiente de homologação separado da produção

Este documento **não implementa** a separação. QA continua, hoje, como organizações dentro do mesmo projeto Supabase e do mesmo deploy Vercel da produção (`mundo_sabor_qa`, `hub_acai_qa`). Gravar nesses tenants grava dado real. A mudança de infraestrutura fica para uma decisão explícita do time.

## Problema

- Um único projeto Vercel (`rsbuild-finance-app`) atende operação e homologação.
- Os tenants de QA compartilham o banco de produção. Por isso os ambientes de teste ficam vazios ou, se forem usados, contaminam dado operacional.
- Sem dados sintéticos estáveis, gráfico, tabela e conciliação não têm como ser homologados com segurança.

## Proposta

1. Criar um **projeto Supabase de staging** (ou uma branch de banco isolada, se o plano permitir cópia sem apontar para produção).
2. Apontar um projeto Vercel de preview/staging só para esse banco. Produção não recebe as variáveis desse projeto.
3. Semear apenas com a biblioteca sintética já versionada:
   - `docs/qa/library/*.csv`
   - `docs/qa/fixtures/finance-import-synthetic.csv`
   - `public/templates/CANHOTOS_HOMOLOGACAO_MUNDO_DO_SABOR.csv`
4. Não copiar extratos, títulos ou cadastros reais de Mundo do Sabor ou Hub Açaí.
5. Mostrar uma **faixa de ambiente** fixa (`Homologação` / `Produção`) lida de `NEXT_PUBLIC_APP_ENV`, definida no projeto Vercel correspondente. A faixa não depende de slug de organização.

## O que não fazer nesta etapa

- Não criar o projeto Supabase daqui.
- Não alterar variáveis da Vercel, migrations aplicadas em produção, nem dados dos tenants QA atuais.
- Não tratar organização QA dentro de produção como se fosse staging.

## Critério para a próxima implementação

A faixa de ambiente só entra no produto quando `NEXT_PUBLIC_APP_ENV` existir de verdade nos dois projetos. Até lá, uma faixa “QA” baseada no slug continuaria mentindo: o dado segue no banco de produção.
