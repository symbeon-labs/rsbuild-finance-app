"use client";

import { useCallback, useEffect, useState } from "react";

type Identity = {
  id: string; display_name: string; phone_e164: string; role: string;
  scopes: string[]; status: string;
};

type Config = {
  state: string; locked: boolean; connected?: boolean;
  officialNumber?: string | null; webhookPath?: string;
  pieces?: { label: string; present: boolean }[]; missing?: string[];
  qaFirst?: boolean; identityCounts?: Record<string, number>;
  lastMessageAt?: string | null;
};

const SCOPE_LABELS: Record<string, string> = {
  estado_dia: "Estado do dia", titulo: "Consultar título", documento: "Documentos",
  propostas: "Propostas", entrada_documento: "Enviar OFX/foto", auditoria_diaria: "Auditoria diária"
};
const STATUS_LABELS: Record<string, string> = {
  pending_optin: "Aguardando confirmação", active: "Ativo",
  suspended: "Suspenso", revoked: "Revogado"
};

function LockIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="4" y="10" width="16" height="10" rx="2.5" stroke="currentColor" strokeWidth="1.8" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="12" cy="15" r="1.8" fill="currentColor" />
    </svg>
  );
}

/**
 * WhatsApp da Rubi na Central — em desenvolvimento.
 * Cliente vê o cadeado; configuração só no bastidor RSBUILD
 * (o servidor decide, esta tela só reflete). Segredo nunca em tela:
 * estado da conexão mostra presença/ausência, nunca valor.
 * Leitura + entrada de arquivo; nada executa pela conversa. QA primeiro.
 */
