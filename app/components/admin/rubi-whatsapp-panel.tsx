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

const SCOPES: { id: string; label: string; icon: string }[] = [
  { id: "estado_dia", label: "Estado do dia", icon: "M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" },
  { id: "titulo", label: "Consultar título", icon: "M6 3h9l4 4v14H6zM9 12h7M9 16h5" },
  { id: "documento", label: "Documentos", icon: "M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" },
  { id: "propostas", label: "Propostas", icon: "M9 12l2 2 4-4M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z" },
  { id: "entrada_documento", label: "Enviar OFX/foto", icon: "M12 16V4M7 9l5-5 5 5M4 20h16" },
  { id: "auditoria_diaria", label: "Auditoria diária", icon: "M12 21a9 9 0 1 1 9-9M12 7v5l3 2M21 3v6h-6" }
];
const SCOPE_LABELS: Record<string, string> = Object.fromEntries(SCOPES.map((s) => [s.id, s.label]));
const STATUS_LABELS: Record<string, string> = {
  pending_optin: "Aguardando confirmação", active: "Ativo",
  suspended: "Suspenso", revoked: "Revogado"
};

function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}
const ICONS = {
  chat: "M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5zM8.5 11h.01M12 11h.01M15.5 11h.01",
  lock: "M6 11h12v10H6zM9 11V8a3 3 0 0 1 6 0v3M12 15.5h.01",
  plug: "M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0zM12 16v5",
  phone: "M7 3h4l2 5-2.5 1.5a12 12 0 0 0 5 5L17 12l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 5 5a2 2 0 0 1 2-2z",
  key: "M14 10a4 4 0 1 0 4 4c.6 0 1-.4 1-1v-2h3v-3h-3l-2.6-2.6A4 4 0 0 0 14 10zM7 13l-4 4v4h4v-3h3v-3z",
  clock: "M12 21a9 9 0 1 1 9-9M12 7v5l3 2",
  check: "M5 12.5l4.5 4.5L19 7.5",
  x: "M6 6l12 12M18 6L6 18",
  plus: "M12 5v14M5 12h14",
  shield: "M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6zM9 12l2 2 4-4"
};

