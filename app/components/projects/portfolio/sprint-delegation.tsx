"use client";

import { useCallback, useEffect, useState } from "react";
import { agentKindLabels, delegationStatusLabels, type DelegationAgentKind, type DelegationStatus } from "@/lib/sprint-delegation";

type Delegation = {
  id: string; objective: string; allowed: string; forbidden: string;
  done_criteria: string; due_date: string | null; agent_kind: DelegationAgentKind;
  agent_label: string; status: DelegationStatus; evidence: string; progress_note: string;
};

const NEXT_ACTIONS: Partial<Record<DelegationStatus, { status: DelegationStatus; label: string }[]>> = {
  proposed: [{ status: "approved", label: "Aprovar delegação" }, { status: "rejected", label: "Rejeitar" }],
  approved: [{ status: "active", label: "Começar" }, { status: "escalated", label: "Escalar à Rubi Central" }],
  active: [{ status: "delivered", label: "Entregar com evidência" }, { status: "blocked", label: "Bloquear" }, { status: "escalated", label: "Escalar" }],
  blocked: [{ status: "active", label: "Retomar" }, { status: "escalated", label: "Escalar" }],
  escalated: [{ status: "active", label: "Retomar" }],
  delivered: [{ status: "accepted", label: "Aceitar entrega" }, { status: "changes_requested", label: "Pedir ajustes" }],
  changes_requested: [{ status: "active", label: "Retomar" }]
};

