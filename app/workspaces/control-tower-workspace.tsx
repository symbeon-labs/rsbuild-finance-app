"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { signOut } from "@/app/auth/actions";
import {
  type ModuleType,
  type NavSection,
  type EnabledModulesConfig,
  type OrganizationId,
  ORGANIZATION_PRESETS
} from "@/app/types/workspace";
import { MemberRole } from "@/lib/permissions";
import { applyBrandColor } from "@/app/lib/brand-color";
import { Sidebar } from "@/app/components/shell/sidebar";
import { Topbar } from "@/app/components/shell/topbar";
import { WorkspaceIdentityHeader } from "@/app/components/shell/workspace-identity-header";
import { WorkspaceModal } from "@/app/components/shell/workspace-modal";
import { DevZonePanel } from "@/app/components/dev/dev-zone-panel";
import { AuditTrailView } from "@/app/components/admin/audit-trail-view";
import { AccessDirectoryView } from "@/app/components/admin/access-directory-view";
import { OrganizationAdminPanel } from "@/app/components/admin/organization-admin-panel";
import { SandboxView } from "@/app/components/admin/sandbox-view";
import { AgentsGovernanceView } from "@/app/components/admin/agents-governance-view";
import { AgentsInstitutionalView } from "@/app/components/admin/agents-institutional-view";
import { ControlledAgentIntegrationsPanel } from "@/app/components/admin/controlled-agent-integrations-panel";
import { IntelligenceGovernancePanel } from "@/app/components/admin/intelligence-governance-panel";
import { ProjectPortfolioView } from "@/app/components/projects/project-portfolio-view";
import { LeadInboxView } from "@/app/components/admin/lead-inbox-view";
import { HoldingOverviewCockpit } from "@/app/components/executive/holding-overview-cockpit";
import { HoldingWorkspaceManagementView, type HoldingWorkspaceOrganization } from "@/app/components/executive/holding-workspace-management-view";
import { ProductTourModal } from "@/app/components/shell/product-tour-modal";
import { AIPetButton } from "@/app/components/ai/ai-pet-button";
import { FeedbackModal } from "@/app/components/feedback/feedback-modal";
import { SuggestionRewardsBadge } from "@/app/components/feedback/suggestion-rewards-badge";
import { FeedbackAdminPanel } from "@/app/components/feedback/feedback-admin-panel";
import { PetNotificationsAdmin } from "@/app/components/ai/pet-notifications-admin";
import { RubiCommandCenter } from "@/app/components/ai/rubi-command-center";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { rubiExpressionFromChain, rubiPanelAttention, type RubiPanelStatus } from "@/lib/rubi-panel-status";
import { buildReasoningChain, type ReasoningChain } from "@/lib/rubi-reasoning-chain";
import { deriveChildren } from "@/lib/agent-layer";

type ControlTowerWorkspaceProps = {
  organizationId: string;
  organizationSlug: OrganizationId;
  organizationName: string;
  availableOrganizationSlugs: string[];
  availableOrganizations: HoldingWorkspaceOrganization[];
  availableSandboxOrganizations: HoldingWorkspaceOrganization[];
  membershipRole: string;
  isPlatformAdministrator?: boolean;
  userEmail: string;
  isDeveloperAuthorized?: boolean;
  canAccessSandbox?: boolean;
  userFullName?: string;
  userRoleTitle?: string;
  preferredTheme?: "sand" | "dark";
};

