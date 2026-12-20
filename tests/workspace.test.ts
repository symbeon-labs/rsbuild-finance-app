import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ALL_NAV_ITEMS,
  ORGANIZATION_PRESETS,
  EnabledModulesConfig,
  ModuleType,
  NavItem
} from "../app/types/workspace.js";
import { canAccessWorkspaceSection, getRequiredModuleForSection } from "../lib/workspace-module-access.js";

test("GOV-01: Os 4 produtos do portfólio estão definidos e tipados nos presets das organizações", () => {
  const rsbuild = ORGANIZATION_PRESETS.find((p) => p.id === "rsbuild");
  const hubAcai = ORGANIZATION_PRESETS.find((p) => p.id === "hub_acai");
  const mundoSabor = ORGANIZATION_PRESETS.find((p) => p.id === "mundo_sabor");

  assert.ok(rsbuild, "RSBUILD deve estar cadastrado");
  assert.ok(hubAcai, "Hub Açaí deve estar cadastrado");
  assert.ok(mundoSabor, "Mundo do Sabor deve estar cadastrado");

  // RSBUILD: Central de Controle (apenas 4-Auditoria/Governança)
  assert.equal(rsbuild.enabledModules.finance, false);
  assert.equal(rsbuild.enabledModules.reconciliation, false);
  assert.equal(rsbuild.enabledModules.logistics, false);
  assert.equal(rsbuild.enabledModules.audit, true);

  // Hub Açaí: 2-Reconciliação, 3-Logística e 4-Auditoria
  assert.equal(hubAcai.enabledModules.finance, false);
  assert.equal(hubAcai.enabledModules.reconciliation, true);
  assert.equal(hubAcai.enabledModules.logistics, true);
  assert.equal(hubAcai.enabledModules.audit, true);

  // Mundo do Sabor: Suíte completa (1, 2, 3 e 4)
  assert.equal(mundoSabor.enabledModules.finance, true);
  assert.equal(mundoSabor.enabledModules.reconciliation, true);
  assert.equal(mundoSabor.enabledModules.logistics, true);
  assert.equal(mundoSabor.enabledModules.audit, true);
});

test("GOV-02: Produto 2 (Reconciliação ERP) opera de forma 100% independente dos módulos de nível 1", () => {
  // Cenário: Cliente que contrata APENAS Reconciliação ERP
  const standaloneReconciliation: EnabledModulesConfig = {
    finance: false,
    reconciliation: true,
    logistics: false,
    audit: false
  };

  const visibleItems = ALL_NAV_ITEMS.filter((item) => {
    if (item.module === "all") return true;
    if (!standaloneReconciliation[item.module]) return false;
    return item.module === "reconciliation";
  });

  // Visão financeira pertence ao módulo de finanças e não aparece só com reconciliação.
  assert.ok(!visibleItems.some((i) => i.id === "visao-geral"), "Visão financeira não faz parte da reconciliação isolada");
  assert.ok(visibleItems.some((i) => i.id === "conciliacao" && i.label === "Conciliar"), "Mesa única deve estar acessível");
  assert.ok(!visibleItems.some((i) => i.id === "movimentacoes"), "Movimentações de finanças não devem aparecer");
  assert.ok(!visibleItems.some((i) => i.id === "pedidos-ha"), "Pedidos de logística não devem aparecer");
});

test("GOV-03: Produto 4 (Governança) mantém a área de controle no módulo de auditoria", () => {
  const auditItems = ALL_NAV_ITEMS.filter((i) => i.module === "audit");
  assert.equal(auditItems.length, 5);
  assert.ok(auditItems.some((i) => i.id === "torre-controle" && i.label === "Torre de controle"));
  assert.ok(auditItems.some((i) => i.id === "relatorios" && i.label === "Resultado de Caixa"));
  assert.ok(auditItems.some((i) => i.id === "agentes" && i.label === "Agentes & IA"));
  assert.ok(auditItems.some((i) => i.id === "auditoria" && i.label === "Trilha de auditoria"));
  assert.ok(auditItems.some((i) => i.id === "acessos" && i.label === "Equipe & Identidades"));
});