export function RubiWhatsAppPanel({ organizationId }: { organizationId: string }) {
  const [config, setConfig] = useState<Config | null>(null);
  const [identities, setIdentities] = useState<Identity[]>([]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [scopes, setScopes] = useState<string[]>(["estado_dia", "titulo", "documento"]);
  const [notice, setNotice] = useState<string | null>(null);
  const [auditEnabled, setAuditEnabled] = useState(false);
  const [auditTime, setAuditTime] = useState("09:30");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const cfg = await fetch(`/api/rubi/whatsapp/config?organizationId=${organizationId}`, { cache: "no-store" });
    const cfgData = cfg.ok ? await cfg.json().catch(() => null) : null;
    setConfig(cfgData ?? { state: "em_desenvolvimento", locked: true });
    if (!cfgData || cfgData.locked) return;
    const response = await fetch(`/api/rubi/whatsapp/identities?organizationId=${organizationId}`, { cache: "no-store" });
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

  const badge = (
    <span style={{
      fontSize: 10.5, fontWeight: 800, letterSpacing: ".6px", textTransform: "uppercase",
      color: "var(--rsbuild-terracotta, #B5583C)",
      border: "1px solid var(--rsbuild-terracotta, #B5583C)", borderRadius: 999, padding: "2px 9px"
    }}>
      Em desenvolvimento
    </span>
  );

  if (config === null || config.locked) {
    return (
      <section aria-label="Rubi no WhatsApp" className="card" style={{ display: "grid", gap: 8, padding: "18px 20px", borderRadius: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ color: "var(--muted)", display: "grid", placeItems: "center" }}><LockIcon /></span>
          <h3 style={{ margin: 0, fontSize: 16, color: "var(--ink)" }}>Rubi no WhatsApp</h3>
          {badge}
        </div>
        <p style={{ margin: 0, color: "var(--muted)", fontSize: 13.5, lineHeight: 1.55 }}>
          {config === null
            ? "Verificando…"
            : "Ainda não liberado para a sua empresa. Quando abrir, a Rubi vai ler, responder e arquivar OFX/foto por lá — baixa e confirmação continuam aqui na plataforma."}
        </p>
      </section>
    );
  }

  return (
    <section aria-label="Rubi no WhatsApp — configuração RSBUILD" className="card"
      style={{ display: "grid", gap: 14, padding: "18px 20px", borderRadius: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <h3 style={{ margin: 0, fontSize: 16, color: "var(--ink)" }}>Rubi no WhatsApp</h3>
        {badge}
        <span style={{ color: "var(--muted)", fontSize: 12.5 }}>configuração · bastidor RSBUILD</span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))", gap: 10 }}>
        <div>
          <strong style={{ fontSize: 13.5, color: config.connected ? "var(--success, #2E7D52)" : "var(--rsbuild-terracotta, #B5583C)" }}>
            {config.connected ? "Conexão configurada" : "Conexão pendente"}
          </strong>
          <p style={{ margin: "3px 0 0", color: "var(--muted)", fontSize: 12.5, lineHeight: 1.5 }}>
            Número oficial: {config.officialNumber ?? "não registrado"}<br />
            Webhook: <code>{config.webhookPath}</code>
          </p>
        </div>
        <div>
          <strong style={{ fontSize: 13.5, color: "var(--ink)" }}>Peças da conexão</strong>
          <ul style={{ margin: "3px 0 0", padding: 0, listStyle: "none", color: "var(--muted)", fontSize: 12.5, lineHeight: 1.6 }}>
            {(config.pieces ?? []).map((piece) => (
              <li key={piece.label}>{piece.present ? "✓" : "○"} {piece.label}</li>
            ))}
          </ul>
        </div>
        <div>
          <strong style={{ fontSize: 13.5, color: "var(--ink)" }}>Estado neste workspace</strong>
          <p style={{ margin: "3px 0 0", color: "var(--muted)", fontSize: 12.5, lineHeight: 1.5 }}>
            {config.qaFirst ? "Ambiente QA — homologação primeiro." : "Fora do QA: cadastro segue bloqueado até homologar."}<br />
            Celulares: {Object.entries(config.identityCounts ?? {}).map(([s, n]) => `${n} ${STATUS_LABELS[s] ?? s}`).join(" · ") || "nenhum"}<br />
            Última mensagem: {config.lastMessageAt ? new Date(config.lastMessageAt).toLocaleString("pt-BR") : "nenhuma"}
          </p>
        </div>
      </div>
      <p style={{ margin: 0, color: "var(--muted)", fontSize: 12.5, lineHeight: 1.5 }}>
        Credenciais ficam no ambiente seguro do servidor — nunca nesta tela nem no chat.
        Por lá a Rubi só lê, responde e arquiva OFX/foto; baixa e confirmação continuam na plataforma.
      </p>

      {notice && <div className="notice" role="status">{notice}</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
        <label>Nome<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome da pessoa" /></label>
        <label>Celular com DDD<input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(71) 99999-9999" inputMode="tel" /></label>
        <button type="button" onClick={create} disabled={busy || name.trim().length < 2 || phone.replace(/\D/g, "").length < 10}>
          Cadastrar celular
        </button>
      </div>
      <fieldset>
        <legend>O que essa pessoa pode fazer</legend>
        {Object.entries(SCOPE_LABELS).map(([scope, label]) => (
          <label key={scope} style={{ marginRight: 12 }}>
            <input type="checkbox" checked={scopes.includes(scope)}
              onChange={(e) => setScopes((prev) => e.target.checked ? [...prev, scope] : prev.filter((s) => s !== scope))} />
            {" "}{label}
          </label>
        ))}
      </fieldset>
      <ul style={{ margin: 0, paddingLeft: 18 }}>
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
      <div>
        <label>
          <input type="checkbox" checked={auditEnabled} onChange={(e) => saveAudit(e.target.checked, auditTime)} />
          {" "}Auditoria diária da Rubi às{" "}
        </label>
        <input type="time" value={auditTime} onChange={(e) => saveAudit(auditEnabled, e.target.value)} aria-label="Horário da auditoria diária" />
        <span> (America/Bahia) — resumo só para celulares com escopo Auditoria diária.</span>
      </div>
    </section>
  );
}
