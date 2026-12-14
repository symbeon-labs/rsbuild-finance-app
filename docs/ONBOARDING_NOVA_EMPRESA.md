# Onboarding de uma empresa nova

Uma empresa entra como uma linha em `organizations`, com o próprio `organization_id`. Licenças, contas, relacionamentos, marca e credencial Omie nascem vazios. O script não copia o Mundo do Sabor e não roda sozinho.

O slug segue `^[a-z][a-z0-9_]{1,62}$`. A entrada do app aceita qualquer slug nesse formato que tenha membership. A lista fixa `rsbuild`, `hub_acai`, `mundo_sabor` e os dois QA deixa de ser a trava.

## Quem faz o quê

| Passo | Onde vive | Quem executa |
|---|---|---|
| Código de conciliação, DRE, detecção de contraparte e parsers | Repositório, camada global | Deploy de `main`. Vale para toda organização ao mesmo tempo. |
| Criar a organização | `scripts/provision-organization.mjs` | Operador, manualmente, depois do dry-run. |
| Primeiro owner | `scripts/provision-users.mjs` | Operador. O script de organização não envia convite. |
| Módulos (`finance`, `reconciliation`, `logistics`, `audit`) | `organization_capability_licenses` | Platform owner, na holding. Conceder no QA não libera o operacional. |
| Contas, contrapartes, logotipo | Telas do tenant | Admin da empresa. |
| Credencial Omie | `organization_erp_credentials`, em Governança & Identidade → Integrações ERP | Admin da empresa. Cada organização, inclusive o Mundo do Sabor, cadastra a própria credencial. `ERP_CREDENTIALS_ENCRYPTION_KEY` precisa existir na Vercel. Trocar essa chave invalida as credenciais já cifradas; elas precisam ser recadastradas. |
| Variáveis da Vercel e projeto Supabase | Fora deste repositório | Não mudam para abrir uma empresa. O mesmo app e o mesmo banco atendem os workspaces. |

## Simular

```bash
node scripts/provision-organization.mjs \
  --slug nova_empresa \
  --legal-name "Nova Empresa Ltda" \
  --display-name "Nova Empresa"
```

Isso imprime o plano e não abre rede. Slugs reservados (`rsbuild`, `hub_acai`, `mundo_sabor`, `hub_acai_qa`, `mundo_sabor_qa`) são recusados.

## Gravar

Só depois de conferir o host do projeto:

```bash
node scripts/provision-organization.mjs \
  --slug nova_empresa \
  --legal-name "Nova Empresa Ltda" \
  --display-name "Nova Empresa" \
  --apply \
  --confirm-host <host-do-supabase>
```

Exige `NEXT_PUBLIC_SUPABASE_URL` e `SUPABASE_SECRET_KEY`. Se o slug já existe, a linha não é atualizada. Em seguida:

```bash
node scripts/provision-users.mjs owner@empresa.com nova_empresa owner
```

## O que continua específico do Mundo do Sabor

- A consulta Omie, a listagem de títulos e o teste de conexão usam o cofre da organização. Não há `OMIE_APP_KEY` global, nem para o Mundo do Sabor nem para um QA novo. Uma variável `OMIE_APP_KEY_<UUID>` continua exclusiva daquele identificador.
- Presets visuais, logotipos e textos de holding, Hub Açaí e Mundo do Sabor.
- Avaliações de QA ainda presas a `mundo_sabor_qa` e `hub_acai_qa` na rota e na policy. O check `workspace_slug = 'mundo_sabor_qa'` em `qa_evaluations` não foi alterado.
- Amostras carregadas só nos slugs `*_qa` já conhecidos.

Uma empresa nova não herda esses atalhos. A tela Omie dela aparece quando o cofre da própria organização está `configured` ou `verified`.