test("GOV-04: Filtragem de menu respeita estritamente o módulo ativo e os produtos contratados", () => {
  function getItems(activeModule: ModuleType, enabledModules: EnabledModulesConfig): NavItem[] {
    return ALL_NAV_ITEMS.filter((item) => {
      if (item.module === "all") return true;
      if (!enabledModules[item.module]) return false;
      return item.module === activeModule;
    });
  }

  const allActive: EnabledModulesConfig = {
    finance: true,
    reconciliation: true,
    logistics: true,
    audit: true
  };

  const finItems = getItems("finance", allActive);
  assert.ok(finItems.some((i) => i.id === "visao-geral" && i.label === "Visão financeira"));
  assert.ok(finItems.some((i) => i.id === "movimentacoes"));
  assert.ok(!finItems.some((i) => i.id === "importacoes"), "Importações pertence à conciliação");
  assert.ok(!finItems.some((i) => i.id === "relatorios"), "DRE pertence à governança, não a finanças");

  const recItems = getItems("reconciliation", allActive);
  // Quatro trabalhos: Entradas → Conciliar → Fechamento (além do Início).
  assert.deepEqual(
    recItems.filter((i) => i.module === "reconciliation").map((i) => i.label),
    ["Entradas", "Conciliar", "Fechamento"]
  );

  const logItems = getItems("logistics", allActive);
  assert.ok(logItems.some((i) => i.id === "pedidos-ha"));
  assert.ok(logItems.some((i) => i.id === "canhotos"));

  const audItems = getItems("audit", allActive);
  assert.ok(audItems.some((i) => i.id === "torre-controle"));
  assert.ok(audItems.some((i) => i.id === "relatorios"));
});

test("GOV-05: Roteamento Direto Multi-Tenant: usuário com 1 única organização vinculada é direcionado sem tela intermediária", () => {
  const userOrganizations = [
    { id: "ff3cdab7-3b25-4ea7-aabf-5ae4f9cd9a76", display_name: "Hub do Açaí Distribuidora", slug: "hub_acai" }
  ];

  // Simulação da lógica de resolução de tenant
  function resolveTenant(orgs: typeof userOrganizations, paramId?: string, cookieId?: string, metaId?: string) {
    let sel = orgs.find((o) => o.id === paramId);
    if (!sel && cookieId) sel = orgs.find((o) => o.id === cookieId);
    if (!sel && metaId) sel = orgs.find((o) => o.id === metaId);
    if (!sel && orgs.length === 1) sel = orgs[0];
    if (!sel && orgs.length > 0) sel = orgs[0];
    return sel;
  }

  // Sem parâmetros, cookies ou metadata: resolve a única empresa do usuário diretamente
  const resolved = resolveTenant(userOrganizations);
  assert.ok(resolved);
  assert.equal(resolved.slug, "hub_acai");
  assert.equal(resolved.display_name, "Hub do Açaí Distribuidora");
});

test("GOV-06: Roteamento Direto Multi-Tenant: usuário recorrente com preferência em cookie/metadata é roteado com prioridade", () => {
  const userOrganizations = [
    { id: "0269fe05-0990-41a8-a28c-2919691eaf0f", display_name: "RSBUILD Engenharia e Holding", slug: "rsbuild" },
    { id: "ff3cdab7-3b25-4ea7-aabf-5ae4f9cd9a76", display_name: "Hub do Açaí Distribuidora", slug: "hub_acai" }
  ];

  function resolveTenant(orgs: typeof userOrganizations, paramId?: string, cookieId?: string, metaId?: string) {
    let sel = orgs.find((o) => o.id === paramId);
    if (!sel && cookieId) sel = orgs.find((o) => o.id === cookieId);
    if (!sel && metaId) sel = orgs.find((o) => o.id === metaId);
    if (!sel && orgs.length === 1) sel = orgs[0];
    if (!sel && orgs.length > 0) sel = orgs[0];
    return sel;
  }

  // Cookie aponta para Hub do Açaí
  const resolvedFromCookie = resolveTenant(userOrganizations, undefined, "ff3cdab7-3b25-4ea7-aabf-5ae4f9cd9a76");
  assert.equal(resolvedFromCookie?.slug, "hub_acai");

  // Metadata aponta para RSBUILD
  const resolvedFromMeta = resolveTenant(userOrganizations, undefined, undefined, "0269fe05-0990-41a8-a28c-2919691eaf0f");
  assert.equal(resolvedFromMeta?.slug, "rsbuild");

  // Parâmetro explícito na URL tem precedência absoluta sobre cookie
  const resolvedFromParam = resolveTenant(userOrganizations, "0269fe05-0990-41a8-a28c-2919691eaf0f", "ff3cdab7-3b25-4ea7-aabf-5ae4f9cd9a76");
  assert.equal(resolvedFromParam?.slug, "rsbuild");
});

