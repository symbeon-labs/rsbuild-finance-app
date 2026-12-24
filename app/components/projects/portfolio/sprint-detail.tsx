"use client";

import { formatDatePtBr } from "@/lib/date-format";
import { priorityBadges, statusLabels, type Project } from "./shared";
import type { ProjectPortfolioCtx } from "./use-project-portfolio";
import { SprintDelegationPanel } from "./sprint-delegation";

function formatProjectCurrency(amountMinor: number, currency?: string | null) {
  const candidate = typeof currency === "string" ? currency.trim().toUpperCase() : "";
  const code = /^[A-Z]{3}$/.test(candidate) ? candidate : "BRL";
  try {
    return (amountMinor / 100).toLocaleString("pt-BR", { style: "currency", currency: code });
  } catch {
    return (amountMinor / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }
}

export function SprintDetailPanel({ ctx, canContribute, project }: { ctx: ProjectPortfolioCtx; canContribute: boolean; project: Project }) {
  const selectedProject = project;
  const {
    projects, loading, error,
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
    taskPriority, setTaskPriority,
    taskDemandSource, setTaskDemandSource,
    taskEstimatedHours, setTaskEstimatedHours,
    taskBillingRate, setTaskBillingRate,
    taskSlaDeadline, setTaskSlaDeadline,
    savingTask,
    showDependencyForm, setShowDependencyForm,
    dependencyTitle, setDependencyTitle, dependencyDescription, setDependencyDescription,
    dependencyType, setDependencyType, dependencyResponsible, setDependencyResponsible,
    dependencyDueDate, setDependencyDueDate, savingDependency,
    creatingDeliverableFor, setCreatingDeliverableFor,
    deliverableTitle, setDeliverableTitle, deliverableDescription, setDeliverableDescription,
    deliverableAcceptance, setDeliverableAcceptance, deliverableVersion, setDeliverableVersion,
    deliverableUrl, setDeliverableUrl, savingDeliverable,
    statusUpdatingFor, setStatusUpdatingFor,
    loadProjects, selectedSprint,
    handleCreateSprint, handleCreateTask, updateSprintStatus, updateDependencyStatus,
    updateTaskStatus, logTaskHours, handleCreateDeliverable, handleCreateDependency,
    totalSprints, totalTasks, completedTasks, completionRate
  } = ctx;
  if (!selectedSprint) return null;
  return (
                        <div
                          style={{
                            marginTop: "24px",
                            padding: "20px 24px",
                            borderRadius: "12px",
                            border: "1px solid var(--line)",
                            background: "var(--surface-raised, rgba(0,0,0,0.01))"
                          }}
                        >
                          {/* Header da Sprint em Foco */}
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "12px" }}>
                            <div>
                              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                <span style={{ fontSize: "12px", fontWeight: 800, color: "var(--rsbuild-terracotta)", background: "var(--rsbuild-terracotta-soft)", padding: "2px 8px", borderRadius: "4px" }}>
                                  SPRINT {String(selectedSprint.sprint_number).padStart(2, "0")} EM FOCO
                                </span>
                                {(selectedSprint.start_date || selectedSprint.end_date) && (
                                  <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                                    Janela: {formatDatePtBr(selectedSprint.start_date)} até {formatDatePtBr(selectedSprint.end_date)}
                                  </span>
                                )}
                              </div>
                              <h3 style={{ fontSize: "18px", fontWeight: 700, margin: "6px 0 0" }}>
                                {selectedSprint.title}
                              </h3>
                            </div>

                            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                              {canContribute ? (
                                <select
                                  aria-label={`Status da sprint ${selectedSprint.title}`}
                                  value={selectedSprint.status}
                                  disabled={statusUpdatingFor === selectedSprint.id}
                                  onChange={(event) => void updateSprintStatus(selectedProject.id, selectedSprint.id, event.target.value)}
                                  style={{ height: "36px", padding: "0 10px", fontSize: "12px" }}
                                >
                                  <option value="planned">Planejada</option>
                                  <option value="active">Em andamento</option>
                                  <option value="blocked">Bloqueada</option>
                                  <option value="completed">Concluída</option>
                                  <option value="cancelled">Cancelada</option>
                                </select>
                              ) : (
                                <span className="subtle-tag">{statusLabels[selectedSprint.status] || selectedSprint.status}</span>
                              )}

                              {canContribute && (
                                <button
                                  className="secondary-button"
                                  type="button"
                                  onClick={() => setCreatingTaskFor({ projectId: selectedProject.id, sprintId: selectedSprint.id })}
                                  style={{ height: "36px", fontSize: "12px" }}
                                >
                                  ＋ Atividade
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Caixa de Objetivo & Critérios de Conclusão */}
                          <div
                            style={{
                              display: "grid",
                              gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
                              gap: "14px",
                              margin: "16px 0",
                              padding: "14px",
                              background: "var(--surface)",
                              borderRadius: "8px",
                              border: "1px solid var(--line)"
                            }}
                          >
                            <div>
                              <strong style={{ fontSize: "12px", color: "var(--foreground)", display: "block", marginBottom: "4px" }}>
                                🎯 Objetivo da Sprint
                              </strong>
                              <p style={{ fontSize: "13px", color: "var(--muted)", margin: 0, lineHeight: 1.4 }}>
                                {selectedSprint.objective || "Objetivo não detalhado."}
                              </p>
                            </div>
                            {selectedSprint.completion_criteria && (
                              <div>
                                <strong style={{ fontSize: "12px", color: "var(--foreground)", display: "block", marginBottom: "4px" }}>
                                  ✓ Critérios de Homologação / Aceite
                                </strong>
                                <p style={{ fontSize: "13px", color: "var(--muted)", margin: 0, lineHeight: 1.4 }}>
                                  {selectedSprint.completion_criteria}
                                </p>
                              </div>
                            )}
                          </div>

                          {/* Formulário de Criação de Atividade */}
                          {canContribute && creatingTaskFor?.sprintId === selectedSprint.id && (
                            <form onSubmit={handleCreateTask} style={{ display: "grid", gap: 10, margin: "14px 0", padding: 14, background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8 }}>
                              <h4>Nova atividade para {selectedSprint.title}</h4>
                              <input required maxLength={180} value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} placeholder="Nome da atividade" />
                              <textarea maxLength={3000} value={taskDescription} onChange={(event) => setTaskDescription(event.target.value)} placeholder="Descrição / contexto técnico" rows={2} />
                              <textarea maxLength={3000} value={taskAcceptanceCriteria} onChange={(event) => setTaskAcceptanceCriteria(event.target.value)} placeholder="Critérios de conclusão / aceite" rows={2} />
                              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                                <input maxLength={160} value={taskResponsibleLabel} onChange={(event) => setTaskResponsibleLabel(event.target.value)} placeholder="Responsável (ex: Vitor, Financeiro)" />
                                <select value={taskPriority} onChange={(event) => setTaskPriority(event.target.value)}>
                                  <option value="low">Baixa prioridade</option>
                                  <option value="normal">Normal</option>
                                  <option value="high">Alta prioridade</option>
                                  <option value="critical">Crítica</option>
                                </select>
                              </div>
                              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                                <select value={taskDemandSource} onChange={(event) => setTaskDemandSource(event.target.value)} title="Origem da demanda">
                                  <option value="internal">Demanda interna</option>
                                  <option value="client">Demanda do cliente</option>
                                  <option value="dev">Proposta do dev</option>
                                </select>
                                <input type="number" min="0" step="0.5" value={taskEstimatedHours} onChange={(event) => setTaskEstimatedHours(event.target.value)} placeholder="Horas estimadas" title="Horas estimadas" />
                                <input type="number" min="0" step="0.01" value={taskBillingRate} onChange={(event) => setTaskBillingRate(event.target.value)} placeholder={`Taxa/${selectedProject.currency || "BRL"}/h`} title="Taxa de cobrança por hora" />
                              </div>
                              <input type="date" value={taskSlaDeadline} onChange={(event) => setTaskSlaDeadline(event.target.value)} title="Prazo SLA" style={{ maxWidth: 200 }} />
                              <div style={{ display: "flex", gap: 8 }}>
                                <button className="primary-button" type="submit" disabled={savingTask}>{savingTask ? "Salvando..." : "Salvar atividade"}</button>
                                <button className="secondary-button" type="button" onClick={() => setCreatingTaskFor(null)}>Cancelar</button>
                              </div>
                            </form>
                          )}

                          {/* Grid de Atividades da Sprint */}
                          <div style={{ marginTop: "14px" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                              <strong style={{ fontSize: "13px" }}>
                                Atividades ({selectedSprint.project_tasks.length})
                              </strong>
                              <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                                {selectedSprint.project_tasks.filter((t) => t.status === "done").length} concluídas
                              </span>
                            </div>

                            {selectedSprint.project_tasks.length === 0 ? (
                              <div className="table-empty">Nenhuma atividade cadastrada nesta sprint.</div>
                            ) : (
                              <div style={{ display: "grid", gap: "8px" }}>
                                {selectedSprint.project_tasks.map((task) => {
                                  const priorityInfo = priorityBadges[task.priority] || priorityBadges.normal;
                                  const isTaskDone = task.status === "done";

                                  return (
                                    <div
                                      key={task.id}
                                      style={{
                                        display: "flex",
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        flexWrap: "wrap",
                                        gap: "10px",
                                        padding: "12px 16px",
                                        borderRadius: "8px",
                                        background: "var(--surface)",
                                        border: "1px solid var(--line)"
                                      }}
                                    >
                                      <div style={{ flex: 1, minWidth: "260px" }}>
                                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                          <span
                                            style={{
                                              fontSize: "12px",
                                              fontWeight: 700,
                                              padding: "1px 6px",
                                              borderRadius: "4px",
                                              background: priorityInfo.bg,
                                              color: priorityInfo.color
                                            }}
                                          >
                                            {priorityInfo.label}
                                          </span>
                                          <strong style={{ fontSize: "13px", color: isTaskDone ? "var(--muted)" : "var(--foreground)", textDecoration: isTaskDone ? "line-through" : "none" }}>
                                            {task.title}
                                          </strong>
                                        </div>
                                        {task.acceptance_criteria && (
                                          <div style={{ fontSize: "12px", color: "var(--muted)", marginTop: "4px" }}>
                                            {task.acceptance_criteria}
                                          </div>
                                        )}
                                        {task.responsible_label && (
                                          <div style={{ fontSize: "12px", color: "var(--muted)", marginTop: "2px" }}>
                                            Responsável: <strong>{task.responsible_label}</strong>
                                          </div>
                                        )}
                                        {(task.demand_source || task.estimated_hours || task.actual_hours || task.sla_deadline) && (
                                          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", fontSize: "12.5px", color: "var(--muted)", marginTop: "4px" }}>
                                            {task.demand_source === "client" && <span style={{ fontWeight: 700, color: "#B5583C" }}>👥 Cliente</span>}
                                            {task.demand_source === "dev" && <span style={{ fontWeight: 700, color: "#2563EB" }}>👨‍💻 Dev</span>}
                                            {task.estimated_hours != null && <span>Estimado: {task.estimated_hours}h</span>}
                                            {task.actual_hours != null && <span>Real: {task.actual_hours}h</span>}
                                            {task.sla_deadline && <span>SLA: {formatDatePtBr(task.sla_deadline)}</span>}
                                            {task.billed_amount_minor != null && task.billed_amount_minor > 0 && (
                                              <span>Faturado: {formatProjectCurrency(task.billed_amount_minor, selectedProject.currency)}</span>
                                            )}
                                          </div>
                                        )}
                                      </div>

                                      <div>
                                        {canContribute ? (
                                          <select
                                            aria-label={`Status da atividade ${task.title}`}
                                            value={task.status}
                                            disabled={statusUpdatingFor === task.id}
                                            onChange={(event) => void updateTaskStatus(selectedProject.id, selectedSprint.id, task.id, event.target.value)}
                                            style={{
                                              fontSize: "12px",
                                              padding: "4px 8px",
                                              borderRadius: "6px",
                                              border: "1px solid var(--line)",
                                              background: isTaskDone ? "#ECFDF5" : "var(--surface)",
                                              color: isTaskDone ? "#059669" : "inherit",
                                              fontWeight: isTaskDone ? 700 : 500
                                            }}
                                          >
                                            <option value="todo">A fazer</option>
                                            <option value="in_progress">Em andamento</option>
                                            <option value="blocked">Bloqueada</option>
                                            <option value="review">Em revisão</option>
                                            <option value="done">Concluída</option>
                                            <option value="cancelled">Cancelada</option>
                                          </select>
                                        ) : (
                                          <span className="subtle-tag">{statusLabels[task.status] || task.status}</span>
                                        )}
                                      </div>

                                      {canContribute && (
                                        <div style={{ display: "flex", alignItems: "center", gap: "6px" }} title="Registrar horas reais trabalhadas">
                                          <input
                                            key={`${task.id}-${task.actual_hours ?? ""}`}
                                            type="number"
                                            min="0"
                                            step="0.5"
                                            defaultValue={task.actual_hours ?? ""}
                                            placeholder="h"
                                            disabled={statusUpdatingFor === task.id}
                                            onBlur={(event) => {
                                              const raw = event.target.value.trim();
                                              if (raw === "") return;
                                              const hours = Number(raw);
                                              if (!Number.isFinite(hours) || hours < 0) return;
                                              if (hours === (task.actual_hours ?? null)) return;
                                              void logTaskHours(selectedProject.id, selectedSprint.id, task.id, hours);
                                            }}
                                            onKeyDown={(event) => {
                                              if (event.key === "Enter") (event.target as HTMLInputElement).blur();
                                            }}
                                            style={{ width: "64px", fontSize: "12px", padding: "4px 6px", textAlign: "right" }}
                                          />
                                          <span style={{ fontSize: "12.5px", color: "var(--muted)" }}>h</span>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          {/* Entregáveis da Sprint */}
                          {selectedSprint.project_deliverables.length > 0 && (
                            <div style={{ marginTop: "16px" }}>
                              <strong style={{ fontSize: "12px" }}>Entregáveis Formalizados</strong>
                              <ul style={{ margin: "6px 0 0", paddingLeft: 18, display: "grid", gap: 5 }}>
                                {selectedSprint.project_deliverables.map((deliv) => (
                                  <li key={deliv.id} style={{ fontSize: "12px" }}>
                                    {deliv.resource_url ? (
                                      <a href={deliv.resource_url} target="_blank" rel="noreferrer" style={{ fontWeight: 600 }}>
                                        {deliv.title}
                                      </a>
                                    ) : (
                                      <strong>{deliv.title}</strong>
                                    )}
                                    <span className="muted"> · {statusLabels[deliv.status] || deliv.status}{deliv.version_label ? ` · ${deliv.version_label}` : ""}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          <SprintDelegationPanel projectId={selectedProject.id} sprintId={selectedSprint.id} workspaceOrganizationId={selectedProject.client_organization_id} workspaceLabel={selectedProject.client_display_name} canContribute={canContribute} />
                        </div>
  );
}
