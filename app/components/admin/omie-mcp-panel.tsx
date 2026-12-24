"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * MCP oficial da Omie na governança RSBUILD: estado por organização,
 * conectar/desconectar, escopo somente leitura. Sem segredo na tela.
 * A Rubi do Workspace consulta; a Rubi Central governa a conexão.
 */
export function OmieMcpPanel({ organizations }: {
  organizations: Array<{ id: string; name: string }>;
}) {
  const [organizationId, setOrganizationId] = useState(organizations[0]?.id ?? "");
  const [status, setStatus] = useState<string>("…");
  const [configured, setConfigured] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!organizationId) return;
    const res = await fetch(`/api/agents/omie-mcp?organizationId=${organizationId}`, { cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    setConfigured(Boolean(json.configured));
    setStatus(json.status ?? "unavailable");
  }, [organizationId]);

  useEffect(() => { void load(); }, [load]);

  async function connect() {
    setBusy(true);
    try {
      const res = await fetch("/api/agents/omie-mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "connect", organizationId })
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.authorizeUrl) window.location.href = json.authorizeUrl;
      else setStatus(json.error ?? "erro");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    try {
      await fetch(`/api/agents/omie-mcp?organizationId=${organizationId}`, { method: "DELETE" });
      await load();
    } finally {
      setBusy(false);
    }
  }

  const label = status === "connected" ? "Conectado"
    : status === "expired" ? "Expirado"
    : status === "unavailable" ? "Indisponível (migration pendente)"
    : "Não conectado";

  return (
    <section aria-label="MCP Omie" style={{ display: "grid", gap: 10 }}>
      <h3 style={{ margin: 0 }}>MCP Omie · somente leitura</h3>
      <p style={{ margin: 0, opacity: 0.8 }}>
        Consulta pontual governada da Rubi do Workspace ao MCP oficial da Omie.
        Não substitui o registro permanente. QA primeiro.
      </p>
      <label style={{ display: "grid", gap: 6 }}>
        Organização
        <select value={organizationId} onChange={(event) => setOrganizationId(event.target.value)}>
          {organizations.map((org) => (
            <option key={org.id} value={org.id}>{org.name}</option>
          ))}
        </select>
      </label>
      <div>Estado: <strong>{label}</strong>{configured ? "" : " · aguardando client ID da Omie"}</div>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" disabled={busy || !configured} onClick={connect} style={{ minHeight: 44 }}>
          Conectar
        </button>
        <button type="button" disabled={busy || status !== "connected"} onClick={disconnect} style={{ minHeight: 44 }}>
          Desconectar
        </button>
      </div>
    </section>
  );
}
