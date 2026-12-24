"use client";

import { useCallback, useEffect, useState } from "react";

type Organization = { id: string; displayName: string };

const fieldStyle = { display: "grid", gap: 5, fontSize: 12.5, fontWeight: 700, color: "var(--ink)" } as const;
const inputStyle = {
  minHeight: 44, padding: "9px 12px", borderRadius: 8, border: "1px solid var(--line)",
  background: "var(--surface)", color: "var(--ink)", fontSize: 16,
} as const;

/**
 * Configuração de privacidade por workspace: controlador e DPO visíveis
 * na governança. Sem migration aplicada, a API responde indisponível e
 * a tela diz isso — nenhum contato é presumido.
 */
export function LgpdPrivacyPanel({ organizations }: { organizations: Organization[] }) {
  const [organizationId, setOrganizationId] = useState(organizations[0]?.id ?? "");
  const [controllerName, setControllerName] = useState("");
  const [dpoName, setDpoName] = useState("");
  const [dpoEmail, setDpoEmail] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    if (!organizationId && organizations[0]) setOrganizationId(organizations[0].id);
  }, [organizationId, organizations]);

  const load = useCallback(async () => {
    if (!organizationId) return;
    setStatus("Lendo configuração deste workspace…");
    try {
      const res = await fetch(`/api/lgpd?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setUnavailable(true);
        setStatus(data.detail || "Camada LGPD indisponível neste ambiente.");
        return;
      }
      setUnavailable(false);
      setControllerName(data.settings?.controller_name ?? "");
      setDpoName(data.settings?.dpo_name ?? "");
      setDpoEmail(data.settings?.dpo_email ?? "");
      setStatus(data.settings?.dpo_email
        ? `DPO configurado: ${data.settings.dpo_name ? `${data.settings.dpo_name} · ` : ""}${data.settings.dpo_email}`
        : "DPO ainda não configurado neste workspace.");
    } catch {
      setUnavailable(true);
      setStatus("Sem leitura da configuração agora.");
    }
  }, [organizationId]);

  useEffect(() => { void load(); }, [load]);

  async function save() {
    if (!organizationId || busy) return;
    if (!dpoEmail.includes("@")) { setStatus("Informe um e-mail válido do DPO."); return; }
    setBusy(true);
    try {
      const res = await fetch("/api/lgpd", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId, action: "settings",
          controllerName: controllerName.trim() || null,
          dpoName: dpoName.trim() || null,
          dpoEmail: dpoEmail.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || data.error || "lgpd_save_failed");
      setStatus(`DPO configurado: ${dpoName.trim() ? `${dpoName.trim()} · ` : ""}${dpoEmail.trim()}`);
      setUnavailable(false);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Não foi possível salvar.");
    } finally { setBusy(false); }
  }

  return (
    <details id="agents-lgpd" className="card cockpit-card" style={{ padding: 18, display: "grid", gap: 12 }}>
      <summary style={{ cursor: "pointer", fontWeight: 800, color: "var(--ink)", minHeight: 44 }}>
        Privacidade e LGPD · controlador e DPO por workspace
      </summary>
      <p style={{ margin: 0, color: "var(--muted)", fontSize: 13, lineHeight: 1.55 }}>
        O contato cadastrado aqui aparece na governança do workspace. Sem cadastro, a tela declara a ausência.
      </p>
      <label style={fieldStyle}>
        Workspace
        <select value={organizationId} onChange={(e) => setOrganizationId(e.target.value)} style={inputStyle}>
          {organizations.map((org) => <option key={org.id} value={org.id}>{org.displayName}</option>)}
        </select>
      </label>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
        <label style={fieldStyle}>
          Controlador
          <input value={controllerName} onChange={(e) => setControllerName(e.target.value)} style={inputStyle} placeholder="Empresa controladora" />
        </label>
        <label style={fieldStyle}>
          Nome do DPO
          <input value={dpoName} onChange={(e) => setDpoName(e.target.value)} style={inputStyle} placeholder="Encarregado de privacidade" />
        </label>
        <label style={fieldStyle}>
          E-mail do DPO
          <input type="email" value={dpoEmail} onChange={(e) => setDpoEmail(e.target.value)} style={inputStyle} placeholder="dpo@empresa.com.br" />
        </label>
      </div>
      {status && <p role="status" style={{ margin: 0, color: unavailable ? "#B42318" : "var(--muted)", fontSize: 13 }}>{status}</p>}
      <div>
        <button type="button" className="primary-button" onClick={save} disabled={busy || !organizationId} style={{ minHeight: 44 }}>
          {busy ? "Salvando…" : "Salvar controlador e DPO"}
        </button>
      </div>
    </details>
  );
}
