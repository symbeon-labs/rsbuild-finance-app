import { isCanonicalOrganizationSlug } from "./organization-slug";

/** Empresas já em produção ou homologação. O script não as recria nem altera. */
export const RESERVED_ORGANIZATION_SLUGS = [
  "rsbuild",
  "hub_acai",
  "mundo_sabor",
  "hub_acai_qa",
  "mundo_sabor_qa"
] as const;

export type ProvisionActor = "script" | "platform-owner" | "tenant-admin" | "operator";

export interface ProvisionStep {
  id: string;
  actor: ProvisionActor;
  title: string;
  detail: string;
}

export type OrganizationExecutionEnvironment = "production" | "qa" | "sandbox";

export interface OrganizationProvisionInput {
  slug: string;
  environment?: OrganizationExecutionEnvironment;
  legalName: string;
  displayName: string;
  ownerEmail?: string;
}

export type OrganizationProvisionPlan =
  | { ok: true; slug: string; environment: OrganizationExecutionEnvironment; legalName: string; displayName: string; ownerEmail: string | null; steps: ProvisionStep[] }
  | { ok: false; error: string };

function clean(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

export function buildOrganizationProvisionPlan(input: OrganizationProvisionInput): OrganizationProvisionPlan {
  const slug = input.slug.trim().toLowerCase();
  const legalName = clean(input.legalName);
  const displayName = clean(input.displayName);
  const ownerEmail = input.ownerEmail?.trim().toLowerCase() || null;
  const environment = input.environment ?? "production";

  if (!["production", "qa", "sandbox"].includes(environment)) {
    return { ok: false, error: "O ambiente precisa ser production, qa ou sandbox." };
  }
  if (!isCanonicalOrganizationSlug(slug)) {
    return { ok: false, error: "O slug precisa começar com letra e usar só minúsculas, números e underscore (2 a 63 caracteres)." };
  }
  if ((RESERVED_ORGANIZATION_SLUGS as readonly string[]).includes(slug)) {
    return { ok: false, error: `O slug ${slug} já pertence a um workspace existente. Este script não altera Mundo do Sabor, Hub Açaí nem a holding.` };
  }
  if (legalName.length < 2 || legalName.length > 180 || displayName.length < 2 || displayName.length > 120) {
    return { ok: false, error: "Informe a razão social e o nome de exibição." };
  }
  if (ownerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) {
    return { ok: false, error: "O e-mail do owner não é válido." };
  }

  const steps: ProvisionStep[] = [
    {
      id: "organization",
      actor: "script",
      title: "Criar a organização se o slug ainda não existir",
      detail: `Com --apply, insere legal_name, display_name, slug, execution_environment (${environment}) e status active. Se o slug já existe, não atualiza a linha.`
    },
    {
      id: "owner",
      actor: "operator",
      title: "Vincular o primeiro owner",
      detail: ownerEmail
        ? `Depois, rode scripts/provision-users.mjs ${ownerEmail} ${slug} owner. Este script não envia convite.`
        : "Informe o e-mail e rode scripts/provision-users.mjs <email> <slug> owner."
    },
    {
      id: "licenses",
      actor: "platform-owner",
      title: "Conceder módulos na holding",
      detail: "Licença de QA não vale para o operacional. Conceda finance, reconciliation, logistics e audit no ambiente certo, pela tela de capacidades."
    },
    {
      id: "reference-data",
      actor: "tenant-admin",
      title: "Cadastrar contas, relacionamentos e marca",
      detail: "Contas bancárias, contrapartes e logotipo nascem vazios. Não copie o cadastro do Mundo do Sabor."
    },
    {
      id: "omie",
      actor: "tenant-admin",
      title: "Gravar a credencial Omie no cofre da organização",
      detail: "Cadastre a credencial em Governança & Identidade → Integrações ERP. A consulta só lê organization_erp_credentials. Não há chave global, nem para o Mundo do Sabor. ERP_CREDENTIALS_ENCRYPTION_KEY precisa existir na Vercel; trocá-la exige recadastrar as credenciais já cifradas."
    },
    {
      id: "diff",
      actor: "operator",
      title: "Quando existir o par QA, comparar sem gravar",
      detail: "Rode scripts/diff-qa-operacional.sql. O resultado mostra divergência. Não promove lançamentos nem segredos."
    }
  ];

  return { ok: true, slug, environment, legalName, displayName, ownerEmail, steps };
}
