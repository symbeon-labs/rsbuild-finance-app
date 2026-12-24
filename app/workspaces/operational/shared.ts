import { getRequiredModuleForSection } from "@/lib/workspace-module-access";
import {
  type ModuleType,
  type NavSection,
  type OrganizationId,
  ORGANIZATION_PRESETS
} from "@/app/types/workspace";

export type OperationalWorkspaceProps = {
  organizationId: string;
  organizationSlug: OrganizationId;
  organizationName: string;
  availableOrganizationSlugs: string[];
  membershipRole: string;
  isPlatformAdministrator?: boolean;
  userEmail: string;
  isDeveloperAuthorized?: boolean;
  userFullName?: string;
  userRoleTitle?: string;
  preferredTheme?: "sand" | "dark";
  holdingOrganizationId?: string | null;
  availableOrganizations?: { id: string; slug: string; name: string }[];
  /** Quando omitido, a tela Omie segue o slug legado do Mundo do Sabor. */
  omieReadOnlyEnabled?: boolean;
};

export const OPERATIONAL_NAV_SECTIONS: NavSection[] = [
  "workspace", "visao-geral", "torre-controle", "relatorios", "acessos", "auditoria", "movimentacoes",
  "operacoes-lote", "importacoes", "ciclo-mensal", "integracao-omie", "conciliacao", "baixas", "canhotos", "pedidos-ha", "precificacao"
];

export function getOperationalModuleForSection(section: NavSection, organizationSlug: OrganizationId): ModuleType | null {
  const required = getRequiredModuleForSection(section);
  if (required) return required;
  // Central abre com a Gestão Bancária marcada — nunca Finanças por padrão.
  if (section === "workspace") return "reconciliation";
  return ORGANIZATION_PRESETS.find((preset) => preset.id === organizationSlug)?.defaultModule ?? null;
}

export function formatOperationalNotice(message: string): string {
  if (message.includes("capability_entitlement_unavailable")) {
    return "Este módulo ainda não está liberado para este ambiente. A administração da RSBUILD pode revisar e autorizar o acesso.";
  }
  if (message.includes("financial_records_unavailable")) {
    return "Não foi possível consultar os registros financeiros agora. Tente novamente em instantes; se o problema continuar, informe a administração.";
  }
  if (message.includes("unauthenticated")) {
    return "Sua sessão precisa ser renovada. Entre novamente para continuar.";
  }
  if (message.includes("forbidden") || message.includes("organization_access_denied")) {
    return "Seu perfil não possui autorização para realizar esta ação neste ambiente.";
  }
  return message;
}
