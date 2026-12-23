"use client";

import { useCallback, useEffect, useState } from "react";

type Identity = {
  id: string; display_name: string; phone_e164: string; role: string;
  scopes: string[]; status: string;
};

const SCOPE_LABELS: Record<string, string> = {
  estado_dia: "Estado do dia", titulo: "Consultar título", documento: "Documentos",
  propostas: "Propostas", entrada_documento: "Enviar OFX/foto", auditoria_diaria: "Auditoria diária"
};
const STATUS_LABELS: Record<string, string> = {
  pending_optin: "Aguardando confirmação", active: "Ativo",
  suspended: "Suspenso", revoked: "Revogado"
};

/**
 * Cadastro de celulares da Rubi no WhatsApp pelo próprio cliente.
 * Owner/admin cadastra; a pessoa confirma com código na primeira mensagem
 * antes de qualquer dado. Leitura + entrada de arquivo; nada executa.
 */
export function RubiWhatsAppPanel({ organizationId }: { organizationId: string }) {
  const [identities, setIdentities] = useState<Identity[]>([]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [scopes, setScopes] = useState<string[]>(["estado_dia", "titulo", "documento"]);
  const [notice, setNotice] = useState<string | null>(null);
  const [auditEnabled, setAuditEnabled] = useState(false);
  const [auditTime, setAuditTime] = useState("09:30");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch(`/api/rubi/whatsapp/identities?organizationId=${organizationId}`);
    if (!response.ok) { setNotice("Cadastro do WhatsApp indisponível neste ambiente."); return; }
    const data = await response.json();
    setIdentities(data.identities ?? []);
    setAuditEnabled(Boolean(data.dailyAudit?.enabled));
    setAuditTime(String(data.dailyAudit?.local_time ?? "09:30").slice(0, 5));
  }, [organizationId]);

  useEffect(() => { void load(); }, [load]);

  async function create() {
    setBusy(true); setNotice(null);
    const response = await fetch("/api/rubi/whatsapp/identities", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ organizationId, displayName: name, phone, role: "operator", scopes })
    });
    const data = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setNotice(data.error === "whatsapp_qa_only"
        ? "Nesta fase o WhatsApp da Rubi só funciona no ambiente QA, em homologação."
        : data.error === "phone_already_registered" ? "Este celular já está cadastrado."
        : "Não consegui cadastrar. Confira nome e celular com DDD.");
      return;
    }
    setName(""); setPhone("");
    setNotice(`Cadastrado. Passe este código para a pessoa enviar à Rubi: confirmar ${data.optinCode} (vale 72h).`);
    await load();
  }

  async function act(identityId: string, action: "revoke" | "suspend") {
    await fetch("/api/rubi/whatsapp/identities", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identityId, action })
    });
    await load();
  }

  async function saveAudit(enabled: boolean, localTime: string) {
    setAuditEnabled(enabled); setAuditTime(localTime);
    const response = await fetch("/api/rubi/whatsapp/identities", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "daily_audit_config", organizationId, enabled, localTime, timezone: "America/Bahia" })
    });
    if (!response.ok) setNotice("Auditoria diária indisponível neste ambiente (QA primeiro).");
  }

  return (
    <section aria-label="Rubi no WhatsApp" style={{ marginTop: 24 }}>
      <h3>Rubi no WhatsApp</h3>
      <p>Cadastre os celulares da sua empresa. A pessoa confirma com código antes de receber qualquer dado. Por lá a Rubi só lê, responde e arquiva OFX/foto — baixa e confirmação continuam aqui na plataforma.</p>
      {notice && <div className="notice" role="status">{notice}</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
        <label>Nome<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome da pessoa" /></label>
        <label>Celular com DDD<input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(71) 99999-9999" inputMode="tel" /></label>
        <button type="button" onClick={create} disabled={busy || name.trim().length < 2 || phone.replace(/\D/g, "").length < 10}>
          Cadastrar celular
        </button>
      </div>
      <fieldset style={{ marginTop: 12 }}>
        <legend>O que essa pessoa pode fazer</legend>
        {Object.entries(SCOPE_LABELS).map(([scope, label]) => (
          <label key={scope} style={{ marginRight: 12 }}>
            <input type="checkbox" checked={scopes.includes(scope)}
              onChange={(e) => setScopes((prev) => e.target.checked ? [...prev, scope] : prev.filter((s) => s !== scope))} />
            {" "}{label}
          </label>
        ))}
      </fieldset>
      <ul>
        {identities.map((identity) => (
          <li key={identity.id}>
            <strong>{identity.display_name}</strong> · {identity.phone_e164} · {STATUS_LABELS[identity.status] ?? identity.status}
            {" · "}{identity.scopes.map((s) => SCOPE_LABELS[s] ?? s).join(", ")}
            {identity.status !== "revoked" && (
              <>
                {" "}<button type="button" onClick={() => act(identity.id, "suspend")}>Suspender</button>
                {" "}<button type="button" onClick={() => act(identity.id, "revoke")}>Revogar</button>
              </>
            )}
          </li>
        ))}
      </ul>
      <label>
        <input type="checkbox" checked={auditEnabled} onChange={(e) => saveAudit(e.target.checked, auditTime)} />
        {" "}Auditoria diária da Rubi às{" "}
      </label>
      <input type="time" value={auditTime} onChange={(e) => saveAudit(auditEnabled, e.target.value)} aria-label="Horário da auditoria diária" />
      <span> (America/Bahia) — resumo só para celulares com escopo Auditoria diária.</span>
    </section>
  );
}
