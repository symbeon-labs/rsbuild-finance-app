import { Suspense } from "react";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import ControlTowerWorkspace from "./workspaces/control-tower-workspace";
import OperationalWorkspace from "./workspaces/operational-workspace";
import { OnboardingExperience } from "@/app/components/auth/onboarding-experience";
import { PendingOrganizationInvitations } from "@/app/components/auth/pending-organization-invitations";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/auth/actions";
import type { OrganizationId } from "@/app/types/workspace";
import { canEnterOrganizationWorkspace } from "@/lib/platform-authorization";
import { hasActiveStoredOmieCredentials } from "@/lib/erp-credentials-store";
import { isCanonicalOrganizationSlug } from "@/lib/organization-slug";
import { isOmieProductionReadOnlySlug } from "@/lib/workspace-module-access";

export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<{
    organizationId?: string;
    setup?: string;
    tab?: string;
  }>;
};

export default async function Home({ searchParams }: Props) {
  const params = await searchParams;
  const cookieStore = await cookies();
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) redirect("/login");

  const { data: memberships, error: membershipError } = await supabase
    .from("organization_memberships")
    .select("organization_id, role")
    .eq("user_id", user.id)
    .order("organization_id");

  if (membershipError || !memberships?.length) {
    return (
      <main className="app-shell" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
        <section className="panel" style={{ width: "min(100%, 560px)", padding: 32 }}>
          <div className="eyebrow">RSBUILD OS</div>
          <PendingOrganizationInvitations />
          <h1 style={{ marginTop: 12 }}>Acesso aguardando provisionamento</h1>
          <p>Sua conta foi autenticada, mas ainda não está vinculada a uma organização. Solicite ao administrador o provisionamento do seu acesso.</p>
          <p style={{ overflowWrap: "anywhere" }}>{user.email}</p>
          <form action={signOut}><button className="secondary-button" type="submit">Sair</button></form>
        </section>
      </main>
    );
  }

  const organizationIds = memberships.map((membership) => membership.organization_id);
  const { data: organizations, error: organizationsError } = await supabase
    .from("organizations")
    .select("id, display_name, slug")
    .in("id", organizationIds);

  if (organizationsError || !organizations?.length) {
    return (
      <main className="app-shell" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
        <section className="panel" style={{ width: "min(100%, 560px)", padding: 32 }}>
          <h1>Não foi possível carregar suas organizações</h1>
          <p>Tente novamente ou solicite suporte ao administrador.</p>
          <form action={signOut}><button className="secondary-button" type="submit">Sair</button></form>
        </section>
      </main>
    );
  }

  // Prioridade de seleção: URL > cookie persistido > última org > única organização
  const savedOrgId =
    cookieStore.get("rsbuild_selected_org")?.value ||
    cookieStore.get("rsbuild_last_org_id")?.value;

  // Onboarding: apenas para novos usuários sem onboarding_completed
  const onboardingCompleted = user.user_metadata?.onboarding_completed as boolean | undefined;
  const shouldShowOnboarding = onboardingCompleted !== true && !params.setup;

  if (shouldShowOnboarding) {
    return (
      <>
      <PendingOrganizationInvitations />
      <OnboardingExperience
        userEmail={user.email ?? ""}
        organizations={organizations}
        defaultFullName={user.user_metadata?.full_name}
        defaultRoleTitle={user.user_metadata?.role_title}
        defaultTheme={user.user_metadata?.preferred_theme}
      />
      </>
    );
  }

  // =========================================================================
  // FLUXO DE ACESSO DIRETO (CONTAS EXISTENTES / RECORRENTES)
  // =========================================================================
  // 1. Prioridade: Parâmetro explícito na URL (se for uma organização autorizada)
  let selected = organizations.find((organization) => organization.id === params.organizationId);

  // 2. Cookie de última organização utilizada (rsbuild_selected_org ou rsbuild_last_org_id)
  if (!selected && savedOrgId) {
    selected = organizations.find((organization) => organization.id === savedOrgId);
  }

  // 3. Metadata do usuário salvo no Supabase Auth
  const metaLastOrgId = user.user_metadata?.last_organization_id as string | undefined;
  if (!selected && metaLastOrgId) {
    selected = organizations.find((organization) => organization.id === metaLastOrgId);
  }

  // 4. Se pertencer a apenas 1 organização, usa ela diretamente
  if (!selected && organizations.length === 1) {
    selected = organizations[0];
  }

  // 5. Fallback seguro para contas já logadas com múltiplas organizações:
  //    Seleciona a primeira organização vinculada para garantir entrada direta
  if (!selected && organizations.length > 0) {
    selected = organizations[0];
  }

  if (!selected) {
    return (
      <main className="app-shell" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
        <section className="panel" style={{ width: "min(100%, 560px)", padding: 32 }}>
          <h1>Nenhum espaço de trabalho ativo encontrado</h1>
          <p>Sua conta possui credenciais ativas mas nenhuma organização pôde ser selecionada.</p>
          <form action={signOut}><button className="secondary-button" type="submit">Sair</button></form>
        </section>
      </main>
    );
  }

  // A autoridade institucional da plataforma não é herdada do papel owner de um tenant.
  const { data: platformAdministrator } = await supabase.rpc("is_platform_administrator");
  const isPlatformAdministrator = platformAdministrator === true;

  // Usuários de clientes não entram no workspace institucional RSBUILD, mesmo
  // que uma membership legada ou URL/cookie tente selecioná-lo.
  const selectedOrganizationRole = memberships.find((membership) => membership.organization_id === selected!.id)?.role;
  if (!canEnterOrganizationWorkspace({
    organizationSlug: selected.slug,
    organizationRole: selectedOrganizationRole,
    platformAdministrator: isPlatformAdministrator
  })) {
    const firstClientOrganization = organizations.find((organization) => organization.slug !== "rsbuild");
    if (!firstClientOrganization) redirect("/login?reason=platform_workspace_restricted");
    selected = firstClientOrganization;
  }
  if (!selected) redirect("/login?reason=workspace_not_found");

  const selectedMembership = memberships.find((membership) => membership.organization_id === selected.id);
  if (!isCanonicalOrganizationSlug(selected.slug)) {
    return (
      <main className="app-shell" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
        <section className="panel" style={{ width: "min(100%, 560px)", padding: 32 }}>
          <h1>Organização sem identificador configurado</h1>
          <p>O espaço de trabalho existe, mas seu identificador canônico ainda não está disponível. Solicite ao administrador a validação da configuração do tenant.</p>
          <form action={signOut}><button className="secondary-button" type="submit">Sair</button></form>
        </section>
      </main>
    );
  }

  const organizationSlug = selected.slug as OrganizationId;
  const isRsbuild = organizationSlug === "rsbuild";

  // Ambientes de homologação são concedidos por membership próprio.
  // Sandbox também exige vínculo explícito para operadores; owners/admins da holding
  // mantêm a visão global já prevista.
  let canAccessSandbox = false;
  let availableSandboxOrganizations: Array<{ id: string; slug: string; name: string }> = [];
  if (isRsbuild && ["owner", "admin"].includes(selectedMembership?.role ?? "")) {
    canAccessSandbox = true;
    const { data: sandboxOrgs } = await supabase
      .from("sandbox_organizations")
      .select("id, slug, display_name")
      .eq("status", "active")
      .order("display_name");
    availableSandboxOrganizations = (sandboxOrgs ?? []).map((org) => ({
      id: org.id, slug: org.slug, name: org.display_name
    }));
  } else if (isRsbuild && selectedMembership?.role === "operator") {
    const { data: sandboxMemberships, error: sandboxMembershipError } = await supabase
      .from("sandbox_organization_memberships")
      .select("organization_id")
      .eq("user_id", user.id)
      .limit(100);
    const sandboxIds = (sandboxMemberships ?? []).map((membership) => membership.organization_id);
    if (!sandboxMembershipError && sandboxIds.length) {
      const { data: sandboxOrgs } = await supabase
        .from("sandbox_organizations")
        .select("id, slug, display_name")
        .in("id", sandboxIds)
        .eq("status", "active")
        .order("display_name");
      availableSandboxOrganizations = (sandboxOrgs ?? []).map((org) => ({
        id: org.id, slug: org.slug, name: org.display_name
      }));
      canAccessSandbox = availableSandboxOrganizations.length > 0;
    }
  }
  const availableOrganizations = organizations.map((organization) => ({
    id: organization.id,
    slug: organization.slug,
    name: organization.display_name
  }));
  const workspaceProps = {
    organizationId: selected.id,
    organizationSlug,
    organizationName: selected.display_name,
    availableOrganizationSlugs: organizations
      .filter((organization) => isCanonicalOrganizationSlug(organization.slug) && canEnterOrganizationWorkspace({
        organizationSlug: organization.slug,
        organizationRole: memberships.find((membership) => membership.organization_id === organization.id)?.role,
        platformAdministrator: isPlatformAdministrator
      }))
      .map((organization) => organization.slug),
    availableOrganizations,
    availableSandboxOrganizations,
    membershipRole: selectedMembership?.role ?? "viewer",
    isPlatformAdministrator,
    userEmail: user.email ?? "",
    userFullName:
      typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name :
      typeof user.user_metadata?.name === "string" ? user.user_metadata.name : undefined,
    userRoleTitle: typeof user.user_metadata?.role_title === "string" ? user.user_metadata.role_title : undefined,
    preferredTheme: user.user_metadata?.preferred_theme === "dark" || user.user_metadata?.preferred_theme === "sand" ? user.user_metadata.preferred_theme : undefined
  };
  const holdingOrganizationId = organizations.find((organization) => organization.slug === "rsbuild")?.id ?? null;
  let omieReadOnlyEnabled = isOmieProductionReadOnlySlug(selected.slug);
  if (!isRsbuild && !omieReadOnlyEnabled) {
    try {
      omieReadOnlyEnabled = await hasActiveStoredOmieCredentials(selected.id);
    } catch {
      console.error(JSON.stringify({ event: "omie_read_only_flag_unavailable", organizationId: selected.id }));
      omieReadOnlyEnabled = false;
    }
  }
  return (
    <Suspense fallback={null}>
      <PendingOrganizationInvitations />
      {isRsbuild ? <ControlTowerWorkspace {...workspaceProps} canAccessSandbox={canAccessSandbox} /> : <OperationalWorkspace {...workspaceProps} holdingOrganizationId={holdingOrganizationId} omieReadOnlyEnabled={omieReadOnlyEnabled} />}
    </Suspense>
  );
}
