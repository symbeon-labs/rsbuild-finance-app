"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { NavSection } from "@/app/types/workspace";
import { formatDatePtBr } from "@/lib/date-format";

type ProjectSummary = {
  id: string;
  project_key: string;
  name: string;
  client_display_name: string;
  status: string;
  project_sprints: Array<{
    id: string;
    sprint_number: number;
    title: string;
    status: string;
    start_date: string | null;
    end_date: string | null;
    project_tasks: Array<{ id: string; status: string; title: string }>;
  }>;
  project_dependencies: Array<{
    id: string;
    title: string;
    status: string;
    dependency_type: string;
    responsible_label: string;
    due_date: string | null;
  }>;
};

type OrgOpsMetrics = {
  titlesPending: number;
  titlesTotal: number;
  proofsPending: number;
  proofsTotal: number;
  ordersCount: number;
  settlementsCount: number;
  settlementsAmount30d: number;
  recordsPending: number;
  recordsConciliado: number;
  erpMovementsCount: number;
  membersCount: number;
  pendingInvitations: number;
  auditEvents7d: number;
  accessDenied7d: number;
  lastActivityAt: string | null;
};

interface HoldingOverviewCockpitProps {
  onNavigateToTab: (tab: NavSection) => void;
  userRole?: string;
  userFullName?: string;
}

const PROJECT_TO_ORG: Record<string, string> = {
  "mundo-do-sabor": "c5356414-adce-4fdc-941b-15cfe26b991e",
  "hub-acai": "ff3cdab7-3b25-4ea7-aabf-5ae4f9cd9a76",
};

const PROJECT_ACCENT: Record<string, string> = {
  "mundo-do-sabor": "#2563EB",
  "hub-acai": "#7C3AED",
};

const PROJECT_BADGE: Record<string, { label: string; bg: string; text: string }> = {
  "mundo-do-sabor": { label: "FRENTE A · INDÚSTRIA ALIMENTÍCIA", bg: "rgba(37, 99, 235, 0.12)", text: "#3B82F6" },
  "hub-acai": { label: "FRENTE B · DISTRIBUIÇÃO & EXPEDIÇÃO", bg: "rgba(124, 58, 237, 0.12)", text: "#8B5CF6" },
};