export default function ControlTowerWorkspace({
  organizationId,
  organizationSlug,
  organizationName,
  availableOrganizationSlugs,
  availableOrganizations,
  availableSandboxOrganizations,
  membershipRole,
  isPlatformAdministrator = false,
  userEmail,
  isDeveloperAuthorized = false,
  canAccessSandbox = false,
  userFullName,
  userRoleTitle,
  preferredTheme
}: ControlTowerWorkspaceProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [, startSignOutTransition] = useTransition();
  const isMasterIdentity = isPlatformAdministrator && userEmail.trim().toLowerCase() === "neo.sh1w4@gmail.com";
  const isProjectCollaborator = organizationSlug === "rsbuild" && membershipRole === "operator" && !isPlatformAdministrator;

  const canViewProjectPortfolio = isPlatformAdministrator || isProjectCollaborator;


  const urlTab = searchParams.get("tab") as NavSection | null;
  const initialSection: NavSection = isProjectCollaborator
    ? "projetos"
    : urlTab && ["workspace", "visao-geral", "projetos", "mensagens", "auditoria", "acessos", "agentes", "sandbox", "feedback", "notificacoes"].includes(urlTab)
      ? ((urlTab === "auditoria" || urlTab === "acessos") && !isMasterIdentity ? "workspace" : urlTab)
      : "workspace";

  function getModuleForSection(_s: NavSection): ModuleType {
    return "audit";
  }

  const [section, setSection] = useState<NavSection>(initialSection);
  const [activeModule, setActiveModule] = useState<ModuleType>("audit");

  function navigateTo(nextSection: NavSection) {
    // Na RSBUILD a Torre de Controle operacional não existe — governança
    // de agentes e auditoria assumiram esse papel
    const restrictedTarget = (nextSection === "auditoria" || nextSection === "acessos") && !isMasterIdentity;
    const target = isProjectCollaborator ? "projetos" : restrictedTarget ? "workspace" : nextSection === "torre-controle" ? "agentes" : nextSection;
    setSection(target);
    if (target !== "visao-geral") {
      setActiveModule(getModuleForSection(target));
    }
    router.push(`/?organizationId=${encodeURIComponent(organizationId)}&tab=${target}`, { scroll: false });
  }

  const [notice, setNotice] = useState("");
  const clientOrganizations = availableOrganizations.filter((org) => org.slug !== "rsbuild");
  const qaCount = clientOrganizations.filter((org) => org.slug.endsWith("_qa")).length;
  const operationalCount = clientOrganizations.length - qaCount;
  const [rubiPanelStatus, setRubiPanelStatus] = useState<RubiPanelStatus>({ unreadNotifications: null, pendingProposals: null });
  useEffect(() => {
    if (isProjectCollaborator) return;
    let cancelled = false;
    (async () => {
      try {
        const supabase = createSupabaseBrowserClient();
        const { data: { user } } = await supabase.auth.getUser();
        const [notif, proposals] = await Promise.all([
          user ? supabase.from("pet_notifications").select("id", { count: "exact", head: true }).eq("organization_id", organizationId).eq("user_id", user.id).eq("is_read", false) : Promise.resolve({ count: null, error: null }),
          supabase.from("agent_action_proposals").select("id", { count: "exact", head: true }).eq("status", "pending")
        ]);
        if (!cancelled) setRubiPanelStatus({
          unreadNotifications: notif.error ? null : notif.count ?? null,
          pendingProposals: proposals.error ? null : proposals.count ?? null
        });
      } catch { /* estado honesto: sem contagem inventada */ }
    })();
    return () => { cancelled = true; };
  }, [organizationId, isProjectCollaborator, section]);
  // Estado real da mãe para a cadeia de raciocínio: mesma fonte da Central
  // de Neurônios (/api/agents), sem inventar contagem. Sem leitura, a
  // cadeia some e a linha diz só o que a sessão enxerga.
  const [motherChain, setMotherChain] = useState<ReasoningChain | null>(null);
  const [motherPending, setMotherPending] = useState<number | null>(null);
  const [motherDecision, setMotherDecision] = useState<{ action: string | null; confidence: number | null } | null>(null);
  useEffect(() => {
    if (isProjectCollaborator || !isPlatformAdministrator || section !== "workspace") return;
    let cancelled = false;
    (async () => {
      try {
        const [agentsRes, credRes] = await Promise.all([
          fetch("/api/agents", { cache: "no-store" }),
          fetch("/api/agents/api-credentials", { cache: "no-store" })
        ]);
        if (!agentsRes.ok) return;
        const data = await agentsRes.json();
        const credentials = credRes.ok ? (await credRes.json()).credentials ?? [] : [];
        const pending = (data.proposals ?? []).filter((proposal: { status: string }) => proposal.status === "pending").length;
        const children = deriveChildren({
          organizations: data.organizations ?? [],
          grants: data.grants ?? [],
          proposals: data.proposals ?? [],
          credentials
        });
        if (cancelled) return;
        setMotherPending(pending);
        setMotherDecision({
          action: data.motherWake?.decisionAction ?? null,
          confidence: data.motherWake?.decisionConfidence ?? null
        });
        setMotherChain(buildReasoningChain({
          lastWakeAt: data.motherWake?.lastWakeAt ?? null,
          lastOutcome: data.motherWake?.lastOutcome ?? null,
          lastProposalStatus: data.motherWake?.lastProposal?.status ?? null,
          pendingProposals: pending,
          nextWakeAt: data.motherWake?.nextWakeAt ?? null,
          childrenOperating: children.filter((child) => child.state === "operando").length,
          childrenTotal: children.length
        }));
      } catch { /* sem leitura: cadeia oculta, nada inventado */ }
    })();
    return () => { cancelled = true; };
  }, [isPlatformAdministrator, isProjectCollaborator, section]);
  const effectivePanelStatus: RubiPanelStatus = {
    unreadNotifications: rubiPanelStatus.unreadNotifications,
    pendingProposals: motherPending ?? rubiPanelStatus.pendingProposals
  };
  const rubiAttention = rubiPanelAttention(effectivePanelStatus);
  const rubiLine = motherChain
    ? `${motherChain.summary}. Propostas só executam com sua aprovação.`
    : clientOrganizations.length === 0
      ? "Estou observando a holding. Nada executa sem sua aprovação."
      : `Estou observando ${clientOrganizations.length} ${clientOrganizations.length === 1 ? "organização integrada" : "organizações integradas"} (${operationalCount} ${operationalCount === 1 ? "operacional" : "operacionais"} · ${qaCount} QA). Propostas só executam com sua aprovação.`;

  const currentOrgId = organizationSlug;
  const [companyName, setCompanyName] = useState(organizationName);
  const [isAdminPanelOpen, setIsAdminPanelOpen] = useState(false);
  const [companyLogoUrl, setCompanyLogoUrl] = useState<string>("");
  const [currentUserEmail] = useState<string>(userEmail);
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [isTourOpen, setIsTourOpen] = useState(false);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);

  const [theme, setTheme] = useState<"sand" | "dark">(preferredTheme || "sand");

  function toggleTheme() {
    const next = theme === "sand" ? "dark" : "sand";
    setTheme(next);
    try {
      localStorage.setItem("rsbuild_theme", next);
    } catch {}
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-theme", next);
      applyBrandColor(brandColor);
    }
  }

  const [brandColor, setBrandColor] = useState<string>("#B5583C");

  const organizationPreset = ORGANIZATION_PRESETS.find((preset) => preset.id === currentOrgId);
  const [enabledModules, setEnabledModules] = useState<EnabledModulesConfig>(
    organizationPreset?.enabledModules ?? { finance: false, reconciliation: false, logistics: false, audit: true }
  );

  const [simulatedRole, setSimulatedRole] = useState<MemberRole | null>(null);
  const effectiveRole = simulatedRole || (membershipRole as MemberRole);
  const isSuperAdmin = effectiveRole === "owner";

  useEffect(() => {
    try {
      localStorage.setItem("rsbuild_selected_organization", organizationId);
      document.cookie = `rsbuild_last_org_id=${encodeURIComponent(organizationId)}; path=/; max-age=31536000; SameSite=Lax`;
      const savedLogo = localStorage.getItem(`rsbuild_workspace_logo_${organizationId}`);
      if (savedLogo) setCompanyLogoUrl(savedLogo);
      // A organização institucional RSBUILD não é um tenant operacional.
      // Capacidades financeiras/logísticas de clientes nunca podem ser
      // habilitadas por preferências locais ou estado legado do navegador.
      if (currentOrgId === "rsbuild") {
        const institutionalModules: EnabledModulesConfig = {
          finance: false,
          reconciliation: false,
          logistics: false,
          audit: true
        };
        setEnabledModules(institutionalModules);
        localStorage.removeItem(`rsbuild_workspace_modules_${organizationId}`);
      } else {
        const savedModules = localStorage.getItem(`rsbuild_workspace_modules_${organizationId}`);
        if (savedModules) {
          const parsed = JSON.parse(savedModules);
          setEnabledModules({
            finance: parsed.finance === true,
            reconciliation: parsed.reconciliation === true,
            logistics: parsed.logistics === true,
            audit: parsed.audit !== false
          });
        } else {
          setEnabledModules(organizationPreset?.enabledModules ?? {
            finance: false, reconciliation: false, logistics: false, audit: true
          });
        }
      }
      const savedTheme = localStorage.getItem("rsbuild_theme") as "sand" | "dark" | null;
      if (savedTheme === "dark" || savedTheme === "sand") {
        setTheme(savedTheme);
        document.documentElement.setAttribute("data-theme", savedTheme);
      }

      {
        const savedBrandColor = localStorage.getItem(`rsbuild_workspace_brand_color_${organizationId}`);
        const colorToApply = organizationPreset?.brandColor || savedBrandColor || "#B5583C";
        setBrandColor(colorToApply);
        applyBrandColor(colorToApply);
      }
    } catch {
    }
  }, [organizationId, currentOrgId]);

  function handleSaveCompanyConfig(
    name: string,
    logo: string,
    modules?: EnabledModulesConfig,
    orgId?: OrganizationId,
    newBrandColor?: string
  ) {
    setCompanyName(name);
    setCompanyLogoUrl(logo);
    if (orgId) {
      const preset = ORGANIZATION_PRESETS.find((p) => p.id === orgId);
      const colorToApply = newBrandColor || preset?.brandColor || "#B5583C";
      setBrandColor(colorToApply);
      applyBrandColor(colorToApply);
      try {
        localStorage.setItem(`rsbuild_workspace_brand_color_${organizationId}`, colorToApply);
      } catch {}
    }
    if (modules && currentOrgId !== "rsbuild") {
      setEnabledModules(modules);
      try {
        localStorage.setItem(`rsbuild_workspace_modules_${organizationId}`, JSON.stringify(modules));
      } catch {}
    } else if (currentOrgId === "rsbuild") {
      setEnabledModules({ finance: false, reconciliation: false, logistics: false, audit: true });
      try {
        localStorage.removeItem(`rsbuild_workspace_modules_${organizationId}`);
      } catch {}
    }
    try {
      if (logo) {
        localStorage.setItem(`rsbuild_workspace_logo_${organizationId}`, logo);
      } else {
        localStorage.removeItem(`rsbuild_workspace_logo_${organizationId}`);
      }
    } catch {}
    setNotice(`Workspace configurado com sucesso para ${name}!`);
    setIsConfigOpen(false);
  }

  function handleLogoUploadFile(file: File) {
    if (!file.type.startsWith("image/")) {
      setNotice("Selecione um arquivo de imagem válido.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setNotice("A logo deve ter no máximo 10 MB.");
      return;
    }

    const imageUrl = URL.createObjectURL(file);
    const image = new window.Image();
    image.onload = () => {
      try {
        // Normaliza logos grandes para um canvas transparente, sem cortar
        // nem distorcer a proporção original.
        const maxWidth = 640;
        const maxHeight = 240;
        const scale = Math.min(maxWidth / image.naturalWidth, maxHeight / image.naturalHeight, 1);
        const width = Math.max(1, Math.round(image.naturalWidth * scale));
        const height = Math.max(1, Math.round(image.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Não foi possível processar a imagem.");
        context.clearRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);
        const normalizedLogo = canvas.toDataURL("image/webp", 0.9);
        handleSaveCompanyConfig(companyName, normalizedLogo);
      } catch {
        setNotice("Não foi possível ajustar essa imagem. Tente enviar PNG, JPG ou WebP.");
      } finally {
        URL.revokeObjectURL(imageUrl);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(imageUrl);
      setNotice("Não foi possível abrir essa imagem. Tente outro arquivo.");
    };
    image.src = imageUrl;
  }

  return (
    <main className="app-shell">
      <Sidebar
        companyName={companyName}
        companyLogoUrl={companyLogoUrl}
        activeModule={activeModule}
        section={section}
        enabledModules={enabledModules}
        currentOrgId={currentOrgId}
        showProjectPortfolio={canViewProjectPortfolio}
        projectCollaboratorOnly={isProjectCollaborator}
        canAccessSandbox={canAccessSandbox}
        canAccessLeadInbox={["owner", "admin", "operator"].includes(membershipRole)}
        canAccessMasterControls={isMasterIdentity}
        onSelectModule={(mod) => {
          setActiveModule(mod);
          if (mod === "audit") navigateTo("auditoria");
        }}
        onSelectSection={navigateTo}
        onOpenConfig={() => { if (!isProjectCollaborator && isPlatformAdministrator) setIsConfigOpen(true); }}
        onSignOut={() =>
          new Promise<void>((resolve) => {
            startSignOutTransition(async () => {
              try {
                await signOut();
              } finally {
                // redirect() lança NEXT_REDIRECT — resolve sempre para
                // não travar o estado pending do botão na sidebar
                resolve();
              }
            });
          })
        }
      />
      <section className="main-area">
        <Topbar
          companyName={companyName}
          section={section}
          period="all"
          startDate=""
          endDate=""
          theme={theme}
          userRole={effectiveRole}
          userEmail={currentUserEmail}
          userFullName={userFullName}
          userRoleTitle={userRoleTitle}
          showPeriodSelector={false}
          onPeriodChange={() => {}}
          onToggleTheme={toggleTheme}
          onResetSession={() => {}}
          onOpenConfig={() => setIsConfigOpen(true)}
          onOpenTour={() => setIsTourOpen(true)}
        />
        <div className="content">
          {!isProjectCollaborator && section === "workspace" && (
            <div style={{ marginBottom: 18 }}>
              <WorkspaceIdentityHeader slug={organizationSlug} name={companyName} logoUrl={companyLogoUrl} brandColor={brandColor} headline="Visão governamental e observabilidade de empresas integradas." />
            </div>
          )}
          {!isProjectCollaborator && <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 14 }}>
            <button
              className="secondary-button"
              type="button"
              onClick={() => setIsAdminPanelOpen((open) => !open)}
              style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
            >
              <span>{isAdminPanelOpen ? "✕" : "⚙️"}</span>
              <span>{isAdminPanelOpen ? "Fechar Gestão da Empresa" : "Equipe & Identidade da Empresa"}</span>
            </button>
          </div>}
          {!isProjectCollaborator && isAdminPanelOpen && (
            <OrganizationAdminPanel
              organizationId={organizationId}
              organizationSlug={currentOrgId}
              organizationName={organizationName}
              role={effectiveRole}
              isPlatformAdministrator={isPlatformAdministrator}
              currentUserEmail={currentUserEmail}
            />
          )}
          {notice && (
            <div className="notice" role="status">
              {notice}
              <button onClick={() => setNotice("")}>×</button>
            </div>
          )}
          {section === "workspace" && !isProjectCollaborator && (
            <div style={{ marginBottom: 18 }}>
              <RubiCommandCenter
                workspaceKey={organizationId}
                organizationId={organizationId}
                eyebrow="RUBI · CENTRAL DE CONTROLE RSBUILD"
                line={rubiLine}
                state={rubiExpressionFromChain(motherChain, effectivePanelStatus, motherDecision)}
                reasoningChain={motherChain}
                reasoningChainLoading={isPlatformAdministrator && !motherChain}
                honestMotion
                primaryLabel="Agentes & IA"
                onPrimary={() => navigateTo("agentes")}
                onCenterClick={() => navigateTo("notificacoes")}
                centerLabel="Abrir painel da Rubi — notificações"
                modules={[
                  { label: "Empresas", icon: "control-tower" as const, hint: "Cockpit das organizações", onClick: () => navigateTo("visao-geral") },
                  { label: "Governança", icon: "guardian" as const, hint: "Grants e integrações de agentes", onClick: () => navigateTo("agentes") },
                  ...(isMasterIdentity ? [{ label: "Auditoria", icon: "audit" as const, hint: "Trilha de ações da plataforma", onClick: () => navigateTo("auditoria") }] : []),
                  { label: "Sandbox", icon: "integration" as const, hint: "Ambientes de homologação QA", onClick: () => navigateTo("sandbox") },
                  { label: "Notificações", icon: "alert" as const, hint: "Painel da Rubi · avisos e propostas", badge: rubiAttention ?? undefined, onClick: () => navigateTo("notificacoes") },
                  { label: "Feedback", icon: "users" as const, hint: "Canal direto com os clientes", onClick: () => navigateTo("feedback") }
                ]}
              />
            </div>
          )}
          {section === "workspace" && (
            <HoldingWorkspaceManagementView
              organizationName={organizationName}
              onNavigateToSection={!isProjectCollaborator ? navigateTo : undefined}
            />
          )}
          {section === "projetos" && canViewProjectPortfolio && <ProjectPortfolioView />}
          {!isProjectCollaborator && section === "mensagens" && <LeadInboxView />}
          {!isProjectCollaborator && section === "feedback" && <FeedbackAdminPanel />}
          {!isProjectCollaborator && section === "notificacoes" && <PetNotificationsAdmin onBack={() => navigateTo("workspace")} />}
          {!isProjectCollaborator && section === "visao-geral" && (
            <HoldingOverviewCockpit
              onNavigateToTab={navigateTo}
              userRole={effectiveRole}
              userFullName={userFullName}
              organizations={availableOrganizations}
            />
          )}
          {!isProjectCollaborator && isMasterIdentity && section === "auditoria" && (
            <AuditTrailView organizationId={organizationId} organizationName={organizationName} />
          )}
          {!isProjectCollaborator && isMasterIdentity && section === "acessos" && (
            <AccessDirectoryView />
          )}
          {!isProjectCollaborator && section === "agentes" && (
            isPlatformAdministrator
              ? <AgentsGovernanceView canDecide>
                  {/* Catálogo, atribuição e conexões: recolhidos em Configuração RSBUILD, no fim da camada. */}
                  <ControlledAgentIntegrationsPanel />
                  <IntelligenceGovernancePanel />
                </AgentsGovernanceView>
              : <AgentsInstitutionalView />
          )}
          {!isProjectCollaborator && section === "sandbox" && (
            <SandboxView organizationId={organizationId} qaOrganizations={availableOrganizations.filter((item) => item.slug.endsWith("_qa"))} sandboxOrganizations={availableSandboxOrganizations} />
          )}
        </div>
      </section>
      <WorkspaceModal
        isOpen={isConfigOpen}
        companyName={companyName}
        companyLogoUrl={companyLogoUrl}
        currentOrgId={currentOrgId}
        currentOrgRealId={organizationId}
        availableOrganizationSlugs={availableOrganizationSlugs}
        organizations={availableOrganizations}
        isSuperAdmin={isSuperAdmin}
        canManageModules={isPlatformAdministrator}
        enabledModules={enabledModules}
        brandColor={brandColor}
        onClose={() => setIsConfigOpen(false)}
        onSave={handleSaveCompanyConfig}
        onUploadLogo={handleLogoUploadFile}
      />
      {!isProjectCollaborator && <DevZonePanel
        developerAccessAllowed={isDeveloperAuthorized}
        currentOrgId={organizationId}
        currentOrgSlug={organizationSlug}
        organizations={availableOrganizations}
        realUserEmail={currentUserEmail}
        realRole={membershipRole}
        simulatedRole={simulatedRole}
        onSimulateRole={setSimulatedRole}
        recordsCount={0}
        titlesCount={0}
        proofsCount={0}
        ordersCount={0}
        onInjectBankRecords={() => {}}
        onInjectOmieRecords={() => {}}
        onInjectTitles={() => {}}
        onInjectProofs={() => {}}
        onInjectOrders={() => {}}
        onResetAllData={() => {}}
      />}
      <ProductTourModal
        isOpen={isTourOpen}
        onClose={() => setIsTourOpen(false)}
        onNavigateToSection={(targetSection) => navigateTo(targetSection)}
        workspaceContext={{
          organizationId,
          organizationSlug: currentOrgId,
          companyName,
          activeModule,
          currentSection: section,
          enabledModules,
          userRole: effectiveRole,
          userEmail: currentUserEmail
        }}
      />

      {/* Assistente Contextual Rubi */}
      <AIPetButton
        organizationId={organizationId}
        organizationSlug={currentOrgId}
        companyName={companyName}
        activeModule={activeModule}
        currentSection={section}
        enabledModules={enabledModules}
        userRole={effectiveRole}
        userEmail={currentUserEmail}
        onNavigateToSection={(targetSection) => navigateTo(targetSection)}
        onOpenFeedback={() => setIsFeedbackOpen(true)}
        onOpenGuides={() => {
          // Clear guide-seen keys and reload
          Object.keys(localStorage).forEach(key => {
            if (key.startsWith("guide-seen-")) {
              localStorage.removeItem(key);
            }
          });
          window.location.reload();
        }}
        onOpenTour={() => setIsTourOpen(true)}
      />

      {/* Feedback Modal */}
      <FeedbackModal
        organizationId={organizationId}
        isOpen={isFeedbackOpen}
        onClose={() => setIsFeedbackOpen(false)}
      />

      {/* Suggestion Rewards Badge */}
      <SuggestionRewardsBadge organizationId={organizationId} />
    </main>
  );
}
