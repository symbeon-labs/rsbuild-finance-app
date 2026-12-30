"use client";
import { ChangeEvent, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { signOut } from "@/app/auth/actions";
import { encodeWindows1252 } from "@/lib/windows-1252";
import {
  BankMetadata,
  FinancialRecord,
  OmieRecord,
  generateOmieOfx,
  decodeImportText,
  discoverCsvColumns,
  parseCsv,
  parseOfx,
  filterRecordsByPeriodOption,
  updateAuditTrail,
  type PeriodOption
} from "@/lib/finance";
import {
  ReceivableTitle,
  ReconciliationMatch,
  matchTitlesWithRecords,
  buildSettlementItems,
  generateOmieBatchSettlementCsv,
  extractSpreadsheetPreview,
  type SpreadsheetSheetPreview
} from "@/lib/reconciliation";
import { reconciliationIndicators } from "@/lib/reconciliation-indicators";
import { matchMemory } from "@/lib/match-memory";
import { suggestionSummary, tenantConfigFromJson, tenantConfigStorageKey } from "@/lib/reconciliation-candidates";
import { generateSettlementErpCsv } from "@/lib/settlement-export";
import { processReverseImport, type ReverseImportResult } from "@/lib/reverse-import";
import {
  DeliveryProof,
  computeDeliveryMetrics,
  evaluateProtestoRisk,
  generateDeliveryBlindageCsv,
  parseDeliveryCsv
} from "@/lib/delivery";
import {
  ParsedWhatsAppOrder,
  generateOmieSalesOrderCsv,
  parseWhatsAppOrderMessage
} from "@/lib/orders";
import {
  type ModuleType,
  type NavSection,
  type EnabledModulesConfig,
  type OrganizationId,
  ORGANIZATION_PRESETS,
  INITIAL_SAMPLE_PROOFS,
  orgHasExecutiveTower
} from "@/app/types/workspace";
import { MemberRole, canAccessSprintZone, canApproveBatchSettlement } from "@/lib/permissions";
import { applyBrandColor, deriveBrandTokens } from "@/app/lib/brand-color";
import { getWorkspaceCapabilityAvailability } from "@/app/actions/capability-licenses";
import { canAccessWorkspaceSection, isOmieApiSyncEnabledForSlug } from "@/lib/workspace-module-access";
import { withCriticalOperation } from "@/lib/pwa/critical-operation";
import {
  buildBankAllocationRequest,
  canConfirmBankLinkedSettlement,
  canUseTransactionalBankAllocation,
  getReadyToSettleMatches
} from "@/lib/title-settlement";
import {
  OPERATIONAL_NAV_SECTIONS,
  getOperationalModuleForSection,
  type OperationalWorkspaceProps
} from "./shared";

export function useOperationalWorkspace({
  organizationId,
  organizationSlug,
  organizationName,
  availableOrganizationSlugs,
  membershipRole,
  isPlatformAdministrator = false,
  userEmail,
  isDeveloperAuthorized = false,
  userFullName,
  userRoleTitle,
  preferredTheme
}: OperationalWorkspaceProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [, startSignOutTransition] = useTransition();

  // Portfólio de projetos NÃO é visível em workspaces operacionais
  const canViewProjectPortfolio = false;

  const urlTab = searchParams.get("tab") as NavSection | null;
  const accountIdFromUrl = searchParams.get("account") || undefined;
  // Abrir o workspace cai sempre na Central; só um link direto com ?tab= abre outra tela.
  const initialSection: NavSection = urlTab && OPERATIONAL_NAV_SECTIONS.includes(urlTab) ? urlTab : "workspace";

  const [section, setSection] = useState<NavSection>(initialSection);
  const [activeModule, setActiveModule] = useState<ModuleType>(
    getOperationalModuleForSection(initialSection, organizationSlug) ?? "reconciliation"
  );
  const sectionRef = useRef(section);
  sectionRef.current = section;

  useEffect(() => {
    const nextSection: NavSection =
      urlTab && OPERATIONAL_NAV_SECTIONS.includes(urlTab) ? urlTab : "workspace";
    setSection(nextSection);
    const nextModule = getOperationalModuleForSection(nextSection, organizationSlug);
    if (nextModule) setActiveModule(nextModule);
    if (!urlTab || !OPERATIONAL_NAV_SECTIONS.includes(urlTab)) {
      router.replace(`/?organizationId=${encodeURIComponent(organizationId)}&tab=workspace`, { scroll: false });
    }
  }, [urlTab, organizationSlug, organizationId, router]);

  function navigateTo(nextSection: NavSection, accountId?: string) {
    if (!modulesResolved || !canAccessWorkspaceSection(nextSection, enabledModules)) return;
    setSection(nextSection);
    const nextModule = getOperationalModuleForSection(nextSection, organizationSlug);
    if (nextModule) setActiveModule(nextModule);
    const accountQuery = accountId ? `&account=${encodeURIComponent(accountId)}` : "";
    router.push(`/?organizationId=${encodeURIComponent(organizationId)}&tab=${nextSection}${accountQuery}`, { scroll: false });
  }

  function clearAccountFilter() {
    router.replace(`/?organizationId=${encodeURIComponent(organizationId)}&tab=movimentacoes`, { scroll: false });
  }

  // Estados Financeiros & Sessão
  const [records, setRecords] = useState<FinancialRecord[]>([]);
  const [pendingReconciliationIds, setPendingReconciliationIds] = useState<string[]>([]);
  const [isLoadingRecords, setIsLoadingRecords] = useState(true);
  const [isImporting, setIsImporting] = useState(false);
  const [pendingImport, setPendingImport] = useState<FinancialRecord[]>([]);
  const [pendingMetadata, setPendingMetadata] = useState<BankMetadata | null>(null);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [fileName, setFileName] = useState("");
  const [detectedColumns, setDetectedColumns] = useState<ReturnType<typeof discoverCsvColumns>>([]);

  const [omieRecords, setOmieRecords] = useState<OmieRecord[]>([]);
  const [isLoadingOmieRecords, setIsLoadingOmieRecords] = useState(true);

  const [simulatedRole, setSimulatedRole] = useState<MemberRole | null>(null);
  const effectiveRole = simulatedRole || (membershipRole as MemberRole);
  const isSuperAdmin = effectiveRole === "owner";

  const [period, setPeriod] = useState<PeriodOption>("all");
  const [customStartDate, setCustomStartDate] = useState<string>("");
  const [customEndDate, setCustomEndDate] = useState<string>("");
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);

  function handlePeriodChange(nextPeriod: string, start?: string, end?: string) {
    const p = nextPeriod as PeriodOption;
    setPeriod(p);
    if (start !== undefined) setCustomStartDate(start);
    if (end !== undefined) setCustomEndDate(end);
    try {
      localStorage.setItem(`rsbuild_period_option_${organizationId}`, p);
      if (start !== undefined) localStorage.setItem(`rsbuild_period_start_${organizationId}`, start);
      if (end !== undefined) localStorage.setItem(`rsbuild_period_end_${organizationId}`, end);
    } catch {}
  }

  const [notice, setNotice] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingFileRef = useRef<File | null>(null);

  const currentOrgId = organizationSlug;
  const [companyName, setCompanyName] = useState(organizationName);
  const [companyLogoUrl, setCompanyLogoUrl] = useState<string>("");
  const [currentUserEmail] = useState<string>(userEmail);
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [isTourOpen, setIsTourOpen] = useState(false);

  const [theme, setTheme] = useState<"sand" | "dark">(preferredTheme || "sand");
  const [brandColor, setBrandColor] = useState<string>("#B5583C");
  const [confirmReset, setConfirmReset] = useState(false);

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

  const organizationPreset = ORGANIZATION_PRESETS.find((preset) => preset.id === currentOrgId);
  const [enabledModules, setEnabledModules] = useState<EnabledModulesConfig>({ finance: false, reconciliation: false, logistics: false, audit: false });
  const [modulesResolved, setModulesResolved] = useState(false);

  // Licenças ativas concedidas no servidor são a fonte autoritativa de acesso.
  // Presets e preferências locais nunca podem reabilitar um módulo.
  useEffect(() => {
    let active = true;
    setModulesResolved(false);
    const environment = organizationSlug.endsWith("_qa") ? "qa" : "production";
    getWorkspaceCapabilityAvailability(organizationId, environment)
      .then((result) => {
        if (!active) return;
        const capabilities = result.ok ? result.capabilities : {};
        const nextModules: EnabledModulesConfig = {
          finance: capabilities.finance === "available",
          reconciliation: capabilities.reconciliation === "available",
          logistics: capabilities.logistics === "available",
          audit: capabilities.audit === "available"
        };
        setEnabledModules(nextModules);
        setModulesResolved(true);
        if (!canAccessWorkspaceSection(sectionRef.current, nextModules)) {
          setSection("workspace");
          setActiveModule(nextModules.reconciliation ? "reconciliation" : nextModules.finance ? "finance" : nextModules.logistics ? "logistics" : "audit");
          router.replace(`/?organizationId=${encodeURIComponent(organizationId)}&tab=workspace`, { scroll: false });
        }
      })
      .catch(() => {
        if (!active) return;
        setEnabledModules({ finance: false, reconciliation: false, logistics: false, audit: false });
        setModulesResolved(true);
        setSection("workspace");
        router.replace(`/?organizationId=${encodeURIComponent(organizationId)}&tab=workspace`, { scroll: false });
      });
    return () => { active = false; };
  }, [organizationId, organizationSlug, router]);

  const [titles, setTitles] = useState<ReceivableTitle[]>([]);
  const [isLoadingTitles, setIsLoadingTitles] = useState(true);
  const [proofs, setProofs] = useState<DeliveryProof[]>([]);
  const [isLoadingProofs, setIsLoadingProofs] = useState(true);
  const [orders, setOrders] = useState<ParsedWhatsAppOrder[]>([]);
  const [isLoadingOrders, setIsLoadingOrders] = useState(true);
  const [whatsAppText, setWhatsAppText] = useState("");
  const [parsedPreview, setParsedPreview] = useState<ParsedWhatsAppOrder | null>(null);
  const [isSyncingOmie, setIsSyncingOmie] = useState(false);

  useEffect(() => {
    let active = true;
    if (!modulesResolved || !enabledModules.finance) {
      setRecords([]);
      setIsLoadingRecords(false);
      return () => { active = false; };
    }
    setRecords([]);
    setIsLoadingRecords(true);
    fetch(`/api/imports?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Não foi possível carregar os movimentos financeiros.");
        return payload;
      })
      .then((payload) => {
        if (active) setRecords(Array.isArray(payload.records) ? payload.records : []);
      })
      .catch((error) => {
        if (active) setNotice(error instanceof Error ? error.message : "Falha ao carregar movimentos financeiros.");
      })
      .finally(() => {
        if (active) setIsLoadingRecords(false);
      });
    return () => { active = false; };
  }, [organizationId, modulesResolved, enabledModules.finance]);

  useEffect(() => {
    let active = true;
    if (!modulesResolved || !enabledModules.reconciliation) {
      setTitles([]);
      setIsLoadingTitles(false);
      return () => { active = false; };
    }
    setIsLoadingTitles(true);
    fetch(`/api/titles?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Não foi possível carregar títulos.");
        return payload;
      })
      .then((payload) => {
        if (active) setTitles(Array.isArray(payload.titles) ? payload.titles : []);
      })
      .catch((error) => {
        if (active) console.error("Falha ao carregar títulos:", error);
      })
      .finally(() => { if (active) setIsLoadingTitles(false); });
    return () => { active = false; };
  }, [organizationId, modulesResolved, enabledModules.reconciliation]);

  useEffect(() => {
    let active = true;
    if (!modulesResolved || !enabledModules.logistics) {
      setProofs([]); setIsLoadingProofs(false);
      return () => { active = false; };
    }
    setIsLoadingProofs(true);
    fetch(`/api/proofs?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Não foi possível carregar canhotos.");
        return payload;
      })
      .then((payload) => {
        if (active) setProofs(Array.isArray(payload.proofs) ? payload.proofs : []);
      })
      .catch((error) => {
        if (active) console.error("Falha ao carregar canhotos:", error);
      })
      .finally(() => { if (active) setIsLoadingProofs(false); });
    return () => { active = false; };
  }, [organizationId, modulesResolved, enabledModules.logistics]);

  useEffect(() => {
    let active = true;
    if (!modulesResolved || !enabledModules.logistics) {
      setOrders([]); setIsLoadingOrders(false);
      return () => { active = false; };
    }
    setIsLoadingOrders(true);
    fetch(`/api/orders?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Não foi possível carregar pedidos.");
        return payload;
      })
      .then((payload) => {
        if (active) setOrders(Array.isArray(payload.orders) ? payload.orders : []);
      })
      .catch((error) => {
        if (active) console.error("Falha ao carregar pedidos:", error);
      })
      .finally(() => { if (active) setIsLoadingOrders(false); });
    return () => { active = false; };
  }, [organizationId, modulesResolved, enabledModules.logistics]);

  useEffect(() => {
    let active = true;
    if (!modulesResolved || (!enabledModules.finance && !enabledModules.reconciliation)) {
      setOmieRecords([]); setIsLoadingOmieRecords(false);
      return () => { active = false; };
    }
    setIsLoadingOmieRecords(true);
    fetch(`/api/erp-movements?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Não foi possível carregar lançamentos ERP.");
        return payload;
      })
      .then((payload) => {
        if (active && Array.isArray(payload.movements)) setOmieRecords(payload.movements);
      })
      .catch((error) => {
        if (active) console.error("Falha ao carregar lançamentos ERP:", error);
      })
      .finally(() => { if (active) setIsLoadingOmieRecords(false); });
    return () => { active = false; };
  }, [organizationId, modulesResolved, enabledModules.finance, enabledModules.reconciliation]);

  useEffect(() => {
    try {
      localStorage.setItem("rsbuild_selected_organization", organizationId);
      document.cookie = `rsbuild_last_org_id=${encodeURIComponent(organizationId)}; path=/; max-age=31536000; SameSite=Lax`;
      const savedLogo = localStorage.getItem(`rsbuild_workspace_logo_${organizationId}`);
      if (savedLogo) setCompanyLogoUrl(savedLogo);
      const savedTheme = localStorage.getItem("rsbuild_theme") as "sand" | "dark" | null;
      if (savedTheme === "dark" || savedTheme === "sand") {
        setTheme(savedTheme);
        document.documentElement.setAttribute("data-theme", savedTheme);
      }

      {
        const savedBrandColor = localStorage.getItem(`rsbuild_workspace_brand_color_${organizationId}`);
        const fallbackColor = savedBrandColor || organizationPreset?.brandColor || "#B5583C";
        setBrandColor(fallbackColor);
        applyBrandColor(fallbackColor);
      }
      fetch(`/api/organization-branding?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" })
        .then((response) => response.ok ? response.json() : null)
        .then((branding) => {
          // O banner oficial do tenant tem precedência sobre o logo local legado.
          if (branding?.bannerUrl) setCompanyLogoUrl(branding.bannerUrl);
          if (!branding?.brandColor) return;
          setBrandColor(branding.brandColor);
          applyBrandColor(branding.brandColor);
        })
        .catch(() => {});

      const savedPeriod = localStorage.getItem(`rsbuild_period_option_${organizationId}`) as PeriodOption | null;
      if (savedPeriod) setPeriod(savedPeriod);
      const savedStart = localStorage.getItem(`rsbuild_period_start_${organizationId}`);
      if (savedStart) setCustomStartDate(savedStart);
      const savedEnd = localStorage.getItem(`rsbuild_period_end_${organizationId}`);
      if (savedEnd) setCustomEndDate(savedEnd);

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
    void modules; // Módulos são controlados exclusivamente pelo licenciamento no servidor.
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
      const { main, hover, soft } = deriveBrandTokens(colorToApply);
      fetch("/api/organization-branding", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId, brandColor: main, brandColorHover: hover, brandColorSoft: soft })
      }).catch(() => {});
    }
    try {
      if (logo && !logo.startsWith("http")) {
        localStorage.setItem(`rsbuild_workspace_logo_${organizationId}`, logo);
      } else {
        localStorage.removeItem(`rsbuild_workspace_logo_${organizationId}`);
      }
    } catch {}
    if (!logo) {
      fetch("/api/organization-branding?organizationId=" + encodeURIComponent(organizationId), { method: "DELETE" })
        .then((response) => {
          if (!response.ok) throw new Error("Não foi possível remover a imagem salva no servidor.");
          setCompanyLogoUrl("");
        })
        .catch((error) => setNotice(error instanceof Error ? error.message : "Falha ao remover a imagem."));
    }
    setNotice(`Workspace configurado com sucesso para ${name}!`);
    setIsConfigOpen(false);
  }

  async function handleLogoUploadFile(file: File) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
      setNotice("Use uma imagem JPG, PNG ou WebP de até 10 MB.");
      return;
    }
    const form = new FormData();
    form.append("organizationId", organizationId);
    form.append("file", file);
    try {
      const response = await fetch("/api/organization-branding", { method: "POST", body: form });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.bannerUrl) throw new Error(payload.error || "Não foi possível salvar a imagem.");
      setCompanyLogoUrl(payload.bannerUrl);
      try { localStorage.removeItem("rsbuild_workspace_logo_" + organizationId); } catch {}
      setNotice("Imagem da empresa salva no servidor e sincronizada com este workspace.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha ao salvar a imagem.");
    }
  }

  function resetSession() {
    setConfirmReset(true);
  }

  function confirmResetSession() {
    setOmieRecords([]);
    setPendingImport([]);
    setPendingMetadata(null);
    setImportErrors([]);
    setFileName("");
    setNotice("Dados temporários desta sessão foram limpos. Dados persistidos no servidor não foram alterados.");
  }

  const filteredRecords = useMemo(() => {
    return filterRecordsByPeriodOption(records, {
      option: period,
      startDate: customStartDate,
      endDate: customEndDate
    });
  }, [records, period, customStartDate, customEndDate]);

  const deliveryMetrics = useMemo(() => computeDeliveryMetrics(proofs), [proofs]);

  const evaluations = useMemo(() => {
    return proofs.map((p) => {
      const relatedTitle = titles.find((t) => t.documentNumber.includes(p.nfeNumber));
      const isOverdue = relatedTitle ? new Date(relatedTitle.dueDate) < new Date() : false;
      return evaluateProtestoRisk(p, { dueDate: relatedTitle?.dueDate, isOverdue });
    });
  }, [proofs, titles]);

  const hubAcaiMetrics = useMemo(() => {
    const totalOrders = orders.length;
    const totalBoxes = orders.reduce((sum, o) => sum + o.totalBoxes, 0);
    const totalRevenue = orders.reduce((sum, o) => sum + o.totalAmount, 0);
    const hrOccupancy = Math.min(100, Math.round((totalBoxes / 350) * 100));
    return { totalOrders, totalBoxes, totalRevenue, hrOccupancy };
  }, [orders]);

  const totals = useMemo(() => {
    const incoming = filteredRecords.filter((item) => item.direction === "entrada").reduce((sum, item) => sum + item.amount, 0);
    const outgoing = filteredRecords.filter((item) => item.direction === "saída").reduce((sum, item) => sum + item.amount, 0);
    return { incoming, outgoing, balance: incoming - outgoing };
  }, [filteredRecords]);

  const matches = useMemo(() => {
    return matchTitlesWithRecords(titles, records);
  }, [titles, records]);

  const matchStats = useMemo(() => {
    const ready = getReadyToSettleMatches(matches);
    const divergent = matches.filter((m) => m.title.status !== "baixado" && m.suggestedStatus === "divergente");
    const pending = matches.filter((m) => m.title.status !== "baixado" && m.suggestedStatus === "nao_identificado");
    const totalReadyAmount = ready.reduce((sum, m) => sum + (m.statementRecord?.amount || m.title.balance || m.title.amount || 0), 0);
    return { ready, divergent, pending, totalReadyAmount };
  }, [matches]);

  // Mesmo motor da mesa: Central não recalcula sugestão por conta própria.
  const suggestion = useMemo(() => {
    let config = tenantConfigFromJson(null);
    try { config = tenantConfigFromJson(localStorage.getItem(tenantConfigStorageKey(organizationId))); } catch {}
    return suggestionSummary(records.filter((r) => r.status === "pendente"), titles, omieRecords, matches, config);
  }, [records, titles, omieRecords, matches, organizationId]);
  const indicators = reconciliationIndicators(records, titles, suggestion.settleCount);
  // Mostrador só nasce com todas as fontes da contagem lidas: sem isso a
  // mesa/Torre mostravam número transitório e depois "mudavam de ideia".
  const opsStatsLoading = !modulesResolved || isLoadingRecords || isLoadingTitles || isLoadingOmieRecords || isLoadingProofs || isLoadingOrders;
  const opsStats = useMemo(() => opsStatsLoading ? undefined : ({
    movementsCount: filteredRecords.length,
    pendingReviewCount: indicators.pendingCount,
    periodBalance: totals.balance,
    titlesOpenCount: indicators.titlesOpenCount,
    titlesRegistryCount: indicators.titlesRegistryCount,
    readyToSettleCount: suggestion.settleCount,
    readyToSettleAmount: suggestion.settleAmount,
    readyToConferenceCount: suggestion.conferenceCount,
    readyToConferenceAmount: suggestion.conferenceAmount,
    suggestedCount: suggestion.suggestedCount,
    attentionCount: suggestion.attentionCount,
    proofsPendingCount: proofs.filter((p) => p.status === "pendente_entrega").length,
    ordersCount: orders.length,
    totalBoxes: orders.reduce((sum, o) => sum + o.totalBoxes, 0),
    observedAt: new Date().toISOString()
  }), [filteredRecords, totals.balance, titles, matchStats, proofs, orders, indicators.pendingCount, indicators.titlesOpenCount, indicators.titlesRegistryCount, suggestion.settleCount, suggestion.settleAmount, suggestion.conferenceCount, suggestion.conferenceAmount, suggestion.suggestedCount, suggestion.attentionCount, opsStatsLoading]);

  async function handleFile(input: ChangeEvent<HTMLInputElement> | File) {
    return withCriticalOperation("Leitura de arquivo bancário", async () => {
    const inputElement = input instanceof File ? null : input.target;
    const file = input instanceof File ? input : inputElement?.files?.[0];
    if (!file) return;
    setNotice("");
    setPendingImport([]);
    setImportErrors([]);
    setPendingMetadata(null);
    setDetectedColumns([]);
    const extension = file.name.trim().toLowerCase().split(".").pop();
    if (extension !== "csv" && extension !== "ofx") {
      setFileName(file.name);
      setImportErrors(["Formato não suportado. Selecione um arquivo CSV ou OFX."]);
      navigateTo("importacoes");
      if (inputElement) inputElement.value = "";
      return;
    }
    if (!file.size || file.size > 10 * 1024 * 1024) {
      setFileName(file.name);
      setImportErrors([!file.size ? "O arquivo está vazio." : "O arquivo excede o limite de 10 MiB."]);
      navigateTo("importacoes");
      if (inputElement) inputElement.value = "";
      return;
    }
    try {
      const text = decodeImportText(new Uint8Array(await file.arrayBuffer()));
      if (extension === "csv") setDetectedColumns(discoverCsvColumns(text.split(/\r?\n/, 1)[0] ?? ""));
      
      // Detectar se arquivo foi exportado pelo RSBUILD OS
      const reverseImport = processReverseImport(text);
      if (reverseImport.metadata) {
        setNotice(`⚠️ Arquivo exportado pelo RSBUILD OS detectado. Proveniência: ${reverseImport.provenance.source}`);
      }
      
      const result = extension === "ofx" ? parseOfx(text, file.name) : parseCsv(text, file.name);
      pendingFileRef.current = file;
      setFileName(file.name);
      setPendingImport(result.records);
      setImportErrors(result.errors);
      setPendingMetadata(result.metadata || null);
      setReverseImportResult(reverseImport);
    } catch (error) {
      pendingFileRef.current = null;
      setFileName(file.name);
      setImportErrors([error instanceof Error ? error.message : "Não foi possível ler o arquivo. Exporte novamente em CSV/OFX."]);
      setReverseImportResult(null);
    }
    navigateTo("importacoes");
    if (inputElement) inputElement.value = "";
  
    });
  }

  async function confirmImport(accountId: string | null = null) {
    return withCriticalOperation("Persistência de importação bancária", async () => {
    if (isImporting || !pendingImport.length || importErrors.length) return;
    setIsImporting(true);
    setNotice("");
    try {
      const form = new FormData();
      const selectedFile = pendingFileRef.current;
      if (!selectedFile) throw new Error("Selecione novamente o arquivo para confirmar a importação.");
      form.set("organizationId", organizationId);
      form.set("file", selectedFile);
      if (accountId) form.set("accountId", accountId);
      const response = await fetch("/api/imports", { method: "POST", body: form });
      const payload = await response.json();
      if (!response.ok) {
        const detail = Array.isArray(payload.details) && payload.details.length ? ` ${payload.details.join(" ")}` : "";
        throw new Error((payload.error || "Falha ao persistir a importação.") + detail);
      }
      const refresh = await fetch(`/api/imports?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" });
      const refreshed = await refresh.json();
      if (!refresh.ok) throw new Error("Importação gravada, mas não foi possível atualizar o dashboard. Recarregue a página.");
      setRecords(Array.isArray(refreshed.records) ? refreshed.records : []);
      setNotice(`Importação persistida: ${payload.insertedCount ?? 0} novo(s) registro(s), ${payload.duplicateCount ?? 0} duplicado(s) ignorado(s).`);
      setPendingImport([]);
      setPendingMetadata(null);
      setImportErrors([]);
      setFileName("");
      pendingFileRef.current = null;
      if (inputRef.current) inputRef.current.value = "";
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Não foi possível concluir a importação.");
    } finally {
      setIsImporting(false);
    }
  
    });
  }

  function cancelImport() {
    setPendingImport([]);
    setPendingMetadata(null);
    setImportErrors([]);
    setFileName("");
    pendingFileRef.current = null;
    if (inputRef.current) inputRef.current.value = "";
    setNotice("Importação cancelada.");
  }

  async function handleOmieImportPersist(newRecords: OmieRecord[]) {
    return withCriticalOperation("Importação de movimentos Omie", async () => {
    const response = await fetch(`/api/erp-movements?organizationId=${encodeURIComponent(organizationId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceLabel: "Importação CSV Omie",
        movements: newRecords.map((r) => ({
          date: r.date,
          description: r.description,
          amount: r.amount,
          direction: r.direction,
          documentNumber: r.documentNumber,
          category: r.category
        }))
      })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "Falha ao persistir lançamentos ERP.");
    const refresh = await fetch(`/api/erp-movements?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" });
    const refreshed = await refresh.json().catch(() => ({}));
    if (!refresh.ok || !Array.isArray(refreshed.movements)) {
      throw new Error("O snapshot foi enviado, mas não foi possível confirmar a leitura dos lançamentos persistidos.");
    }
    setOmieRecords(refreshed.movements);
    setNotice(`${payload.insertedCount ?? 0} lançamento(s) ERP persistido(s) e confirmados no snapshot.`);
  
    });
  }

  async function handleReconciliationDecision(
    recordId: string,
    decisionType: "manual_match" | "unmatch",
    counterpartLabel?: string,
    justification?: string,
    erpMovementId?: string,
    evidenceType: "movement" | "payable_title" | "receivable_title" = "movement"
  ) {
    return withCriticalOperation("Decisão de conciliação", async () => {
    const response = await fetch(`/api/reconciliation-decisions?organizationId=${encodeURIComponent(organizationId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decisions: [{ financialRecordId: recordId, decisionType, erpMovementId: decisionType === "unmatch" ? undefined : erpMovementId, erpEvidenceType: decisionType === "unmatch" ? undefined : evidenceType, counterpartLabel, justification }] })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.reason || payload.error || "A decisão não foi persistida. Atualize a tela antes de continuar.");
    const refresh = await fetch(`/api/imports?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" });
    const refreshed = await refresh.json().catch(() => ({}));
    if (!refresh.ok || !Array.isArray(refreshed.records)) throw new Error("A decisão foi registrada, mas não foi possível confirmar a atualização dos movimentos. Recarregue a tela para conferir.");
    setRecords(refreshed.records);
  
    });
  }

  /** Lote de decisões: blocos de até 100 numa chamada só (a API aceita
   *  500) e refresh dos movimentos uma vez no fim — nunca por item. */
  async function handleReconciliationDecisionsBatch(
    decisions: Array<{ recordId: string; counterpartLabel?: string; justification?: string; erpMovementId?: string; evidenceType?: "movement" | "payable_title" | "receivable_title" }>,
    onProgress?: (done: number, total: number) => void
  ) {
    return withCriticalOperation("Decisões de conciliação em lote", async () => {
    for (let i = 0; i < decisions.length; i += 100) {
      const chunk = decisions.slice(i, i + 100);
      const response = await fetch(`/api/reconciliation-decisions?organizationId=${encodeURIComponent(organizationId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decisions: chunk.map((d) => ({
          financialRecordId: d.recordId, decisionType: "manual_match",
          erpMovementId: d.erpMovementId, erpEvidenceType: d.evidenceType,
          counterpartLabel: d.counterpartLabel, justification: d.justification
        })) })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.reason || payload.error || "O bloco de decisões não foi persistido.");
      onProgress?.(Math.min(i + chunk.length, decisions.length), decisions.length);
    }
    const refresh = await fetch(`/api/imports?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" });
    const refreshed = await refresh.json().catch(() => ({}));
    if (refresh.ok && Array.isArray(refreshed.records)) setRecords(refreshed.records);
    });
  }

  function handleExportOmie(targetRecords?: FinancialRecord[]) {
    const list = targetRecords && targetRecords.length ? targetRecords : filteredRecords.length ? filteredRecords : records;
    if (!list.length) {
      setNotice("Não há movimentações disponíveis para exportar.");
      return;
    }
    try {
      const ofxContent = generateOmieOfx(list, pendingMetadata || undefined);
      if (!ofxContent.trim()) throw new Error("A exportação OFX não gerou conteúdo.");
      const blob = new Blob([encodeWindows1252(ofxContent)], { type: "application/x-ofx;charset=windows-1252" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const dateStr = new Date().toISOString().slice(0, 10);
      anchor.href = url;
      anchor.download = `extrato_padronizado_omie_${dateStr}.ofx`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(`Arquivo OFX normalizado para o Omie exportado com sucesso (${list.length} registros).`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha ao gerar o arquivo OFX.");
    }
  }

  const [pendingMapperFile, setPendingMapperFile] = useState<{
    fileName: string;
    sheets: SpreadsheetSheetPreview[];
    directionMode?: "auto" | "receivable" | "payable";
  } | null>(null);
  const [reverseImportResult, setReverseImportResult] = useState<ReverseImportResult | null>(null);

  async function persistImportedTitles(importedTitles: ReceivableTitle[]) {
    return withCriticalOperation("Persistência de títulos Omie", async () => {
    const response = await fetch(`/api/titles?organizationId=${encodeURIComponent(organizationId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ titles: importedTitles })
    });
    const payload = await response.json();
    if (!response.ok) {
      const friendlyErrors: Record<string, string> = {
        invalid_titles_payload: "Nenhum título válido para importar — verifique se a planilha contém Documento, Cliente/Fornecedor, Vencimento e Valor preenchidos.",
        titles_import_failed: "Falha ao salvar os títulos no banco de dados. Tente novamente.",
        capability_not_entitled: "Sua organização não possui licença ativa para importação de títulos.",
      };
      throw new Error(friendlyErrors[payload.error] || payload.detail || payload.error || "Falha ao importar títulos.");
    }
    setNotice(`${payload.insertedCount ?? importedTitles.length} título(s) importado(s) com sucesso.`);
    const refresh = await fetch(`/api/titles?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" });
    const refreshed = await refresh.json();
    if (refresh.ok && Array.isArray(refreshed.titles) && refreshed.titles.length > 0) {
      setTitles(refreshed.titles);
    } else {
      setTitles(importedTitles);
    }
  
    });
  }

  async function handleImportTitlesFileData(file: File, directionMode: "auto" | "receivable" | "payable" = "auto") {
    return withCriticalOperation("Leitura de planilha de títulos", async () => {
    try {
      const sheets = await extractSpreadsheetPreview(file);
      if (!sheets.some((sheet) => sheet.rows.length > 0)) {
        setNotice("A planilha está vazia ou não pôde ser lida.");
        return;
      }
      // Todo arquivo passa pelo mesmo fluxo: mapeamento, reconciliação e aprovação humana.
      setPendingMapperFile({ fileName: file.name, sheets, directionMode });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha ao preparar a planilha de títulos.");
    }
  
    });
  }

  async function handleSyncOmieTitles() {
    if (!isOmieApiSyncEnabledForSlug(organizationSlug)) {
      setNotice("Sincronização direta com a API do Omie está em desenvolvimento e será liberada após validação em QA.");
      return;
    }
    setIsSyncingOmie(true);
    try {
      const response = await fetch("/api/omie/sync-titles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId, mode: "incremental" }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.detail || payload.error || "Não foi possível sincronizar títulos do Omie.");
      await refreshTitlesAndRecordsFromServer();
      const coverage = (side: { coverage?: { counterpartyCodes: number; counterpartyNamesResolved: number; counterpartyDocsResolved: number; partialTitles: number; partialBalancesResolved: number } }) =>
        side?.coverage
          ? ` Contraparte ${side.coverage.counterpartyNamesResolved}/${side.coverage.counterpartyCodes}, documento ${side.coverage.counterpartyDocsResolved}/${side.coverage.counterpartyCodes}, parciais com saldo ${side.coverage.partialBalancesResolved}/${side.coverage.partialTitles}.`
          : "";
      setNotice(`${payload.mode === "incremental" ? "Registro local atualizado com alterações do Omie" : "Sincronização completa do Omie"}: ${payload.payables?.synced ?? 0} títulos a pagar e ${payload.receivables?.synced ?? 0} a receber atualizados.${coverage(payload.payables)}${coverage(payload.receivables)}`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Falha na sincronização com API Omie.");
    } finally {
      setIsSyncingOmie(false);
    }
  }

  async function handleExportBatchSettlement(customMatches?: ReconciliationMatch[]) {
    if (!canApproveBatchSettlement(membershipRole)) {
      setNotice("Ação bloqueada: somente Owner ou Admin pode gerar o lote oficial de baixas.");
      return;
    }
    const target = customMatches && customMatches.length ? customMatches : matchStats.ready;
    if (!target.length) {
      setNotice("Não há títulos com correspondência bancária pronta para baixa.");
      return;
    }

    try {
      const settlements = buildSettlementItems(target);
      if (!settlements.length) {
        setNotice("Nenhum item válido foi encontrado para exportação.");
        return;
      }
      const dateStr = new Date().toISOString().slice(0, 10);
      const response = await fetch(`/api/erp-export-config?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Não foi possível carregar a configuração de exportação ERP.");
      const payload = await response.json();
      const erpFormat = payload?.config?.erp_format as "omie" | "bling" | "tiny" | "contaazul" | "generic" | undefined;

      const csvContent = erpFormat && erpFormat !== "omie"
        ? generateSettlementErpCsv(settlements as any, {
            erpFormat,
            organizationId,
            organizationName: organizationName || "Organização"
          })
        : generateOmieBatchSettlementCsv(settlements);
      const filename = erpFormat && erpFormat !== "omie"
        ? `lote_baixas_${erpFormat}_${dateStr}.csv`
        : `lote_baixas_omie_${dateStr}.csv`;
      if (!csvContent.trim()) throw new Error("A exportação não gerou conteúdo. Nenhum arquivo foi baixado.");

      const blob = new Blob(["\uFEFF", csvContent], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(`Arquivo CSV gerado para conferência e eventual importação manual no ERP (${settlements.length} itens). Nenhum título foi baixado pelo RSBUILD OS.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha ao gerar o arquivo de exportação.");
    }
  }

  // Voltar à Central relê registros e títulos: contador nunca fica com a foto
  // de antes da conciliação feita na mesa.
  const centralVisitRef = useRef(0);
  useEffect(() => {
    if (section !== "workspace" || !modulesResolved) return;
    centralVisitRef.current += 1;
    if (centralVisitRef.current === 1) return;
    void refreshTitlesAndRecordsFromServer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, modulesResolved]);

  async function refreshTitlesAndRecordsFromServer() {
    const [titlesRes, importsRes] = await Promise.all([
      fetch(`/api/titles?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" }),
      fetch(`/api/imports?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" })
    ]);
    if (titlesRes.ok) {
      const titlesPayload = await titlesRes.json().catch(() => ({}));
      if (Array.isArray(titlesPayload.titles)) setTitles(titlesPayload.titles);
    }
    if (importsRes.ok) {
      const importsPayload = await importsRes.json().catch(() => ({}));
      if (Array.isArray(importsPayload.records)) setRecords(importsPayload.records);
    }
  }

  async function handleConfirmSettlementInSession() {
    return withCriticalOperation("Baixa em lote de títulos", async () => {
    if (!canApproveBatchSettlement(membershipRole)) {
      setNotice("Ação bloqueada: somente Owner ou Admin pode confirmar baixas.");
      return;
    }
    const target = matchStats.ready;
    if (!target.length) {
      setNotice("Não há títulos em aberto com correspondência bancária pronta para baixa.");
      return;
    }
    const total = target.reduce((sum, m) => sum + Math.abs(Number(m.title.amount ?? 0)), 0);
    if (!window.confirm(`Confirmar baixa de ${target.length} título(s) com casamento exato, total R$ ${total.toFixed(2)}?`)) { setNotice("Baixa cancelada."); return; }

    const settledIds = new Set<string>();
    const failures: string[] = [];
    let transactionalCount = 0;

    try {
      for (const m of target) {
        if (!canUseTransactionalBankAllocation(m.title, m.statementRecord)) {
          throw new Error(`O título ${m.title.documentNumber} não possui movimento bancário elegível. Baixas manuais ou divergentes exigem justificativa e fluxo próprio.`);
        }
        const response = await fetch(`/api/reconciliation/bank-suggestions/confirm?organizationId=${encodeURIComponent(organizationId)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...buildBankAllocationRequest(m.title, m.statementRecord), justification: matchMemory(m.statementRecord, m.title) })
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          failures.push(`${m.title.documentNumber}: ${payload.error || "falha ao confirmar"}`);
          continue;
        }
        transactionalCount += 1;
        settledIds.add(m.title.id);
      }

      setNotice(`${transactionalCount} baixa(s) conciliada(s) persistida(s) transacionalmente.${failures.length ? ` ${failures.length} falha(s): ${failures.slice(0, 3).join("; ")}` : ""}`);
      await refreshTitlesAndRecordsFromServer();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha ao persistir baixas.");
      if (settledIds.size > 0) await refreshTitlesAndRecordsFromServer();
    }
  
    });
  }

  async function handleConfirmSingleTitleSettlement(titleId: string, statementRecordId?: string) {
    return withCriticalOperation("Baixa individual de título", async () => {
    if (!canConfirmBankLinkedSettlement(membershipRole)) {
      setNotice("Ação bloqueada: apenas Owner, Admin ou Operador pode confirmar baixas vinculadas ao extrato.");
      return;
    }
    const targetTitle = titles.find((t) => t.id === titleId);
    if (!targetTitle) return;
    if (!window.confirm(`Confirmar baixa do título ${targetTitle.documentNumber} com casamento exato?`)) { setNotice("Baixa cancelada."); return; }

    const match = matches.find((m) => m.title.id === titleId);
    const stRecord = (statementRecordId ? records.find((r) => r.id === statementRecordId) : undefined) || match?.statementRecord;
    const justification = stRecord ? matchMemory(stRecord, targetTitle) : `Baixa do título ${targetTitle.documentNumber} confirmada pelo operador.`;
    if (!canUseTransactionalBankAllocation(targetTitle, stRecord)) {
      setNotice("Este título não possui movimento bancário elegível. A baixa manual ou divergente exige justificativa e deve usar o fluxo próprio de baixa manual.");
      return;
    }

    try {
      const response = await fetch(`/api/reconciliation/bank-suggestions/confirm?organizationId=${encodeURIComponent(organizationId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...buildBankAllocationRequest(targetTitle, stRecord), justification })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.error || "Falha ao persistir baixa conciliada. Nenhum fallback não transacional foi executado.");
      }

      setNotice(`Baixa conciliada do título ${targetTitle.documentNumber} persistida transacionalmente.`);
      await refreshTitlesAndRecordsFromServer();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha ao persistir baixa.");
    }
  
    });
  }

  /** Lote da mesa já confirmado na prévia: item a item, um erro não trava
   *  o lote, memória de raciocínio por item, refresh uma vez no fim. */
  async function handleConfirmBatchTitleSettlements(
    items: Array<{ titleId: string; statementRecordId: string }>
  ): Promise<Array<{ titleId: string; ok: boolean; error?: string }>> {
    if (!canApproveBatchSettlement(membershipRole)) {
      return items.map((item) => ({ titleId: item.titleId, ok: false, error: "Baixa em lote exige Owner ou Admin." }));
    }
    const results: Array<{ titleId: string; ok: boolean; error?: string }> = [];
    for (const item of items) {
      const targetTitle = titles.find((t) => t.id === item.titleId);
      const stRecord = records.find((r) => r.id === item.statementRecordId);
      if (!targetTitle || !stRecord) {
        results.push({ titleId: item.titleId, ok: false, error: "Título ou movimento não encontrado — sincronize e tente de novo." });
        continue;
      }
      if (!canUseTransactionalBankAllocation(targetTitle, stRecord)) {
        results.push({ titleId: item.titleId, ok: false, error: `Título ${targetTitle.documentNumber}: valor não cabe no saldo atual.` });
        continue;
      }
      try {
        const response = await fetch(`/api/reconciliation/bank-suggestions/confirm?organizationId=${encodeURIComponent(organizationId)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...buildBankAllocationRequest(targetTitle, stRecord), justification: matchMemory(stRecord, targetTitle) })
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || "Falha ao confirmar a baixa.");
        results.push({ titleId: item.titleId, ok: true });
      } catch (error) {
        results.push({ titleId: item.titleId, ok: false, error: `Título ${targetTitle.documentNumber}: ${error instanceof Error ? error.message : "falha ao confirmar"}` });
      }
    }
    if (results.some((r) => r.ok)) await refreshTitlesAndRecordsFromServer();
    return results;
  }

  async function handleImportProofsFileData(file: File) {
    try {
      const text = await file.text();
      const result = parseDeliveryCsv(text);
      if (result.errors.length > 0) {
        setNotice(`Aviso na importação de canhotos: ${result.errors[0]}`);
        return;
      }
      if (!result.proofs.length) {
        setNotice("Nenhum comprovante válido foi encontrado no arquivo.");
        return;
      }
      const response = await fetch(`/api/proofs?organizationId=${encodeURIComponent(organizationId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proofs: result.proofs })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Falha ao importar canhotos.");
      const refresh = await fetch(`/api/proofs?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" });
      const refreshed = await refresh.json().catch(() => ({}));
      if (!refresh.ok || !Array.isArray(refreshed.proofs)) {
        throw new Error("Os comprovantes foram enviados, mas não foi possível confirmar a leitura dos dados persistidos. Atualize a tela.");
      }
      setProofs(refreshed.proofs);
      setNotice(`${payload.insertedCount ?? 0} comprovante(s) importado(s) e confirmados no banco da organização.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha ao importar canhotos.");
    }
  }

  function handleExportBlindageReport() {
    if (!proofs.length) {
      setNotice("Não há canhotos ou notas registradas para exportar o protocolo.");
      return;
    }
    try {
      const csvContent = generateDeliveryBlindageCsv(proofs, evaluations);
      if (!csvContent.trim()) throw new Error("O relatório não gerou conteúdo. Nenhum arquivo foi baixado.");
      const blob = new Blob(["\uFEFF", csvContent], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const dateStr = new Date().toISOString().slice(0, 10);
      anchor.href = url;
      anchor.download = `protocolo_blindagem_canhotos_${dateStr}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(`Relatório CSV exportado (${evaluations.length} registros analisados). O arquivo não constitui parecer jurídico nem comprova autenticidade documental.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha ao gerar o relatório de evidências.");
    }
  }

  async function handleLoadSampleProofs() {
    try {
      const response = await fetch(`/api/proofs?organizationId=${encodeURIComponent(organizationId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proofs: INITIAL_SAMPLE_PROOFS })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Falha ao carregar insumos de canhotos.");
      setNotice(`${payload.insertedCount ?? INITIAL_SAMPLE_PROOFS.length} comprovante(s) de homologação carregado(s).`);
      const refresh = await fetch(`/api/proofs?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" });
      const refreshed = await refresh.json();
      if (refresh.ok && Array.isArray(refreshed.proofs) && refreshed.proofs.length > 0) {
        setProofs(refreshed.proofs);
      } else {
        setProofs(INITIAL_SAMPLE_PROOFS);
      }
    } catch {
      setProofs(INITIAL_SAMPLE_PROOFS);
      setNotice("Insumos de homologação de canhotos carregados para a sessão atual.");
    }
  }

  async function handleConfirmReceipt(proofId: string) {
    const proof = proofs.find((item) => item.id === proofId);
    if (!proof) {
      setNotice("Comprovante não encontrado nesta sessão.");
      return;
    }
    if (!proof.deliveryDate || !proof.receiverName?.trim() || !proof.receiverDocument?.trim() || !proof.proofFileUrl?.trim()) {
      setNotice("Conferência bloqueada: informe data de entrega, nome, documento do recebedor e referência do arquivo de evidência original. O sistema não pode inventar esses dados.");
      return;
    }
    try {
      const response = await fetch(`/api/proofs/${proofId}?organizationId=${encodeURIComponent(organizationId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "comprovado",
          deliveryDate: proof.deliveryDate,
          receiverName: proof.receiverName,
          receiverDocument: proof.receiverDocument,
          proofFileUrl: proof.proofFileUrl
        })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Falha ao atualizar canhoto.");
      setProofs((curr) =>
        curr.map((item) => item.id === proofId
          ? { ...item, status: "comprovado" }
          : item)
      );
      setNotice("Conferência registrada com sucesso no servidor.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha ao atualizar canhoto.");
    }
  }

  function handleParseWhatsApp() {
    if (!whatsAppText.trim()) {
      setNotice("Cole ou digite a mensagem de WhatsApp antes de processar.");
      return;
    }
    const result = parseWhatsAppOrderMessage(whatsAppText);
    setParsedPreview(result);
    setNotice(`Mensagem decifrada: ${result.customerName} (${result.totalBoxes} caixas identificadas).`);
  }

  async function handleConfirmParsedOrder() {
    if (!parsedPreview) return;
    try {
      const response = await fetch(`/api/orders?organizationId=${encodeURIComponent(organizationId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orders: [parsedPreview] })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Falha ao persistir pedido.");
      setNotice(`Pedido de ${parsedPreview.customerName} persistido com sucesso.`);
      const refresh = await fetch(`/api/orders?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" });
      const refreshed = await refresh.json();
      if (refresh.ok) setOrders(Array.isArray(refreshed.orders) ? refreshed.orders : []);
      setParsedPreview(null);
      setWhatsAppText("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha ao persistir pedido.");
    }
  }

  function handleExportOmieSalesOrders() {
    if (!orders.length) {
      setNotice("Não há pedidos estruturados para exportar.");
      return;
    }
    try {
      const csvContent = generateOmieSalesOrderCsv(orders);
      if (!csvContent.trim()) throw new Error("A exportação não gerou conteúdo. Nenhum arquivo foi baixado.");
      const blob = new Blob(["\uFEFF", csvContent], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const dateStr = new Date().toISOString().slice(0, 10);
      anchor.href = url;
      anchor.download = `pedidos_vendas_omie_hub_acai_${dateStr}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(`Arquivo de Pedidos de Venda exportado com sucesso para o Omie (${orders.length} pedidos).`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha ao gerar o CSV de pedidos para o Omie.");
    }
  }


  return {
    section, setSection, activeModule, setActiveModule, sectionRef, navigateTo, accountIdFromUrl, clearAccountFilter,
    canViewProjectPortfolio, startSignOutTransition,
    records, setRecords, pendingReconciliationIds, setPendingReconciliationIds,
    isLoadingRecords, isImporting, pendingImport, pendingMetadata, importErrors,
    fileName, detectedColumns, omieRecords, setOmieRecords,
    simulatedRole, setSimulatedRole, effectiveRole, isSuperAdmin,
    period, setPeriod, customStartDate, setCustomStartDate, customEndDate, setCustomEndDate,
    isFeedbackOpen, setIsFeedbackOpen, handlePeriodChange,
    notice, setNotice, inputRef, pendingFileRef,
    currentOrgId, companyName, setCompanyName,
    companyLogoUrl, setCompanyLogoUrl, currentUserEmail,
    isConfigOpen, setIsConfigOpen, isTourOpen, setIsTourOpen,
    theme, setTheme, toggleTheme, brandColor, setBrandColor,
    organizationPreset, enabledModules, setEnabledModules, modulesResolved, setModulesResolved,
    titles, setTitles, proofs, setProofs, orders, setOrders,
    whatsAppText, setWhatsAppText, parsedPreview, setParsedPreview, isSyncingOmie,
    handleSaveCompanyConfig, resetSession, confirmReset, setConfirmReset, confirmResetSession,
    filteredRecords, deliveryMetrics, evaluations, hubAcaiMetrics, totals,
    matches, matchStats, opsStats, opsStatsLoading,
    cancelImport, handleExportOmie, persistImportedTitles,
    pendingMapperFile, setPendingMapperFile, reverseImportResult, setReverseImportResult,
    handleExportBatchSettlement,
    handleExportBlindageReport, handleParseWhatsApp, handleExportOmieSalesOrders,
    confirmImport, handleConfirmParsedOrder, handleConfirmReceipt,
    handleConfirmSettlementInSession, handleConfirmSingleTitleSettlement, handleConfirmBatchTitleSettlements, handleFile, handleImportProofsFileData,
    handleImportTitlesFileData, handleLoadSampleProofs, handleLogoUploadFile,
    handleOmieImportPersist, handleReconciliationDecision, handleReconciliationDecisionsBatch, handleSyncOmieTitles
  };
}