export function SprintDelegationPanel({ projectId, sprintId, workspaceOrganizationId, workspaceLabel, canContribute }: {
  projectId: string; sprintId: string; workspaceOrganizationId?: string; workspaceLabel: string; canContribute: boolean;
}) {
  const [items, setItems] = useState<Delegation[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "unavailable">("loading");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [form, setForm] = useState({ objective: "", allowed: "", forbidden: "", doneCriteria: "", dueDate: "", agentKind: "rubi_workspace", agentLabel: "" });
  const [evidence, setEvidence] = useState<Record<string, string>>({});
  const url = `/api/projects/${projectId}/sprints/${sprintId}/delegations`;

  const load = useCallback(async () => {
    try {
      const res = await fetch(url);
      if (!res.ok) { setState("unavailable"); return; }
      const data = await res.json();
      setItems(data.delegations ?? []); setState("ready");
    } catch { setState("unavailable"); }
  }, [url]);
  useEffect(() => { void load(); }, [load]);

  async function propose() {
    if (!workspaceOrganizationId) { setMessage("Workspace da sprint não identificado."); return; }
    setBusy(true); setMessage("");
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, workspaceOrganizationId, dueDate: form.dueDate || null }) });
    setBusy(false);
    if (!res.ok) { const d = await res.json().catch(() => ({})); setMessage(`Não entrou: ${d.error ?? res.status}. Confira escopo, pode/não pode e critério de pronto.`); return; }
    setOpen(false); setForm({ objective: "", allowed: "", forbidden: "", doneCriteria: "", dueDate: "", agentKind: "rubi_workspace", agentLabel: "" });
    await load();
  }

  async function transition(item: Delegation, status: DelegationStatus) {
    setBusy(true); setMessage("");
    const res = await fetch(url, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ delegationId: item.id, status, evidence: evidence[item.id] ?? "" }) });
    setBusy(false);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setMessage(d.error === "proposer_cannot_approve" ? "Quem propõe não aprova — outra pessoa aprova." : d.error === "evidence_required" ? "Entrega exige evidência verificável (link ou registro)." : `Não entrou: ${d.error ?? res.status}`);
      return;
    }
    await load();
  }

  return (
    <div style={{ marginTop: 20, borderTop: "1px solid var(--line)", paddingTop: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <strong style={{ fontSize: 13 }}>Delegação a agente · escopo fechado</strong>
        {canContribute && state === "ready" && (
          <button type="button" onClick={() => setOpen(!open)} style={{ minHeight: 44, padding: "8px 14px", borderRadius: 10, fontWeight: 700 }}>
            {open ? "Fechar" : "Delegar sprint"}
          </button>
        )}
      </div>
      {state === "loading" && <p className="muted" style={{ fontSize: 12.5 }}>Carregando delegações…</p>}
      {state === "unavailable" && <p className="muted" style={{ fontSize: 12.5 }}>Delegações indisponíveis — migration pendente de aplicação (gate).</p>}
      {message && <p role="alert" style={{ fontSize: 12.5, color: "#B91C1C" }}>{message}</p>}

      {open && (
        <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
          <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>Workspace: {workspaceLabel}. Proposta nasce aguardando aprovação de outra pessoa; nada executa fora do escopo.</p>
          <label style={{ fontSize: 12.5 }}>Agente responsável
            <select value={form.agentKind} onChange={(e) => setForm({ ...form, agentKind: e.target.value })} style={{ display: "block", width: "100%", minHeight: 44, fontSize: 16 }}>
              <option value="rubi_workspace">Rubi do Workspace</option>
              <option value="rubi_central">Rubi Central</option>
              <option value="external_agent">Agente externo (ex.: Muse)</option>
            </select>
          </label>
          {form.agentKind === "external_agent" && (
            <input aria-label="Nome do agente externo" placeholder="Nome do agente externo" value={form.agentLabel} onChange={(e) => setForm({ ...form, agentLabel: e.target.value })} style={{ minHeight: 44, fontSize: 16 }} />
          )}
          <textarea aria-label="Objetivo" placeholder="Objetivo da sprint delegada" value={form.objective} onChange={(e) => setForm({ ...form, objective: e.target.value })} rows={2} style={{ fontSize: 16 }} />
          <textarea aria-label="O que pode" placeholder="O que pode fazer" value={form.allowed} onChange={(e) => setForm({ ...form, allowed: e.target.value })} rows={2} style={{ fontSize: 16 }} />
          <textarea aria-label="O que não pode" placeholder="O que não pode — fora disso, escala" value={form.forbidden} onChange={(e) => setForm({ ...form, forbidden: e.target.value })} rows={2} style={{ fontSize: 16 }} />
          <textarea aria-label="Critério de pronto" placeholder="Critério de pronto com evidência verificável" value={form.doneCriteria} onChange={(e) => setForm({ ...form, doneCriteria: e.target.value })} rows={2} style={{ fontSize: 16 }} />
          <label style={{ fontSize: 12.5 }}>Prazo <input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} style={{ minHeight: 44, fontSize: 16 }} /></label>
          <button type="button" disabled={busy} onClick={() => void propose()} style={{ minHeight: 48, borderRadius: 10, fontWeight: 800, background: "var(--rsbuild-terracotta)", color: "#fff", border: 0 }}>
            Propor delegação
          </button>
        </div>
      )}

      {items.length === 0 && state === "ready" && <p className="muted" style={{ fontSize: 12.5 }}>Nenhuma delegação nesta sprint ainda.</p>}
      <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
        {items.map((item) => (
          <article key={item.id} style={{ border: "1px solid var(--line)", borderRadius: 14, padding: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
              <strong style={{ fontSize: 13.5 }}>{agentKindLabels[item.agent_kind]}{item.agent_label ? ` · ${item.agent_label}` : ""}</strong>
              <span className="subtle-tag">{delegationStatusLabels[item.status]}</span>
            </div>
            <p style={{ fontSize: 13, margin: "8px 0 4px" }}>{item.objective}</p>
            <p className="muted" style={{ fontSize: 12.5, margin: "2px 0" }}>Pode: {item.allowed}</p>
            <p className="muted" style={{ fontSize: 12.5, margin: "2px 0" }}>Não pode: {item.forbidden}</p>
            <p className="muted" style={{ fontSize: 12.5, margin: "2px 0" }}>Pronto quando: {item.done_criteria}{item.due_date ? ` · prazo ${item.due_date}` : ""}</p>
            {item.progress_note && <p style={{ fontSize: 12.5 }}>Progresso: {item.progress_note}</p>}
            {item.evidence && <p style={{ fontSize: 12.5 }}>Evidência: {item.evidence}</p>}
            {canContribute && (NEXT_ACTIONS[item.status]?.length ?? 0) > 0 && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                {item.status === "active" && (
                  <input aria-label="Evidência da entrega" placeholder="Evidência (link ou registro)" value={evidence[item.id] ?? ""} onChange={(e) => setEvidence({ ...evidence, [item.id]: e.target.value })} style={{ flex: "1 1 220px", minHeight: 44, fontSize: 16 }} />
                )}
                {NEXT_ACTIONS[item.status]!.map((action) => (
                  <button key={action.status} type="button" disabled={busy} onClick={() => void transition(item, action.status)} style={{ minHeight: 44, padding: "8px 14px", borderRadius: 10, fontWeight: 700 }}>
                    {action.label}
                  </button>
                ))}
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