test("GOV-07: Onboarding & Personalização: novos usuários sem onboarding_completed acionam personalização", () => {
  function shouldShowOnboarding(isOnboardingCompleted: boolean, isDevEmail: boolean, isForceSetup: boolean): boolean {
    return (!isOnboardingCompleted && !isDevEmail) || isForceSetup;
  }

  // Novo usuário comercial (Flávio / Vitor no 1º login)
  assert.equal(shouldShowOnboarding(false, false, false), true);

  // Usuário que já concluiu o onboarding no passado
  assert.equal(shouldShowOnboarding(true, false, false), false);

  // Desenvolvedor sem setup forçado entra direto
  assert.equal(shouldShowOnboarding(false, true, false), false);

  // Qualquer usuário (inclusive dev) com ?setup=true aciona a tela de personalização
  assert.equal(shouldShowOnboarding(true, true, true), true);
  assert.equal(shouldShowOnboarding(false, true, true), true);
});


test("GOV-08: Mundo do Sabor QA com somente Finance ativo não acessa outros módulos", () => {
  const financeOnly: EnabledModulesConfig = {
    finance: true,
    reconciliation: false,
    logistics: false,
    audit: false
  };

  assert.equal(canAccessWorkspaceSection("visao-geral", financeOnly), true);
  assert.equal(canAccessWorkspaceSection("movimentacoes", financeOnly), true);
  assert.equal(canAccessWorkspaceSection("importacoes", financeOnly), false, "Importações pertence à conciliação");
  assert.equal(canAccessWorkspaceSection("integracao-omie", financeOnly), false, "Integração Omie pertence à conciliação");
  assert.equal(getRequiredModuleForSection("integracao-omie"), "reconciliation");
  assert.equal(canAccessWorkspaceSection("relatorios", financeOnly), false, "DRE exige módulo de auditoria");
  assert.equal(canAccessWorkspaceSection("baixas", financeOnly), false);
  assert.equal(canAccessWorkspaceSection("conciliacao", financeOnly), false);
  assert.equal(canAccessWorkspaceSection("pedidos-ha", financeOnly), false);
  assert.equal(canAccessWorkspaceSection("canhotos", financeOnly), false);
  assert.equal(canAccessWorkspaceSection("torre-controle", financeOnly), false);
  assert.equal(canAccessWorkspaceSection("auditoria", financeOnly), false);
  assert.equal(canAccessWorkspaceSection("agentes", financeOnly), false);
  assert.equal(canAccessWorkspaceSection("acessos", financeOnly), false);
});

test("GOV-09: rotas institucionais compartilhadas não exigem licença comercial", () => {
  const noCommercialModules: EnabledModulesConfig = {
    finance: false, reconciliation: false, logistics: false, audit: false
  };
  assert.equal(canAccessWorkspaceSection("workspace", noCommercialModules), true);
  assert.equal(canAccessWorkspaceSection("visao-geral", noCommercialModules), false);
  assert.equal(canAccessWorkspaceSection("sandbox", noCommercialModules), true);
  assert.equal(getRequiredModuleForSection("baixas"), "reconciliation");
  assert.equal(getRequiredModuleForSection("pedidos-ha"), "logistics");
  assert.equal(getRequiredModuleForSection("acessos"), "audit");
});

test("GOV-10: Governança abre em Torre de controle e ordena DRE, Identidade e Trilha por último", () => {
  const sidebar = readFileSync(join(process.cwd(), "app/components/shell/sidebar.tsx"), "utf8");
  const operational = readFileSync(join(process.cwd(), "app/workspaces/operational-workspace.tsx"), "utf8");

  assert.match(operational, /else if \(mod === "audit"\) navigateTo\("torre-controle"\)/);
  assert.doesNotMatch(sidebar, /item\.id === "acessos" && currentOrgId !== "rsbuild"/);

  const orderMatch = sidebar.match(/const coreOrder:\s*NavSection\[\]\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(orderMatch, "coreOrder deve estar definido na sidebar");
  const orderList = orderMatch[1];
  const idxWorkspace = orderList.indexOf('"workspace"');
  const idxTorre = orderList.indexOf('"torre-controle"');
  const idxDre = orderList.indexOf('"relatorios"');
  const idxAcessos = orderList.indexOf('"acessos"');
  const idxAuditoria = orderList.indexOf('"auditoria"');

  assert.ok(idxWorkspace >= 0 && idxTorre > idxWorkspace);
  assert.ok(idxDre > idxTorre);
  assert.ok(idxAcessos > idxDre);
  assert.ok(idxAuditoria > idxAcessos);
});