/**
 * WhatsApp da Rubi na Central — em desenvolvimento.
 * Jornada: conexão → celulares → escopos → auditoria, cada etapa com
 * estado real. Cliente vê o cadeado; configuração só no bastidor RSBUILD
 * (o servidor decide, esta tela só reflete). Segredo nunca em tela:
 * conexão mostra presença/ausência, nunca valor. Leitura + entrada de
 * arquivo; nada executa pela conversa. QA primeiro.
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

  const badge = <span className="wa-badge">Em desenvolvimento</span>;

  if (config === null || config.locked) {
    return (
      <section aria-label="Rubi no WhatsApp" className="card wa-panel wa-panel--locked">
        <span className="wa-hex" aria-hidden="true"><Icon d={ICONS.lock} size={20} /></span>
        <div className="wa-locked-text">
          <div className="wa-head">
            <h3>Rubi no WhatsApp</h3>
            {badge}
          </div>
          <p role={config === null ? "status" : undefined}>
            {config === null
              ? "Verificando…"
              : "Ainda não liberado para a sua empresa. Quando abrir, a Rubi lê, responde e arquiva OFX/foto por lá — baixa e confirmação continuam aqui."}
          </p>
        </div>
      </section>
    );
  }

  const pieces = config.pieces ?? [];
  const piecesReady = pieces.filter((p) => p.present).length;
  const activePhones = identities.filter((i) => i.status === "active").length;
  const steps = [
    { icon: ICONS.plug, label: "Conexão", done: Boolean(config.connected),
      detail: config.connected ? "configurada" : `${piecesReady}/${pieces.length} peças` },
    { icon: ICONS.phone, label: "Celulares", done: activePhones > 0,
      detail: identities.length === 0 ? "nenhum" : `${activePhones} ativo${activePhones === 1 ? "" : "s"} · ${identities.length} no total` },
    { icon: ICONS.key, label: "Escopos", done: identities.some((i) => i.scopes.length > 0),
      detail: `${scopes.length} no novo cadastro` },
    { icon: ICONS.clock, label: "Auditoria", done: auditEnabled,
      detail: auditEnabled ? `diária às ${auditTime}` : "desligada" }
  ];
  const currentStep = steps.findIndex((s) => !s.done);

  return (
    <section aria-label="Rubi no WhatsApp — configuração RSBUILD" className="card wa-panel">
      <div className="wa-head">
        <span className="wa-hex" aria-hidden="true"><Icon d={ICONS.chat} size={20} /></span>
        <h3>Rubi no WhatsApp</h3>
        {badge}
        <span className="wa-head-note">
          {config.qaFirst ? "QA primeiro · bastidor RSBUILD" : "Fora do QA · cadastro bloqueado até homologar"}
        </span>
      </div>

      <ol className="wa-journey" aria-label="Jornada de configuração">
        {steps.map((step, index) => (
          <li key={step.label}
            className={`wa-step${step.done ? " is-done" : ""}${index === currentStep ? " is-current" : ""}`}
            aria-current={index === currentStep ? "step" : undefined}>
            <span className="wa-step-node"><Icon d={step.done ? ICONS.check : step.icon} size={16} /></span>
            <span className="wa-step-text"><strong>{step.label}</strong><small>{step.detail}</small></span>
          </li>
        ))}
      </ol>

      <div className="wa-block">
        <div className="wa-block-head">
          <Icon d={ICONS.plug} size={17} />
          <strong>{config.connected ? "Conexão configurada" : "Conexão pendente"}</strong>
          <span className={`wa-pill${config.connected ? " is-ok" : " is-warn"}`}>
            {config.officialNumber ?? "número não registrado"}
          </span>
        </div>
        <ul className="wa-pieces">
          {pieces.map((piece) => (
            <li key={piece.label} className={piece.present ? "is-ok" : "is-missing"}>
              <Icon d={piece.present ? ICONS.check : ICONS.x} size={14} /> {piece.label}
            </li>
          ))}
        </ul>
        <p className="wa-note">
          <Icon d={ICONS.shield} size={15} />
          Credenciais só no servidor — nunca nesta tela nem no chat.
          Webhook <code>{config.webhookPath}</code>
          {config.lastMessageAt
            ? <> · última mensagem {new Date(config.lastMessageAt).toLocaleString("pt-BR")}</>
            : <> · nenhuma mensagem ainda</>}
        </p>
      </div>

      {notice && <div className="notice" role="status">{notice}</div>}

      <div className="wa-block">
        <div className="wa-block-head">
          <Icon d={ICONS.phone} size={17} />
          <strong>Celulares autorizados</strong>
          <span className="wa-pill">{identities.length}</span>
        </div>
        {identities.length === 0 ? (
          <p className="wa-empty">Nenhum celular ainda. Cadastre a primeira pessoa abaixo — ela confirma com um código antes de falar com a Rubi.</p>
        ) : (
          <ul className="wa-people">
            {identities.map((identity) => (
              <li key={identity.id} className="wa-person">
                <span className="wa-avatar" aria-hidden="true">
                  {identity.display_name.trim().charAt(0).toUpperCase() || "?"}
                </span>
                <span className="wa-person-main">
                  <strong>{identity.display_name}</strong>
                  <small>{identity.phone_e164}</small>
                  <span className="wa-person-scopes">
                    {identity.scopes.map((s) => <em key={s}>{SCOPE_LABELS[s] ?? s}</em>)}
                  </span>
                </span>
                <span className={`wa-pill wa-status--${identity.status}`}>
                  {STATUS_LABELS[identity.status] ?? identity.status}
                </span>
                {identity.status !== "revoked" && (
                  <span className="wa-person-actions">
                    {identity.status === "active" && (
                      <button type="button" className="secondary-button" onClick={() => act(identity.id, "suspend")}>Suspender</button>
                    )}
                    <button type="button" className="secondary-button" onClick={() => act(identity.id, "revoke")}>Revogar</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}

        <div className="wa-form">
          <label className="wa-field">
            <span>Nome</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome da pessoa" autoComplete="name" />
          </label>
          <label className="wa-field">
            <span>Celular com DDD</span>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(71) 99999-9999" inputMode="tel" autoComplete="tel" />
          </label>
          <button type="button" className="primary-button wa-submit" onClick={create}
            disabled={busy || name.trim().length < 2 || phone.replace(/\D/g, "").length < 10}>
            <Icon d={ICONS.plus} size={16} /> {busy ? "Cadastrando…" : "Cadastrar celular"}
          </button>
        </div>

        <fieldset className="wa-scopes">
          <legend><Icon d={ICONS.key} size={15} /> O que essa pessoa pode fazer</legend>
          <div className="wa-chips">
            {SCOPES.map((scope) => {
              const selected = scopes.includes(scope.id);
              return (
                <button key={scope.id} type="button" aria-pressed={selected}
                  className={`wa-chip${selected ? " is-selected" : ""}`}
                  onClick={() => setScopes((prev) => selected ? prev.filter((s) => s !== scope.id) : [...prev, scope.id])}>
                  <Icon d={scope.icon} size={16} /> {scope.label}
                  {selected && <Icon d={ICONS.check} size={14} />}
                </button>
              );
            })}
          </div>
          <p className="wa-note">Leitura e entrada de arquivo. Baixa e confirmação continuam na plataforma.</p>
        </fieldset>
      </div>

      <div className="wa-block wa-audit">
        <div className="wa-block-head">
          <Icon d={ICONS.clock} size={17} />
          <strong>Auditoria diária</strong>
          <span className={`wa-pill${auditEnabled ? " is-ok" : ""}`}>{auditEnabled ? `às ${auditTime}` : "desligada"}</span>
        </div>
        <div className="wa-audit-controls">
          <button type="button" role="switch" aria-checked={auditEnabled}
            aria-label="Auditoria diária da Rubi"
            className={`wa-switch${auditEnabled ? " is-on" : ""}`}
            onClick={() => saveAudit(!auditEnabled, auditTime)}>
            <span aria-hidden="true" />
          </button>
          <label className="wa-field wa-field--time">
            <span>Horário (America/Bahia)</span>
            <input type="time" value={auditTime} disabled={!auditEnabled}
              onChange={(e) => saveAudit(auditEnabled, e.target.value)} />
          </label>
          <p className="wa-note">Resumo só para celulares com escopo Auditoria diária.</p>
        </div>
      </div>
    </section>
  );
}
