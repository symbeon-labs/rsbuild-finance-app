"use client";

import { FormEvent, useState } from "react";
import { DateField } from "@/app/components/ui/date-field";
import type { Project } from "./shared";

/**
 * Replanejamento governado: edita janela do projeto, contrato e cada sprint
 * com motivo obrigatório. As datas anteriores ficam na auditoria.
 */
export function ProjectDateEditor({
  project,
  onSaved,
  onError,
  onClose
}: {
  project: Project;
  onSaved: () => Promise<void>;
  onError: (message: string) => void;
  onClose: () => void;
}) {
  const [startDate, setStartDate] = useState(project.start_date ?? "");
  const [targetDate, setTargetDate] = useState(project.target_date ?? "");
  const [contractStart, setContractStart] = useState(project.contract_start_date ?? "");
  const [contractEnd, setContractEnd] = useState(project.contract_end_date ?? "");
  const [sprintDates, setSprintDates] = useState<Record<string, { start: string; end: string }>>(
    () => Object.fromEntries(project.project_sprints.map((sprint) => [
      sprint.id,
      { start: sprint.start_date ?? "", end: sprint.end_date ?? "" }
    ]))
  );
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reason.trim().length < 3) {
      onError("Informe o motivo do replanejamento.");
      return;
    }
    setSaving(true);
    try {
      const projectResponse = await fetch("/api/projects", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: project.id,
          startDate: startDate || null,
          targetDate: targetDate || null,
          contractStartDate: contractStart || null,
          contractEndDate: contractEnd || null,
          reason: reason.trim()
        })
      });
      const projectPayload = await projectResponse.json();
      if (!projectResponse.ok) throw new Error(projectPayload.error || "Não foi possível salvar as datas do projeto.");

      for (const sprint of project.project_sprints) {
        const next = sprintDates[sprint.id];
        if (!next) continue;
        if (next.start === (sprint.start_date ?? "") && next.end === (sprint.end_date ?? "")) continue;
        const response = await fetch(`/api/projects/${project.id}/sprints`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sprintId: sprint.id,
            startDate: next.start || null,
            endDate: next.end || null,
            reason: reason.trim()
          })
        });
        const payload = await response.json();
        if (!response.ok) {
          throw new Error(payload.error || `Não foi possível salvar a sprint ${sprint.sprint_number}.`);
        }
      }
      await onSaved();
      onClose();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : "Falha ao replanejar datas.");
    } finally {
      setSaving(false);
    }
  }

  const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8 } as const;

  return (
    <form className="panel" onSubmit={handleSave} style={{ display: "grid", gap: 12, margin: "16px 0" }}>
      <div>
        <h3 style={{ margin: 0 }}>Editar datas e replanejar</h3>
        <p className="muted" style={{ margin: "4px 0 0", fontSize: 13 }}>
          As datas anteriores ficam registradas na auditoria com o motivo.
        </p>
      </div>
      <div style={grid}>
        <label>Início do projeto<DateField label="Início do projeto" value={startDate} onChange={setStartDate} /></label>
        <label>Entrega alvo<DateField label="Entrega alvo" value={targetDate} onChange={setTargetDate} /></label>
        <label>Início do contrato<DateField label="Início do contrato" value={contractStart} onChange={setContractStart} /></label>
        <label>Fim do contrato<DateField label="Fim do contrato" value={contractEnd} onChange={setContractEnd} /></label>
      </div>
      {project.project_sprints.map((sprint) => (
        <div key={sprint.id} style={grid}>
          <strong style={{ alignSelf: "end", fontSize: 13 }}>
            S{String(sprint.sprint_number).padStart(2, "0")} · {sprint.title}
          </strong>
          <label>
            Início
            <DateField
              label={`Início da sprint ${sprint.sprint_number}`}
              value={sprintDates[sprint.id]?.start ?? ""}
              onChange={(value) => setSprintDates((prev) => ({
                ...prev,
                [sprint.id]: { start: value, end: prev[sprint.id]?.end ?? "" }
              }))}
            />
          </label>
          <label>
            Fim
            <DateField
              label={`Fim da sprint ${sprint.sprint_number}`}
              value={sprintDates[sprint.id]?.end ?? ""}
              onChange={(value) => setSprintDates((prev) => ({
                ...prev,
                [sprint.id]: { start: prev[sprint.id]?.start ?? "", end: value }
              }))}
            />
          </label>
        </div>
      ))}
      <label>
        Motivo do replanejamento
        <input
          required
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Ex.: prazos replanejados para iniciar em 04/01"
          style={{ width: "100%" }}
        />
      </label>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="primary-button" type="submit" disabled={saving}>
          {saving ? "Salvando..." : "Salvar replanejamento"}
        </button>
        <button className="secondary-button" type="button" onClick={onClose}>Cancelar</button>
      </div>
    </form>
  );
}
