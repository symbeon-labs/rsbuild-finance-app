"use client";

import React, { Fragment } from "react";
import { formatDatePtBr } from "@/lib/date-format";
import { ORGANIZATION_PRESETS } from "@/app/types/workspace";
import { deriveAccessibleAccent } from "@/lib/color-contrast";
import { DateField } from "@/app/components/ui/date-field";
import { useProjectPortfolio } from "./portfolio/use-project-portfolio";
import { SprintDetailPanel } from "./portfolio/sprint-detail";
import { ProjectDateEditor } from "./portfolio/date-editor";
import { EngineeringLinksPanel } from "./portfolio/engineering-links";
import {
  dependencyTypeLabels,
  priorityBadges,
  statusLabels,
  type Project
} from "./portfolio/shared";

function formatProjectCurrency(amountMinor: number, currency?: string | null) {
  const candidate = typeof currency === "string" ? currency.trim().toUpperCase() : "";
  const code = /^[A-Z]{3}$/.test(candidate) ? candidate : "BRL";
  try {
    return (amountMinor / 100).toLocaleString("pt-BR", { style: "currency", currency: code });
  } catch {
    return (amountMinor / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }
}

export function ProjectPortfolioView() {
  const ctx = useProjectPortfolio();
  const {
    projects, loading, error, setError,
    selectedProjectId, setSelectedProjectId,
    selectedSprintId, setSelectedSprintId,
    viewMode, setViewMode,
    creatingSprintFor, setCreatingSprintFor,
    sprintTitle, setSprintTitle, sprintObjective, setSprintObjective,
    sprintCompletionCriteria, setSprintCompletionCriteria,
    sprintStart, setSprintStart, sprintEnd, setSprintEnd, savingSprint,
    creatingTaskFor, setCreatingTaskFor,
    taskTitle, setTaskTitle, taskDescription, setTaskDescription,
    taskAcceptanceCriteria, setTaskAcceptanceCriteria,
    taskResponsibleLabel, setTaskResponsibleLabel,
    taskPriority, setTaskPriority, savingTask,
    showDependencyForm, setShowDependencyForm,
    dependencyTitle, setDependencyTitle, dependencyDescription, setDependencyDescription,
    dependencyType, setDependencyType, dependencyResponsible, setDependencyResponsible,
    dependencyDueDate, setDependencyDueDate, savingDependency,
    creatingDeliverableFor, setCreatingDeliverableFor,
    deliverableTitle, setDeliverableTitle, deliverableDescription, setDeliverableDescription,
    deliverableAcceptance, setDeliverableAcceptance, deliverableVersion, setDeliverableVersion,
    deliverableUrl, setDeliverableUrl, savingDeliverable,
    statusUpdatingFor, setStatusUpdatingFor,
    loadProjects, selectedProject, selectedSprint,
    handleCreateSprint, handleCreateTask, updateSprintStatus, updateDependencyStatus,
    updateTaskStatus, handleCreateDeliverable, handleCreateDependency,
    totalSprints, totalTasks, completedTasks, completionRate
  } = ctx;
  const canContribute = selectedProject?.can_contribute === true;
  // Shared edit permission used by engineering links in the current main-branch view.
  const canManage = canContribute;
  const [editingDatesFor, setEditingDatesFor] = React.useState<string | null>(null);
  return (
    <>
      {/* 1. CABEÇALHO DO PORTFÓLIO */}
      <div className="page-heading">
        <div>
          <div className="eyebrow">PORTFÓLIO OPERACIONAL</div>
          <h1>Projetos e Sprints</h1>
          <p>Visão de execução conectada das frentes atendidas pelo ecossistema RSBUILD.</p>
        </div>
        <div style={{ display: "flex", gap: "10px" }}>
          <div
            style={{
              display: "inline-flex",
              borderRadius: "6px",
              border: "1px solid var(--line)",
              padding: "2px",
              background: "var(--surface-raised, rgba(0,0,0,0.02))"
            }}
          >
            <button
              type="button"
              onClick={() => setViewMode("pipeline")}
              style={{
                border: "none",
                background: viewMode === "pipeline" ? "var(--surface)" : "transparent",
                color: viewMode === "pipeline" ? "var(--rsbuild-terracotta)" : "var(--muted)",
                fontWeight: viewMode === "pipeline" ? 700 : 500,
                fontSize: "12px",
                padding: "6px 12px",
                borderRadius: "4px",
                boxShadow: viewMode === "pipeline" ? "0 1px 3px rgba(0,0,0,0.08)" : "none"
              }}
            >
              ☍ Fluxo de Sprints (Pipeline)
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              style={{
                border: "none",
                background: viewMode === "list" ? "var(--surface)" : "transparent",
                color: viewMode === "list" ? "var(--rsbuild-terracotta)" : "var(--muted)",
                fontWeight: viewMode === "list" ? 700 : 500,
                fontSize: "12px",
                padding: "6px 12px",
                borderRadius: "4px",
                boxShadow: viewMode === "list" ? "0 1px 3px rgba(0,0,0,0.08)" : "none"
              }}
            >
              ☰ Lista Detalhada
            </button>
          </div>
          <button className="secondary-button" type="button" onClick={() => void loadProjects()} disabled={loading}>
            Atualizar portfólio
          </button>
        </div>
      </div>

      {/* 2. MÉTRICAS CONSOLIDADAS */}
      <div className="metric-grid">
        <div className="panel">
          <div className="eyebrow">PROJETOS VISÍVEIS</div>
          <h2>{projects.length}</h2>
          <p className="muted">Conforme suas permissões</p>
        </div>
        <div className="panel">
          <div className="eyebrow">SPRINTS</div>
          <h2>{totalSprints}</h2>
          <p className="muted">Planejadas e em execução</p>
        </div>
        <div className="panel">
          <div className="eyebrow">ATIVIDADES</div>
          <h2>{totalTasks}</h2>
          <p className="muted">Registradas nas sprints</p>
        </div>
        <div className="panel">
          <div className="eyebrow">CONCLUSÃO</div>
          <h2>{totalTasks ? `${completionRate}%` : "—"}</h2>
          <p className="muted">{completedTasks}/{totalTasks} atividades concluídas</p>
        </div>
      </div>

      {error && <div className="notice" role="alert">{error}</div>}

      {loading ? (
        <div className="panel" role="status">Carregando portfólio autorizado...</div>
      ) : projects.length === 0 ? (
        <section className="panel">
          <h2>Nenhum projeto disponível</h2>
          <p>Este workspace ainda não possui projetos associados à sua conta. A RSBUILD administra o portfólio corporativo.</p>
        </section>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          {/* 3. SELETOR DE PROJETO EM ABAS DE ALTO IMPACTO */}
          <div
            style={{
              display: "flex",
              gap: "12px",
              borderBottom: "2px solid var(--line)",
              paddingBottom: "8px",
              overflowX: "auto"
            }}
          >
            {projects.map((project) => {
              const isSelected = selectedProjectId === project.id;
              const slug = project.project_key === "mundo-do-sabor" ? "mundo_sabor" : project.project_key === "hub-acai" ? "hub_acai" : "rsbuild";
              const brandColor = deriveAccessibleAccent(ORGANIZATION_PRESETS.find((preset) => preset.id === slug)?.brandColor ?? "#B5583C").action;
              const pTasks = project.project_sprints.flatMap((s) => s.project_tasks);
              const pDone = pTasks.filter((t) => t.status === "done").length;
              const pRate = pTasks.length > 0 ? Math.round((pDone / pTasks.length) * 100) : 0;

              return (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => setSelectedProjectId(project.id)}
                  style={{
                    background: isSelected ? "var(--surface)" : "transparent",
                    border: isSelected ? `2px solid ${brandColor}` : "1px solid var(--line)",
                    borderRadius: "10px",
                    padding: "12px 18px",
                    cursor: "pointer",
                    textAlign: "left",
                    minWidth: "260px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "6px",
                    boxShadow: isSelected ? "0 4px 14px rgba(0,0,0,0.06)" : "none",
                    position: "relative",
                    transition: "all 0.2s ease"
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span
                      style={{
                        fontSize: "12px",
                        fontWeight: 700,
                        color: brandColor,
                        background: `${brandColor}15`,
                        padding: "2px 7px",
                        borderRadius: "4px"
                      }}
                    >
                      {project.client_display_name}
                    </span>
                    <span style={{ fontSize: "12px", fontWeight: 700, color: pRate === 100 ? "#10B981" : brandColor }}>
                      {pRate}%
                    </span>
                  </div>
                  <strong style={{ fontSize: "14px", color: "var(--foreground)" }}>{project.name}</strong>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", color: "var(--muted)" }}>
                    <span>{project.project_sprints.length} Sprints</span>
                    <span>{pDone}/{pTasks.length} concluídas</span>
                  </div>
                </button>
              );
            })}
          </div>

          {selectedProject && (
            <>
              {/* 4. VISÃO PIPELINE: BLOCOS CONECTADOS COM LINHAS ANIMADAS */}
              {viewMode === "pipeline" ? (
                <section
                  style={{
                    background: "var(--surface)",
                    border: "1px solid var(--line)",
                    borderRadius: "14px",
                    padding: "24px 20px"
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
                    <div>
                      <div className="eyebrow" style={{ color: "var(--rsbuild-terracotta)" }}>
                        {selectedProject.client_display_name} · ESTEIRA DE SPRINTS DO CICLO 01
                      </div>
                      <h2 style={{ fontSize: "20px", margin: "4px 0 0" }}>{selectedProject.name}</h2>
                      <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--muted)" }}>
                        {selectedProject.description}
                      </p>
                    </div>

                    {canManage && (
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button
                          className="secondary-button"
                          type="button"
                          onClick={() => setEditingDatesFor(selectedProject.id)}
                        >
                          Editar datas
                        </button>
                        <button
                          className="primary-button"
                          type="button"
                          onClick={() => setCreatingSprintFor(selectedProject.id)}
                        >
                          ＋ Nova sprint
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Informações de Colaboração B2B */}
                  {(selectedProject.engagement_type === "client" || selectedProject.engagement_type === "collaboration") && (
                    <div className="panel" style={{ marginBottom: "16px", padding: "16px", background: "var(--surface-raised, rgba(0,0,0,0.02))" }}>
                      <h3 style={{ margin: "0 0 12px", fontSize: "14px", fontWeight: 700 }}>📋 Informações do Contrato</h3>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px", fontSize: "13px" }}>
                        <div>
                          <span style={{ color: "var(--muted)" }}>Tipo:</span>
                          <strong style={{ marginLeft: "8px" }}>
                            {selectedProject.engagement_type === "collaboration" ? "🤝 Colaboração B2B" : "👥 Cliente"}
                          </strong>
                        </div>
                        {selectedProject.budget_minor && (
                          <div>
                            <span style={{ color: "var(--muted)" }}>Orçamento:</span>
                            <strong style={{ marginLeft: "8px" }}>
                              {formatProjectCurrency(selectedProject.budget_minor, selectedProject.currency)}
                            </strong>
                          </div>
                        )}
                        {selectedProject.billing_model && (
                          <div>
                            <span style={{ color: "var(--muted)" }}>Modelo:</span>
                            <strong style={{ marginLeft: "8px" }}>
                              {selectedProject.billing_model === "fixed" ? "Valor Fixo" : selectedProject.billing_model === "hourly" ? "Por Hora" : "Por Entrega"}
                            </strong>
                          </div>
                        )}
                        {selectedProject.hourly_rate_minor && (
                          <div>
                            <span style={{ color: "var(--muted)" }}>Taxa/hora:</span>
                            <strong style={{ marginLeft: "8px" }}>
                              {formatProjectCurrency(selectedProject.hourly_rate_minor, selectedProject.currency)}
                            </strong>
                          </div>
                        )}
                        {selectedProject.contract_start_date && (
                          <div>
                            <span style={{ color: "var(--muted)" }}>Início:</span>
                            <strong style={{ marginLeft: "8px" }}>{formatDatePtBr(selectedProject.contract_start_date)}</strong>
                          </div>
                        )}
                        {selectedProject.contract_end_date && (
                          <div>
                            <span style={{ color: "var(--muted)" }}>Fim:</span>
                            <strong style={{ marginLeft: "8px" }}>{formatDatePtBr(selectedProject.contract_end_date)}</strong>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {canManage && editingDatesFor === selectedProject.id && (
                    <ProjectDateEditor
                      project={selectedProject}
                      onSaved={loadProjects}
                      onError={setError}
                      onClose={() => setEditingDatesFor(null)}
                    />
                  )}

                  {canManage && creatingSprintFor === selectedProject.id && (
                    <form className="panel" onSubmit={handleCreateSprint} style={{ display: "grid", gap: 10, margin: "16px 0" }}>
                      <h3>Nova sprint</h3>
                      <input required maxLength={140} value={sprintTitle} onChange={(event) => setSprintTitle(event.target.value)} placeholder="Nome da sprint" />
                      <textarea maxLength={3000} value={sprintObjective} onChange={(event) => setSprintObjective(event.target.value)} placeholder="Objetivo e resultado esperado" rows={3} />
                      <textarea maxLength={3000} value={sprintCompletionCriteria} onChange={(event) => setSprintCompletionCriteria(event.target.value)} placeholder="Critérios de conclusão da sprint" rows={2} />
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                        <label>Início<DateField label="Início do sprint" value={sprintStart} onChange={setSprintStart} /></label>
                        <label>Fim<DateField label="Fim do sprint" value={sprintEnd} onChange={setSprintEnd} /></label>
                      </div>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button className="primary-button" type="submit" disabled={savingSprint}>{savingSprint ? "Salvando..." : "Criar sprint"}</button>
                        <button className="secondary-button" type="button" onClick={() => setCreatingSprintFor(null)}>Cancelar</button>
                      </div>
                    </form>
                  )}

                  {/* FLUXO CONECTADO DE BLOCOS DAS SPRINTS */}
                  {selectedProject.project_sprints.length === 0 ? (
                    <div className="table-empty">Nenhuma sprint cadastrada para este projeto.</div>
                  ) : (
                    <>
                      <div className="sprint-pipeline-container">
                        {selectedProject.project_sprints.map((sprint, index) => {
                          const isSelected = sprint.id === selectedSprint?.id;
                          const isSprintActive = sprint.status === "active";
                          const isCompleted = sprint.status === "completed";
                          const isBlocked = sprint.status === "blocked";
                          const nextSprint = selectedProject.project_sprints[index + 1];

                          const sprintStatusClass = isSprintActive
                            ? "sprint-status-active"
                            : isCompleted
                            ? "sprint-status-completed"
                            : isBlocked
                            ? "sprint-status-blocked"
                            : "sprint-status-planned";

                          const sprintTasks = sprint.project_tasks;
                          const sDone = sprintTasks.filter((t) => t.status === "done").length;
                          const sTotal = sprintTasks.length;
                          const sProgress = sTotal > 0 ? Math.round((sDone / sTotal) * 100) : 0;

                          return (
                            <React.Fragment key={sprint.id}>
                              {/* BLOCO DA SPRINT */}
                              <div
                                className={`sprint-node-block ${sprintStatusClass} ${isSprintActive ? "active" : ""} ${isSelected ? "selected" : ""}`}
                                onClick={() => setSelectedSprintId(sprint.id)}
                                role="button"
                                tabIndex={0}
                              >
                                <div>
                                  {/* Topo do Bloco: Número e Badge de Status */}
                                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                                    <span style={{ fontSize: "12px", fontWeight: 800, color: "var(--rsbuild-terracotta)", letterSpacing: "0.5px" }}>
                                      SPRINT {String(sprint.sprint_number).padStart(2, "0")}
                                    </span>
                                    {isSprintActive ? (
                                      <span
                                        style={{
                                          display: "inline-flex",
                                          alignItems: "center",
                                          gap: "5px",
                                          fontSize: "12px",
                                          fontWeight: 800,
                                          padding: "2px 8px",
                                          borderRadius: "12px",
                                          background: "var(--rsbuild-terracotta-soft, #FBF2EF)",
                                          color: "var(--rsbuild-terracotta, #B5583C)"
                                        }}
                                      >
                                        <span
                                          style={{
                                            width: 6,
                                            height: 6,
                                            borderRadius: "50%",
                                            background: "var(--rsbuild-terracotta, #B5583C)",
                                            animation: "glowPulse 1.2s infinite"
                                          }}
                                        />
                                        EM EXECUÇÃO
                                      </span>
                                    ) : isCompleted ? (
                                      <span
                                        style={{
                                          fontSize: "12px",
                                          fontWeight: 700,
                                          padding: "2px 8px",
                                          borderRadius: "12px",
                                          background: "rgba(16, 185, 129, 0.12)",
                                          color: "#059669",
                                          border: "1px solid rgba(16, 185, 129, 0.3)"
                                        }}
                                      >
                                        ✓ CONCLUÍDA
                                      </span>
                                    ) : isBlocked ? (
                                      <span
                                        style={{
                                          fontSize: "12px",
                                          fontWeight: 700,
                                          padding: "2px 8px",
                                          borderRadius: "12px",
                                          background: "rgba(245, 158, 11, 0.12)",
                                          color: "#D97706",
                                          border: "1px solid rgba(245, 158, 11, 0.3)"
                                        }}
                                      >
                                        ⚠️ BLOQUEADA
                                      </span>
                                    ) : (
                                      <span
                                        style={{
                                          fontSize: "12px",
                                          fontWeight: 600,
                                          padding: "2px 8px",
                                          borderRadius: "12px",
                                          background: "rgba(99, 102, 241, 0.08)",
                                          color: "#4F46E5",
                                          border: "1px solid rgba(99, 102, 241, 0.2)"
                                        }}
                                      >
                                        PLANEJADA
                                      </span>
                                    )}
                                  </div>

                                  {/* Datas */}
                                  <div style={{ fontSize: "12px", color: "var(--muted)", marginBottom: "6px" }}>
                                    {sprint.start_date && sprint.end_date
                                      ? `${formatDatePtBr(sprint.start_date)} → ${formatDatePtBr(sprint.end_date)}`
                                      : "Janela a definir"}
                                  </div>

                                  {/* Título Principal */}
                                  <h4
                                    style={{
                                      fontSize: "13px",
                                      fontWeight: 700,
                                      margin: "0 0 10px",
                                      lineHeight: 1.35,
                                      display: "-webkit-box",
                                      WebkitLineClamp: 2,
                                      WebkitBoxOrient: "vertical",
                                      overflow: "hidden",
                                      minHeight: "36px"
                                    }}
                                    title={sprint.title}
                                  >
                                    {sprint.title}
                                  </h4>
                                </div>

                                {/* Barra de Progresso do Bloco */}
                                <div>
                                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "4px" }}>
                                    <span style={{ color: "var(--muted)" }}>{sDone}/{sTotal} tarefas</span>
                                    <span style={{ fontWeight: 700, color: isCompleted ? "#10B981" : isSprintActive ? "var(--rsbuild-terracotta)" : isBlocked ? "#F59E0B" : "var(--muted)" }}>
                                      {sProgress}%
                                    </span>
                                  </div>
                                  <div
                                    style={{
                                      height: "5px",
                                      background: "var(--line, rgba(0,0,0,0.08))",
                                      borderRadius: "3px",
                                      overflow: "hidden"
                                    }}
                                  >
                                    <div
                                      style={{
                                        width: `${sProgress}%`,
                                        height: "100%",
                                        background: isCompleted ? "#10B981" : isSprintActive ? "var(--accent-action)" : isBlocked ? "#F59E0B" : "rgba(99, 102, 241, 0.4)",
                                        borderRadius: "3px"
                                      }}
                                    />
                                  </div>
                                </div>
                              </div>

                              {/* LINHA CONECTORA ANIMADA ENTRE BLOCOS */}
                              {nextSprint && (
                                <div className="sprint-connector" title={isSprintActive ? "Fluxo em andamento para a próxima sprint" : "Sequência do cronograma"}>
                                  <svg width="44" height="28" viewBox="0 0 44 28" fill="none" style={{ overflow: "visible" }}>
                                    <defs>
                                      <linearGradient id={`stream-grad-${sprint.id}`} x1="0%" y1="0%" x2="100%" y2="0%">
                                        <stop offset="0%" stopColor="var(--rsbuild-terracotta, #B5583C)" />
                                        <stop offset="100%" stopColor="#D97706" />
                                      </linearGradient>
                                      <filter id={`glow-${sprint.id}`} x="-20%" y="-20%" width="140%" height="140%">
                                        <feGaussianBlur stdDeviation="1.5" result="blur" />
                                        <feComposite in="SourceGraphic" in2="blur" operator="over" />
                                      </filter>
                                    </defs>

                                    {/* Linha base neutra */}
                                    <path
                                      d="M 2 14 L 34 14"
                                      stroke={isCompleted ? "#10B981" : isSprintActive ? "rgba(181,88,60,0.3)" : "var(--line, #E5E1D8)"}
                                      strokeWidth={isCompleted ? "2.5" : "2"}
                                      strokeDasharray={isCompleted || isSprintActive ? undefined : "3 3"}
                                    />

                                    {/* Linha com fluxo fluindo animado quando a sprint está ativa */}
                                    {isSprintActive && (
                                      <path
                                        d="M 2 14 L 34 14"
                                        stroke={`url(#stream-grad-${sprint.id})`}
                                        strokeWidth="3.5"
                                        className="sprint-flow-line-active"
                                        filter={`url(#glow-${sprint.id})`}
                                      />
                                    )}

                                    {/* Ponta da Flecha */}
                                    <polygon
                                      points="32,9 42,14 32,19"
                                      fill={isCompleted ? "#10B981" : isSprintActive ? "var(--rsbuild-terracotta, #B5583C)" : "var(--muted, #9CA3AF)"}
                                    />
                                  </svg>
                                </div>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </div>

                      {/* 5. PAINEL DE INSPEÇÃO DA SPRINT SELECIONADA */}
                      <SprintDetailPanel ctx={ctx} canContribute={canContribute} project={selectedProject} />
                    </>
                  )}
                </section>
              ) : (
                /* VISÃO EM LISTA COMPACTA (LEGACY COMPATIBILITY) */
                <div style={{ display: "grid", gap: 12 }}>
                  {selectedProject.project_sprints.map((sprint) => (
                    <article key={sprint.id} className="panel" style={{ padding: 16 }}>
                      <div className="panel-heading">
                        <div>
                          <div className="eyebrow">SPRINT {String(sprint.sprint_number).padStart(2, "0")}</div>
                          <h3>{sprint.title}</h3>
                          <p>{sprint.objective}</p>
                        </div>
                        <span className="subtle-tag">{statusLabels[sprint.status] || sprint.status}</span>
                      </div>
                      <ul style={{ margin: "10px 0 0", paddingLeft: 18 }}>
                        {sprint.project_tasks.map((task) => (
                          <li key={task.id} style={{ fontSize: "12px", marginBottom: "4px" }}>
                            <strong>{task.title}</strong> — {statusLabels[task.status] || task.status} ({task.responsible_label || "Não atribuído"})
                          </li>
                        ))}
                      </ul>
                    </article>
                  ))}
                </div>
              )}

              {/* 6. DEPENDÊNCIAS E INSUMOS DO PROJETO */}
              <section className="panel" style={{ marginTop: "8px" }}>
                <div className="panel-heading">
                  <div>
                    <h3>Insumos Críticos & Dependências ({selectedProject.project_dependencies.length})</h3>
                    <p>Entradas externas, arquivos bancários e acessos que condicionam a evolução do projeto.</p>
                  </div>
                  {canManage && (
                    <button className="text-button" type="button" onClick={() => setShowDependencyForm((v) => !v)}>
                      ＋ Registrar Insumo
                    </button>
                  )}
                </div>

                {canManage && showDependencyForm && (
                  <form onSubmit={handleCreateDependency} style={{ display: "grid", gap: 8, margin: "12px 0", padding: 14, background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8 }}>
                    <input required maxLength={180} value={dependencyTitle} onChange={(event) => setDependencyTitle(event.target.value)} placeholder="Insumo, acesso ou decisão necessária" />
                    <textarea maxLength={3000} value={dependencyDescription} onChange={(event) => setDependencyDescription(event.target.value)} placeholder="Descrição e impacto no cronograma" rows={2} />
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                      <select value={dependencyType} onChange={(event) => setDependencyType(event.target.value)}>
                        <option value="client_input">Insumo do cliente</option>
                        <option value="access">Acesso / credencial</option>
                        <option value="decision">Decisão / aprovação</option>
                        <option value="external_service">Fornecedor externo</option>
                        <option value="technical">Dependência técnica</option>
                        <option value="other">Outra</option>
                      </select>
                      <input maxLength={160} value={dependencyResponsible} onChange={(event) => setDependencyResponsible(event.target.value)} placeholder="Responsável" />
                    </div>
                    <label>Prazo necessário<DateField label="Prazo necessário" value={dependencyDueDate} onChange={setDependencyDueDate} /></label>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button className="primary-button" type="submit" disabled={savingDependency}>{savingDependency ? "Salvando..." : "Registrar dependência"}</button>
                      <button className="secondary-button" type="button" onClick={() => setShowDependencyForm(false)}>Cancelar</button>
                    </div>
                  </form>
                )}

                {selectedProject.project_dependencies.length === 0 ? (
                  <div className="table-empty">Nenhuma dependência registrada para este projeto.</div>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "10px", marginTop: "12px" }}>
                    {selectedProject.project_dependencies.map((dependency) => (
                      <div
                        key={dependency.id}
                        style={{
                          padding: "12px 14px",
                          borderRadius: "8px",
                          border: "1px solid var(--line)",
                          background: "var(--surface)"
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "4px" }}>
                          <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--rsbuild-terracotta)", background: "var(--rsbuild-terracotta-soft)", padding: "1px 6px", borderRadius: "4px" }}>
                            {dependencyTypeLabels[dependency.dependency_type] || dependency.dependency_type}
                          </span>
                          {canContribute ? (
                            <select
                              aria-label={`Status do insumo ${dependency.title}`}
                              value={dependency.status}
                              disabled={statusUpdatingFor === dependency.id}
                              onChange={(e) => void updateDependencyStatus(selectedProject.id, dependency.id, e.target.value)}
                              style={{
                                fontSize: "12px",
                                fontWeight: 700,
                                padding: "2px 6px",
                                borderRadius: "6px",
                                height: "24px",
                                border: "1px solid var(--line)",
                                background: dependency.status === "received" ? "rgba(16, 185, 129, 0.15)" : dependency.status === "waiting" ? "rgba(245, 158, 11, 0.15)" : "var(--surface)",
                                color: dependency.status === "received" ? "#059669" : dependency.status === "waiting" ? "#D97706" : "var(--ink)",
                                cursor: "pointer"
                              }}
                            >
                              <option value="waiting">⏳ Aguardando</option>
                              <option value="received">✓ Recebida</option>
                              <option value="blocked">⚠️ Bloqueada</option>
                              <option value="open">Aberto</option>
                              <option value="cancelled">Cancelada</option>
                            </select>
                          ) : (
                            <span
                              style={{
                                fontSize: "12px",
                                fontWeight: 700,
                                padding: "2px 8px",
                                borderRadius: "12px",
                                background: dependency.status === "received" ? "rgba(16, 185, 129, 0.12)" : dependency.status === "waiting" ? "rgba(245, 158, 11, 0.12)" : "var(--surface)",
                                color: dependency.status === "received" ? "#059669" : dependency.status === "waiting" ? "#D97706" : "var(--muted)",
                                border: dependency.status === "received" ? "1px solid rgba(16, 185, 129, 0.3)" : "1px solid var(--line)"
                              }}
                            >
                              {dependency.status === "received" ? "✓ Recebida" : (statusLabels[dependency.status] || dependency.status)}
                            </span>
                          )}
                        </div>
                        <strong style={{ fontSize: "13px", display: "block", margin: "4px 0" }}>
                          {dependency.title}
                        </strong>
                        {dependency.description && (
                          <p style={{ fontSize: "12px", color: "var(--muted)", margin: "0 0 6px" }}>
                            {dependency.description}
                          </p>
                        )}
                        <div style={{ fontSize: "12px", color: "var(--muted)" }}>
                          Responsável: <strong>{dependency.responsible_label || "Não atribuído"}</strong>
                        </div>
                        {dependency.due_date && (
                          <div style={{ fontSize: "12px", color: "#D97706", marginTop: "2px" }}>
                            Prazo: {formatDatePtBr(dependency.due_date)}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* 7. REPOSITÓRIO DE LINKS DE ENGENHARIA */}
              <EngineeringLinksPanel projectId={selectedProject.id} canEdit={true} />
            </>
          )}
        </div>
      )}
    </>
  );
}
