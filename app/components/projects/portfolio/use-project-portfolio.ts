"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import type { Project } from "./shared";

export function useProjectPortfolio() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [selectedSprintId, setSelectedSprintId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"pipeline" | "list">("pipeline");

  // Formulários de Gestão
  const [creatingSprintFor, setCreatingSprintFor] = useState<string | null>(null);
  const [sprintTitle, setSprintTitle] = useState("");
  const [sprintObjective, setSprintObjective] = useState("");
  const [sprintCompletionCriteria, setSprintCompletionCriteria] = useState("");
  const [sprintStart, setSprintStart] = useState("");
  const [sprintEnd, setSprintEnd] = useState("");
  const [savingSprint, setSavingSprint] = useState(false);

  const [creatingTaskFor, setCreatingTaskFor] = useState<{ projectId: string; sprintId: string } | null>(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskAcceptanceCriteria, setTaskAcceptanceCriteria] = useState("");
  const [taskResponsibleLabel, setTaskResponsibleLabel] = useState("");
  const [taskPriority, setTaskPriority] = useState("normal");
  const [taskDemandSource, setTaskDemandSource] = useState("internal");
  const [taskEstimatedHours, setTaskEstimatedHours] = useState("");
  const [taskBillingRate, setTaskBillingRate] = useState("");
  const [taskSlaDeadline, setTaskSlaDeadline] = useState("");
  const [savingTask, setSavingTask] = useState(false);

  const [showDependencyForm, setShowDependencyForm] = useState(false);
  const [dependencyTitle, setDependencyTitle] = useState("");
  const [dependencyDescription, setDependencyDescription] = useState("");
  const [dependencyType, setDependencyType] = useState("client_input");
  const [dependencyResponsible, setDependencyResponsible] = useState("");
  const [dependencyDueDate, setDependencyDueDate] = useState("");
  const [savingDependency, setSavingDependency] = useState(false);

  const [creatingDeliverableFor, setCreatingDeliverableFor] = useState<{ projectId: string; sprintId: string } | null>(null);
  const [deliverableTitle, setDeliverableTitle] = useState("");
  const [deliverableDescription, setDeliverableDescription] = useState("");
  const [deliverableAcceptance, setDeliverableAcceptance] = useState("");
  const [deliverableVersion, setDeliverableVersion] = useState("");
  const [deliverableUrl, setDeliverableUrl] = useState("");
  const [savingDeliverable, setSavingDeliverable] = useState(false);

  const [statusUpdatingFor, setStatusUpdatingFor] = useState<string | null>(null);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/projects", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Não foi possível carregar os projetos.");
      setProjects(Array.isArray(payload.projects) ? payload.projects : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao carregar o portfólio.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    if (!selectedProjectId && projects.length > 0) {
      setSelectedProjectId(projects[0].id);
    }
  }, [projects, selectedProjectId]);

  const selectedProject = useMemo(
    () => projects.find((project) => project.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );

  // Seleciona a sprint ativa por padrão ao trocar de projeto
  useEffect(() => {
    if (selectedProject && selectedProject.project_sprints.length > 0) {
      const activeSprint = selectedProject.project_sprints.find((s) => s.status === "active");
      setSelectedSprintId((prev) => {
        if (prev && selectedProject.project_sprints.some((s) => s.id === prev)) return prev;
        return activeSprint ? activeSprint.id : selectedProject.project_sprints[0].id;
      });
    } else {
      setSelectedSprintId(null);
    }
  }, [selectedProject]);

  const selectedSprint = useMemo(() => {
    if (!selectedProject) return null;
    return selectedProject.project_sprints.find((s) => s.id === selectedSprintId) ?? selectedProject.project_sprints[0] ?? null;
  }, [selectedProject, selectedSprintId]);

  async function handleCreateSprint(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!creatingSprintFor || !sprintTitle.trim()) return;
    const project = projects.find((item) => item.id === creatingSprintFor);
    if (!project) return;
    setSavingSprint(true);
    setError("");
    try {
      const response = await fetch(`/api/projects/${project.id}/sprints`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: sprintTitle,
          objective: sprintObjective,
          completionCriteria: sprintCompletionCriteria,
          sprintNumber: Math.max(0, ...project.project_sprints.map((sprint) => sprint.sprint_number)) + 1,
          startDate: sprintStart || null,
          endDate: sprintEnd || null
        })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Não foi possível criar a sprint.");
      setSprintTitle("");
      setSprintObjective("");
      setSprintCompletionCriteria("");
      setSprintStart("");
      setSprintEnd("");
      setCreatingSprintFor(null);
      await loadProjects();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao criar sprint.");
    } finally {
      setSavingSprint(false);
    }
  }

  async function handleCreateTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!creatingTaskFor || !taskTitle.trim()) return;
    setSavingTask(true);
    setError("");
    try {
      const response = await fetch(
        `/api/projects/${creatingTaskFor.projectId}/sprints/${creatingTaskFor.sprintId}/tasks`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: taskTitle,
            description: taskDescription,
            acceptanceCriteria: taskAcceptanceCriteria,
            responsibleLabel: taskResponsibleLabel,
            priority: taskPriority,
            demandSource: taskDemandSource,
            estimatedHours: taskEstimatedHours ? parseFloat(taskEstimatedHours) : null,
            billingRateMinor: taskBillingRate ? Math.round(parseFloat(taskBillingRate) * 100) : null,
            slaDeadline: taskSlaDeadline || null
          })
        }
      );
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Não foi possível criar a atividade.");
      setTaskTitle("");
      setTaskDescription("");
      setTaskAcceptanceCriteria("");
      setTaskResponsibleLabel("");
      setTaskPriority("normal");
      setTaskDemandSource("internal");
      setTaskEstimatedHours("");
      setTaskBillingRate("");
      setTaskSlaDeadline("");
      setCreatingTaskFor(null);
      await loadProjects();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao criar atividade.");
    } finally {
      setSavingTask(false);
    }
  }

  async function updateSprintStatus(projectId: string, sprintId: string, status: string) {
    setStatusUpdatingFor(sprintId);
    setError("");
    try {
      const response = await fetch(`/api/projects/${projectId}/sprints`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sprintId, status })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Não foi possível atualizar a sprint.");
      await loadProjects();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao atualizar sprint.");
    } finally {
      setStatusUpdatingFor(null);
    }
  }

  async function updateDependencyStatus(projectId: string, dependencyId: string, status: string) {
    setStatusUpdatingFor(dependencyId);
    setError("");
    try {
      const response = await fetch(`/api/projects/${projectId}/dependencies`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dependencyId, status })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Não foi possível atualizar o insumo/dependência.");
      await loadProjects();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao atualizar dependência.");
    } finally {
      setStatusUpdatingFor(null);
    }
  }

  async function updateTaskStatus(projectId: string, sprintId: string, taskId: string, status: string) {
    setStatusUpdatingFor(taskId);
    setError("");
    try {
      const response = await fetch(`/api/projects/${projectId}/sprints/${sprintId}/tasks`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskId, status })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Não foi possível atualizar a atividade.");
      await loadProjects();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao atualizar atividade.");
    } finally {
      setStatusUpdatingFor(null);
    }
  }

  async function logTaskHours(projectId: string, sprintId: string, taskId: string, hours: number, billedAmountMinor?: number) {
    setStatusUpdatingFor(taskId);
    setError("");
    try {
      const response = await fetch(`/api/projects/${projectId}/sprints/${sprintId}/tasks`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskId, actualHours: hours, ...(billedAmountMinor != null ? { billedAmountMinor } : {}) })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Não foi possível registrar as horas.");
      await loadProjects();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao registrar horas.");
    } finally {
      setStatusUpdatingFor(null);
    }
  }

  async function handleCreateDeliverable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!creatingDeliverableFor || !deliverableTitle.trim()) return;
    setSavingDeliverable(true);
    setError("");
    try {
      const response = await fetch(
        `/api/projects/${creatingDeliverableFor.projectId}/sprints/${creatingDeliverableFor.sprintId}/deliverables`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: deliverableTitle,
            description: deliverableDescription,
            acceptanceCriteria: deliverableAcceptance,
            versionLabel: deliverableVersion,
            resourceUrl: deliverableUrl || null
          })
        }
      );
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Não foi possível registrar o entregável.");
      setDeliverableTitle("");
      setDeliverableDescription("");
      setDeliverableAcceptance("");
      setDeliverableVersion("");
      setDeliverableUrl("");
      setCreatingDeliverableFor(null);
      await loadProjects();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao registrar entregável.");
    } finally {
      setSavingDeliverable(false);
    }
  }

  async function handleCreateDependency(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProject || !dependencyTitle.trim()) return;
    setSavingDependency(true);
    setError("");
    try {
      const response = await fetch(`/api/projects/${selectedProject.id}/dependencies`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: dependencyTitle,
          description: dependencyDescription,
          dependencyType,
          responsibleLabel: dependencyResponsible,
          dueDate: dependencyDueDate || null
        })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Não foi possível registrar a dependência.");
      setDependencyTitle("");
      setDependencyDescription("");
      setDependencyType("client_input");
      setDependencyResponsible("");
      setDependencyDueDate("");
      setShowDependencyForm(false);
      await loadProjects();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao registrar dependência.");
    } finally {
      setSavingDependency(false);
    }
  }

  const totalSprints = projects.reduce((sum, project) => sum + project.project_sprints.length, 0);
  const totalTasks = projects.reduce(
    (sum, project) => sum + project.project_sprints.reduce((sprintSum, sprint) => sprintSum + sprint.project_tasks.length, 0),
    0
  );
  const completedTasks = projects.reduce(
    (sum, project) => sum + project.project_sprints.reduce((sprintSum, sprint) => sprintSum + sprint.project_tasks.filter((task) => task.status === "done").length, 0),
    0
  );
  const completionRate = totalTasks ? Math.round((completedTasks / totalTasks) * 100) : 0;

  return {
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
    loadProjects, selectedProject, selectedSprint,
    handleCreateSprint, handleCreateTask, updateSprintStatus, updateDependencyStatus,
    updateTaskStatus, logTaskHours, handleCreateDeliverable, handleCreateDependency,
    totalSprints, totalTasks, completedTasks, completionRate
  };
}

export type ProjectPortfolioCtx = ReturnType<typeof useProjectPortfolio>;