export function HoldingOverviewCockpit({
  onNavigateToTab,
  userRole = "owner",
  userFullName = "Diretoria"
}: HoldingOverviewCockpitProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [opsByOrg, setOpsByOrg] = useState<Record<string, OrgOpsMetrics>>({});
  const [loading, setLoading] = useState(true);
  const [portfolioError, setPortfolioError] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("Todos");

  useEffect(() => {
    async function loadOps() {
      try {
        const res = await fetch("/api/observability/summary", { cache: "no-store" });
        if (res.ok) {
          const payload = await res.json();
          const map: Record<string, OrgOpsMetrics> = {};
          for (const org of payload.organizations ?? []) map[org.id] = org;
          setOpsByOrg(map);
        }
      } catch (err) {
        console.error("Falha ao carregar observabilidade:", err);
      }
    }
    loadOps();
  }, []);

  useEffect(() => {
    async function loadPortfolio() {
      try {
        const res = await fetch("/api/projects", { cache: "no-store" });
        if (!res.ok) throw new Error(`Portfolio request failed: ${res.status}`);
        const payload = await res.json();
        if (!Array.isArray(payload.projects)) {
          throw new Error("Resposta inválida ao carregar o portfólio.");
        }
        setProjects(payload.projects);
      } catch (err) {
        console.error("Falha ao carregar portfólio no cockpit:", err);
        setPortfolioError(true);
      } finally {
        setLoading(false);
      }
    }
    void loadPortfolio();
  }, []);

  function handleSwitchToOrg(orgId: string) {
    startTransition(() => {
      document.cookie = `rsbuild_selected_org=${encodeURIComponent(orgId)}; path=/; max-age=31536000; SameSite=Lax`;
      document.cookie = `rsbuild_last_org_id=${encodeURIComponent(orgId)}; path=/; max-age=31536000; SameSite=Lax`;
      try {
        localStorage.setItem("rsbuild_selected_organization", orgId);
      } catch {}
      router.push(`/?organizationId=${encodeURIComponent(orgId)}&tab=visao-geral`);
    });
  }

  // Métricas Consolidadas
  const allSprints = projects.flatMap((project) => project.project_sprints ?? []);
  const totalSprints = allSprints.length;
  const activeSprints = allSprints.filter((sprint) => sprint.status === "in_progress").length;
  const allTasks = allSprints.flatMap((sprint) => sprint.project_tasks ?? []);
  const doneTasks = allTasks.filter((task) => task.status === "done").length;
  const allDependencies = projects.flatMap((project) => project.project_dependencies ?? []);
  const waitingDeps = allDependencies.filter((dependency) =>
    dependency.status === "waiting" || dependency.status === "open"
  ).length;
  const metricValue = (value: number) => loading ? "…" : portfolioError ? "—" : value;

  const STATUS_FILTER_OPTIONS = ["Todos", "Em Andamento", "Concluído", "Planejamento"];

  const filteredProjects = projects.filter((p) => {
    const matchesSearch =
      !searchTerm ||
      p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.client_display_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.project_key.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus =
      statusFilter === "Todos" ||
      (statusFilter === "Em Andamento" && p.status === "in_progress") ||
      (statusFilter === "Concluído" && p.status === "done") ||
      (statusFilter === "Planejamento" && p.status === "planning");
    return matchesSearch && matchesStatus;
  });

  void userRole;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px", paddingBottom: "40px" }}>
      {/* 1. HERO HEADER: VISÃO DE COMANDO */}
      <div className="cockpit-hero">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "6px" }}>
            <span
              style={{
                fontSize: "10px",
                fontWeight: 800,
                letterSpacing: "0.8px",
                textTransform: "uppercase",
                background: "var(--rsbuild-terracotta, #B5583C)",
                color: "#FFFFFF",
                padding: "3px 8px",
                borderRadius: "4px"
              }}
            >
              Holding Cockpit · Ciclo 01
            </span>
            <span style={{ fontSize: "12px", color: "var(--muted)" }}>
              Sessão de Governança Ativa
            </span>
          </div>
          <h1 style={{ fontSize: "24px", fontWeight: 700, margin: 0, color: "var(--ink)" }}>
            Central de Controle &amp; Observabilidade RSBUILD
          </h1>
          <p style={{ fontSize: "14px", color: "var(--muted)", margin: "4px 0 0" }}>
            Monitoramento executivo de frentes operacionais, esteira de homologação e fluxo de insumos críticos.
          </p>
        </div>

        <div className="holding-header-actions">
          <button
            type="button"
            onClick={() => onNavigateToTab("projetos")}
            className="secondary-button"
            style={{ display: "flex", alignItems: "center", gap: "6px", height: "38px" }}
          >
            <span>▦</span>
            <span>Portfólio de Sprints</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab("agentes")}
            className="primary-button"
            style={{ display: "flex", alignItems: "center", gap: "6px", height: "38px" }}
            title="RS Guardião · Governança Cognitiva & Auditoria Pericial"
          >
            <span>🛡️</span>
            <span>RS Guardião</span>
          </button>
        </div>
      </div>

      {/* 2. PULSO EXECUTIVO — indicadores derivados exclusivamente do portfólio carregado */}
      <section aria-label="Indicadores executivos" className="holding-kpi-grid">
        <article className="card cockpit-card holding-kpi-card">
          <span className="holding-kpi-label">PROJETOS NO PORTFÓLIO</span>
          <strong className="holding-kpi-value">{metricValue(projects.length)}</strong>
          <span className="holding-kpi-detail">Projetos retornados pela API institucional</span>
        </article>
        <article className="card cockpit-card holding-kpi-card">
          <span className="holding-kpi-label">SPRINTS EM EXECUÇÃO</span>
          <strong className="holding-kpi-value">{metricValue(activeSprints)}</strong>
          <span className="holding-kpi-detail">{metricValue(totalSprints)} sprints no total</span>
        </article>
        <article className="card cockpit-card holding-kpi-card">
          <span className="holding-kpi-label">ENTREGAS CONCLUÍDAS</span>
          <strong className="holding-kpi-value">{metricValue(doneTasks)}</strong>
          <span className="holding-kpi-detail">{metricValue(allTasks.length)} tarefas no portfólio</span>
        </article>
        <article className="card cockpit-card holding-kpi-card">
          <span className="holding-kpi-label">DEPENDÊNCIAS PENDENTES</span>
          <strong className="holding-kpi-value" data-attention={waitingDeps > 0}>
            {metricValue(waitingDeps)}
          </strong>
          <span className="holding-kpi-detail">Dependências em aberto ou aguardando</span>
        </article>
      </section>

      {/* 3. RADAR DE EMPRESAS INTEGRADAS (CARDS DINÂMICOS) */}
      <div>
        <div className="holding-section-heading">
          <div>
            <h2 style={{ fontSize: "18px", fontWeight: 700, margin: 0, color: "var(--ink)" }}>Empresas Integradas no Ecossistema</h2>
            <p style={{ fontSize: "13px", color: "var(--muted)", margin: "2px 0 0" }}>
              Acesso direto aos ambientes operacionais e status executivo do Ciclo 01
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateToTab("torre-controle")}
            className="secondary-button"
            style={{ fontSize: "11px", display: "flex", alignItems: "center", gap: "5px" }}
          >
            <span>＋</span>
            <span>Avaliar nova integração</span>
          </button>
        </div>

        {/* Busca e Filtros */}
        <div className="holding-toolbar">
          <input
            type="text"
            placeholder="Buscar por empresa ou projeto..."
            aria-label="Buscar por empresa ou projeto"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{
              flex: 1,
              minWidth: "200px",
              height: "36px",
              border: "1px solid var(--line)",
              borderRadius: "6px",
              padding: "0 12px",
              fontSize: "12px",
              background: "var(--bg)",
              color: "var(--ink)"
            }}
          />
          <div style={{ display: "flex", gap: "6px" }}>
            {STATUS_FILTER_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setStatusFilter(opt)}
                aria-pressed={statusFilter === opt}
                style={{
                  padding: "5px 12px",
                  borderRadius: "20px",
                  fontSize: "11px",
                  fontWeight: 600,
                  border: statusFilter === opt ? "1.5px solid var(--rsbuild-terracotta)" : "1px solid var(--line)",
                  background: statusFilter === opt ? "var(--rsbuild-terracotta-soft, rgba(181,88,60,0.08))" : "transparent",
                  color: statusFilter === opt ? "var(--rsbuild-terracotta)" : "var(--muted)",
                  cursor: "pointer"
                }}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>

        {/* Loading */}
        {loading && (
          <div style={{ display: "flex", justifyContent: "center", padding: "40px", color: "var(--muted)", fontSize: "13px" }}>
            <span>Carregando portfólio de projetos...</span>
          </div>
        )}

        {/* Empty state */}
        {!loading && portfolioError && (
          <div className="holding-data-state" role="alert">
            Não foi possível carregar o portfólio. Os indicadores foram ocultados para evitar a exibição de dados desatualizados.
          </div>
        )}
        {!loading && !portfolioError && filteredProjects.length === 0 && (
          <div className="holding-data-state" role="status">
            {projects.length === 0
              ? "Nenhum projeto foi retornado para este contexto institucional."
              : "Nenhum projeto corresponde aos filtros selecionados."}
          </div>
        )}

        {/* Dynamic Project Cards */}
        {!loading && filteredProjects.length > 0 && (
          <div className="holding-project-grid">
            {filteredProjects.map((project) => {
              const activeSprint =
                project.project_sprints?.find((s) => s.status === "in_progress") ||
                project.project_sprints?.[0];
              const projectAllTasks = project.project_sprints?.flatMap((s) => s.project_tasks) || [];
              const projectDoneTasks = projectAllTasks.filter((t) => t.status === "done").length;
              const pct =
                projectAllTasks.length > 0
                  ? Math.round((projectDoneTasks / projectAllTasks.length) * 100)
                  : 0;
              const blockingDeps = (project.project_dependencies || []).filter(
                (d) => d.status === "waiting" || d.status === "open"
              );
              const orgId = PROJECT_TO_ORG[project.project_key] || "";
              const ops = orgId ? opsByOrg[orgId] : undefined;
              const accent = PROJECT_ACCENT[project.project_key] || "#6B7280";
              const badge = PROJECT_BADGE[project.project_key];

              return (
                <div
                  key={project.id}
                  className="card cockpit-card"
                  style={{
                    padding: "24px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "18px",
                    borderTop: `4px solid ${accent}`
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                    <div>
                      {badge && (
                        <span
                          style={{
                            fontSize: "10px",
                            fontWeight: 700,
                            letterSpacing: "0.6px",
                            color: badge.text,
                            background: badge.bg,
                            padding: "3px 8px",
                            borderRadius: "4px"
                          }}
                        >
                          {badge.label}
                        </span>
                      )}
                      <h3 style={{ fontSize: "20px", fontWeight: 700, margin: "8px 0 4px", color: "var(--ink)" }}>
                        {project.name}
                      </h3>
                      <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                        {project.client_display_name}
                      </span>
                    </div>
                    {activeSprint && (
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: 700,
                          padding: "4px 10px",
                          borderRadius: "20px",
                          background: "rgba(16, 185, 129, 0.15)",
                          color: "#10B981",
                          whiteSpace: "nowrap"
                        }}
                      >
                        ● Sprint {activeSprint.title || `#${activeSprint.sprint_number}`} Ativa
                      </span>
                    )}
                  </div>

                  {/* Progresso */}
                  <div
                    style={{
                      background: "var(--surface-raised, rgba(0,0,0,0.02))",
                      padding: "14px 16px",
                      borderRadius: "8px",
                      border: "1px solid var(--line)"
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "8px" }}>
                      <strong style={{ color: "var(--ink)" }}>
                        {activeSprint ? (activeSprint.title || `Sprint #${activeSprint.sprint_number}`) : "Sem sprint ativa"}
                      </strong>
                      <span style={{ color: accent, fontWeight: 600 }}>{pct}% concluída</span>
                    </div>
                    <div
                      style={{
                        height: "6px",
                        background: "var(--line, rgba(0,0,0,0.08))",
                        borderRadius: "3px",
                        overflow: "hidden"
                      }}
                    >
                      <div style={{ width: `${pct}%`, height: "100%", background: accent, borderRadius: "3px" }} />
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "var(--muted)", marginTop: "6px" }}>
                      <span>{projectDoneTasks} de {projectAllTasks.length} tarefas concluídas</span>
                      {activeSprint?.start_date && activeSprint?.end_date && (
                        <span>
                          {formatDatePtBr(activeSprint.start_date)} a {formatDatePtBr(activeSprint.end_date)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Dependências bloqueantes */}
                  {blockingDeps.length > 0 && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "10px",
                        padding: "10px 14px",
                        borderRadius: "6px",
                        background: "rgba(245, 158, 11, 0.12)",
                        border: "1px solid rgba(245, 158, 11, 0.35)",
                        fontSize: "12px",
                        color: "var(--ink)"
                      }}
                    >
                      <span style={{ fontSize: "16px" }}>⚠️</span>
                      <div>
                        <strong style={{ color: "#F59E0B" }}>{blockingDeps.length} dependência{blockingDeps.length > 1 ? "s" : ""} aguardando:</strong>{" "}
                        <span style={{ color: "var(--ink)" }}>
                          {blockingDeps[0].title}
                          {blockingDeps.length > 1 ? ` e mais ${blockingDeps.length - 1}` : ""}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Observabilidade operacional (cross-tenant, somente leitura) */}
                  {ops && (
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                        gap: "8px",
                        padding: "12px 14px",
                        borderRadius: "8px",
                        background: "var(--surface-raised, rgba(0,0,0,0.02))",
                        border: "1px solid var(--line)"
                      }}
                    >
                      {[
                        { label: "Títulos pendentes", value: ops.titlesPending, warn: ops.titlesPending > 0 },
                        { label: "Baixas (30d)", value: ops.settlementsCount, warn: false },
                        { label: "Pedidos", value: ops.ordersCount, warn: false },
                        { label: "Eventos 7d", value: ops.auditEvents7d, warn: ops.accessDenied7d > 0 }
                      ].map((m) => (
                        <div key={m.label} style={{ textAlign: "center" }}>
                          <div style={{ fontSize: "16px", fontWeight: 800, color: m.warn ? "#F59E0B" : "var(--ink)" }}>
                            {m.value}
                          </div>
                          <div style={{ fontSize: "10px", color: "var(--muted)", letterSpacing: "0.3px" }}>
                            {m.label.toUpperCase()}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Botões de Ação */}
                  <div style={{ display: "flex", gap: "10px", marginTop: "auto" }}>
                    {orgId ? (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleSwitchToOrg(orgId)}
                        className="primary-button"
                        style={{
                          flex: 1,
                          background: accent,
                          borderColor: accent,
                          height: "40px",
                          fontSize: "13px",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: "6px"
                        }}
                      >
                        <span>Acessar Workspace {project.name}</span>
                        <span>→</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => onNavigateToTab("projetos")}
                      className="secondary-button"
                      style={{ height: "40px", fontSize: "12px" }}
                    >
                      Ver Sprints
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* + Avaliar nova integração CTA */}
        <div
          style={{
            border: "1.5px dashed rgba(181,88,60,0.3)",
            borderRadius: "12px",
            padding: "24px",
            textAlign: "center",
            color: "var(--muted)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "12px",
            marginTop: "20px"
          }}
        >
          <span style={{ fontSize: "28px" }}>＋</span>
          <div>
            <strong style={{ display: "block", color: "var(--ink)", fontSize: "14px" }}>Avaliar nova integração ao Ecossistema</strong>
            <span style={{ fontSize: "12px" }}>Inicie a qualificação institucional, técnica e operacional de uma nova organização</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigateToTab("torre-controle")}
            style={{ padding: "8px 20px", borderRadius: "6px", border: "1px solid rgba(181,88,60,0.3)", background: "rgba(181,88,60,0.06)", color: "var(--rsbuild-terracotta, #B5583C)", fontSize: "12px", fontWeight: 600, cursor: "pointer" }}
          >
            Iniciar avaliação
          </button>
        </div>
      </div>

      {/* 4. GOVERNANÇA DE PRONTIDÃO E LIBERAÇÃO OPERACIONAL */}
      <section className="card cockpit-card" style={{ padding: 24 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap", marginBottom: 18 }}>
          <div style={{ maxWidth: 760 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
              <span style={{ fontSize: 14 }}>◈</span>
              <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "1.2px", color: "var(--rsbuild-terracotta)" }}>GOVERNANÇA DE PORTFÓLIO · RSBUILD OS</span>
            </div>
            <h3 style={{ fontSize: 19, fontWeight: 750, margin: 0, color: "var(--ink)" }}>
              Portões de Prontidão & Liberação Operacional
            </h3>
            <p style={{ fontSize: 12, lineHeight: 1.55, color: "var(--muted)", margin: "6px 0 0" }}>
              Cada organização percorre etapas verificáveis antes de acessar capacidades em operação. A RSBUILD mantém a decisão de entrada, os critérios de aceite e a autorização final; os responsáveis do cliente participam da validação sem assumir a governança da plataforma.
            </p>
          </div>
          <span style={{ fontSize: 10, fontWeight: 800, padding: "6px 10px", borderRadius: 6, background: "var(--rsbuild-terracotta-soft, rgba(181,88,60,.1))", color: "var(--rsbuild-terracotta)" }}>
            HUMAN-IN-THE-LOOP · CONTROLE HUMANO
          </span>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
          {([
            { n: "01", title: "Qualificação institucional", desc: "Identidade da organização, patrocinador, escopo, responsáveis e autorização para avaliação.", output: "Saída: ficha de qualificação", owner: "RSBUILD · Entrada controlada" },
            { n: "02", title: "Enquadramento técnico", desc: "Processos envolvidos, sistemas de origem, integrações, dados, permissões e limites de atuação.", output: "Saída: escopo técnico delimitado", owner: "RSBUILD · Arquitetura & Segurança" },
            { n: "03", title: "Homologação assistida", desc: "Cenários de teste, evidências, critérios de aceite, tratamento de exceções e validação pelos representantes designados.", output: "Saída: evidências e parecer", owner: "Cliente + RSBUILD · Validação conjunta" },
            { n: "04", title: "Autorização operacional", desc: "Revisão dos resultados, riscos residuais, licenças, alçadas e decisão formal de entrada em produção.", output: "Saída: decisão registrada", owner: "RSBUILD · Aprovação final" }
          ]).map((gate) => (
            <article key={gate.n} style={{ padding: 15, border: "1px solid var(--line)", borderRadius: 9, background: "var(--surface)", minWidth: 0 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <span style={{ fontSize: 11, fontWeight: 900, letterSpacing: ".08em", color: "var(--rsbuild-terracotta)" }}>GATE {gate.n}</span>
                <span style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--muted)", opacity: .65 }} />
              </div>
              <strong style={{ display: "block", fontSize: 13, lineHeight: 1.35, color: "var(--ink)" }}>{gate.title}</strong>
              <p style={{ fontSize: 11, lineHeight: 1.55, color: "var(--muted)", minHeight: 68, margin: "7px 0 12px" }}>{gate.desc}</p>
              <div style={{ borderTop: "1px solid var(--line)", paddingTop: 9 }}>
                <span style={{ display: "block", fontSize: 10, fontWeight: 750, color: "var(--ink)" }}>{gate.output}</span>
                <span style={{ display: "block", fontSize: 9, lineHeight: 1.4, color: "var(--muted)", marginTop: 5 }}>{gate.owner}</span>
              </div>
            </article>
          ))}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginTop: 16, padding: "12px 14px", borderRadius: 8, background: "var(--surface-raised, rgba(0,0,0,.02))", border: "1px solid var(--line)" }}>
          <div>
            <strong style={{ display: "block", fontSize: 11, color: "var(--ink)" }}>Princípio de liberação</strong>
            <span style={{ display: "block", fontSize: 10, lineHeight: 1.5, color: "var(--muted)", marginTop: 3 }}>Nenhuma capacidade é liberada apenas por conclusão de teste. A ativação depende de evidência suficiente, aceite delimitado e autorização formal da RSBUILD.</span>
          </div>
          <button type="button" className="secondary-button" onClick={() => onNavigateToTab("torre-controle")} style={{ flex: "0 0 auto", fontSize: 11 }}>
            Abrir governança & controles →
          </button>
        </div>
      </section>

      {/* 5. FOOTER DE GOVERNANÇA & SEGURANÇA */}
      <footer className="holding-governance-footer">
        <strong>Transparência dos indicadores</strong>
        <span>
          Os números desta visão são calculados a partir do portfólio retornado pela API institucional.
          Falhas de consulta são apresentadas como indisponibilidade, nunca como zero ou valores de referência.
        </span>
      </footer>
    </div>
  );
}
