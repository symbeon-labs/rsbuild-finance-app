"use client";

import { useEffect, useState } from "react";

type PendingInvitation = {
  id: string;
  organization_id: string;
  email: string;
  role: string;
  status: string;
  expires_at: string;
  organizations?: { display_name?: string } | null;
};

export function PendingOrganizationInvitations() {
  const [items, setItems] = useState<PendingInvitation[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  async function refresh() {
    const response = await fetch("/api/organization-invitations", { cache: "no-store" });
    if (!response.ok) return;
    const data = await response.json();
    setItems(Array.isArray(data.invitations) ? data.invitations : []);
  }

  useEffect(() => { void refresh(); }, []);

  async function accept(invitationId: string) {
    setBusyId(invitationId);
    setNotice("");
    try {
      const response = await fetch("/api/organization-invitations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invitationId })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || data.error || "Não foi possível aceitar o convite.");
      setNotice("Convite aceito. Seu acesso ao workspace foi ativado.");
      await refresh();
      window.location.assign(`/?organizationId=${encodeURIComponent(data.organizationId)}`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha ao aceitar o convite.");
    } finally {
      setBusyId(null);
    }
  }

  if (!items.length && !notice) return null;
  return (
    <section className="panel" aria-label="Convites pendentes" style={{ margin: "16px 0", padding: 20 }}>
      <h2 style={{ marginTop: 0 }}>Convites para workspaces</h2>
      {items.map((item) => (
        <div key={item.id} style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between", padding: "12px 0", borderTop: "1px solid var(--line)" }}>
          <div>
            <strong>{item.organizations?.display_name || "Workspace"}</strong>
            <div style={{ color: "var(--muted)", fontSize: 13 }}>{item.email} · Papel: {item.role} · Expira em {new Date(item.expires_at).toLocaleDateString("pt-BR")}</div>
          </div>
          <button className="primary-button" type="button" disabled={busyId !== null} onClick={() => void accept(item.id)}>
            {busyId === item.id ? "Aceitando..." : "Aceitar convite"}
          </button>
        </div>
      ))}
      {notice && <p role="status" style={{ marginBottom: 0 }}>{notice}</p>}
    </section>
  );
}
