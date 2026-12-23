"use client";

import { useEffect, useMemo, useState } from "react";
import type { NavSection } from "@/app/types/workspace";
import {
  buildLocalRubiAssistReply,
  canAccessRubiAdvancedChannel,
  getRubiSectionMeta,
  isHoldingWorkspace,
  resolveContextualSkills,
  stripRubiMarkdown,
  type RubiSkill,
  type RubiWorkspaceContext
} from "@/lib/rubi-context";

interface ToolTrace {
  name: string;
  status: string;
  summary: string;
}

interface ProposalCard {
  id: string;
  toolName: string;
  title: string;
  summary: string;
  previewLines: string[];
  status: "pending" | "approved" | "executed" | "rejected";
}

interface ChannelMessage {
  id: string;
  role: "user" | "rubi";
  text: string;
  badge?: string;
  suggestedSection?: NavSection;
  toolTrace?: ToolTrace[];
  proposals?: ProposalCard[];
}

interface RubiChannelDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceContext?: RubiWorkspaceContext;
  onNavigateToSection?: (section: NavSection) => void;
  onOpenGuides?: () => void;
  onOpenWorkspaceMap?: () => void;
}

export function RubiChannelDrawer({
  isOpen,
  onClose,
  workspaceContext,
  onNavigateToSection,
  onOpenGuides,
  onOpenWorkspaceMap
}: RubiChannelDrawerProps) {
  const skills = useMemo(() => resolveContextualSkills(workspaceContext), [workspaceContext]);
  const sectionMeta = useMemo(
    () => getRubiSectionMeta(workspaceContext?.currentSection, workspaceContext?.userEmail),
    [workspaceContext?.currentSection, workspaceContext?.userEmail]
  );
  const companyLabel =
    workspaceContext?.companyName?.trim() ||
    (isHoldingWorkspace(workspaceContext) ? "RSBUILD Holding" : "Workspace Operacional");
  const canSeeAdvancedDetails = canAccessRubiAdvancedChannel(workspaceContext?.userEmail);

  const [messages, setMessages] = useState<ChannelMessage[]>([]);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [llmStatus, setLlmStatus] = useState<{
    checked: boolean;
    connected: boolean;
    provider: string | null;
    executionEnabled: boolean;
    executionReason: string | null;
  }>({ checked: false, connected: false, provider: null, executionEnabled: false, executionReason: null });

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const organizationId = workspaceContext?.organizationId;
    const statusUrl = organizationId
      ? `/api/rubi/assist?organizationId=${encodeURIComponent(organizationId)}`
      : "/api/rubi/assist";
    fetch(statusUrl, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setLlmStatus({
          checked: true,
          connected: Boolean(data.freeLlmConnected),
          provider: data.configuredProvider ?? null,
          executionEnabled: Boolean(data.executionEnabled),
          executionReason: data.executionReason ?? null
        });
      })
      .catch(() => {
        if (active) setLlmStatus({ checked: true, connected: false, provider: null, executionEnabled: false, executionReason: "ia_nao_configurada" });
      });

    return () => {
      active = false;
    };
  }, [isOpen, workspaceContext?.organizationId]);

  useEffect(() => {
    if (!isOpen) return;
    setMessages([
      {
        id: "welcome",
        role: "rubi",
        badge: `${sectionMeta.domain} · ${sectionMeta.title}`,
        text: workspaceContext?.selectedReconciliation
          ? `Estou alinhada ao contexto de ${companyLabel} na tela "${sectionMeta.title}" e tenho o movimento selecionado. Posso explicar os dados e as evidências do título sugerido; a confirmação da baixa continua sendo sua.`
          : `Estou alinhada ao contexto de ${companyLabel} na tela "${sectionMeta.title}". Escolha uma skill operacional abaixo ou envie uma pergunta para o canal.`
      }
    ]);
  }, [isOpen, companyLabel, sectionMeta.domain, sectionMeta.title, workspaceContext?.selectedReconciliation]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  async function submitPrompt(textToSend: string, matchedSkill?: RubiSkill) {
    const clean = textToSend.trim();
    if (!clean || busy) return;

    const userMsg: ChannelMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: clean
    };
    setMessages((prev) => [...prev, userMsg]);
    setPrompt("");
    setBusy(true);

    try {
      const res = await fetch("/api/rubi/assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: clean,
          context: workspaceContext ?? {}
        })
      });

      if (res.ok) {
        const data = (await res.json()) as {
          reply: string;
          mode: "llm" | "local_context" | "tools";
          provider?: string;
          suggestedSection?: NavSection;
          aiConfigured?: boolean;
          toolTrace?: ToolTrace[];
          proposals?: ProposalCard[];
        };
        setMessages((prev) => [
          ...prev,
          {
            id: `r-${Date.now()}`,
            role: "rubi",
            badge: data.mode === "tools"
              ? "Rubi · ferramenta"
              : data.mode === "llm" && data.provider
                ? `LLM · ${data.provider.toUpperCase()}`
                : data.aiConfigured === false
                  ? "IA não configurada · contexto local"
                  : matchedSkill?.statusLabel || "Canal Contextual · Local",
            text: data.reply,
            suggestedSection: matchedSkill?.targetSection ?? data.suggestedSection,
            toolTrace: data.toolTrace ?? [],
            proposals: data.proposals ?? []
          }
        ]);
        return;
      }
    } catch {
      // Fall back smoothly to deterministic local contextual response
    } finally {
      setBusy(false);
    }

    const fallback = buildLocalRubiAssistReply(clean, workspaceContext);
    setMessages((prev) => [
      ...prev,
      {
        id: `r-${Date.now()}`,
        role: "rubi",
        badge: matchedSkill?.statusLabel || "Canal Contextual · Local",
        text: fallback.reply,
        suggestedSection: matchedSkill?.targetSection ?? fallback.suggestedSection
      }
    ]);
  }

  async function decideProposal(messageId: string, proposal: ProposalCard, decision: "confirm" | "decline") {
    const organizationId = workspaceContext?.organizationId;
    if (!organizationId || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/rubi/proposals/${proposal.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId, decision })
      });
      const data = (await res.json().catch(() => null)) as { summary?: string; error?: string; status?: string } | null;
      const nextStatus = res.ok && decision === "confirm"
        ? data?.status === "approved" ? "approved" : "executed"
        : res.ok ? "rejected" : proposal.status;
      const note = res.ok
        ? data?.summary || (decision === "confirm" ? "Proposta confirmada." : "Proposta recusada.")
        : data?.error === "dados_alterados"
          ? "Os dados mudaram desde a proposta. Ela não foi aplicada."
          : data?.error === "papel_insuficiente"
            ? "Seu papel não confirma esta proposta."
            : data?.error === "proposta_aprovada_sem_aplicacao"
              ? "A proposta foi aprovada anteriormente, mas a classificação não foi aplicada. É necessária uma nova proposta."
              : "Não foi possível concluir a proposta.";
      setMessages((prev) => prev.map((message) => message.id === messageId
        ? {
            ...message,
            text: `${message.text}\n\n${note}`,
            proposals: message.proposals?.map((item) => item.id === proposal.id ? { ...item, status: nextStatus } : item)
          }
        : message));
    } finally {
      setBusy(false);
    }
  }

  const statusLabel = !llmStatus.checked
    ? "Verificando IA…"
    : !llmStatus.connected
      ? "IA não configurada"
      : llmStatus.executionEnabled
        ? `Execução ligada · ${llmStatus.provider?.toUpperCase() ?? "LLM"}`
        : "Execução desligada";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="rubi-channel-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9998,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        background: "rgba(12, 13, 16, 0.7)",
        backdropFilter: "blur(6px)",
        WebkitBackdropFilter: "blur(6px)"
      }}
    >
      <div
        id="rubi-channel-dialog"
        style={{
          display: "flex",
          flexDirection: "column",
          width: "100%",
          maxWidth: "700px",
          maxHeight: "min(88dvh, 720px)",
          background: "var(--surface)",
          border: "1px solid var(--line)",
          borderRadius: "14px",
          boxShadow: "0 24px 64px rgba(0,0,0,0.34), 0 0 0 1px rgba(181, 88, 60, 0.22)",
          color: "var(--ink)",
          overflow: "hidden"
        }}
      >
        {/* Cabeçalho */}
        <div
          style={{
            flexShrink: 0,
            padding: "16px 20px 14px",
            borderBottom: "1px solid var(--line)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: "12px",
            background: "color-mix(in srgb, var(--rsbuild-terracotta, #B5583C) 8%, var(--surface))"
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", marginBottom: "6px" }}>
              <span
                style={{
                  fontSize: "12px",
                  fontWeight: 700,
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  color: "var(--rsbuild-terracotta, #B5583C)",
                  background: "color-mix(in srgb, var(--rsbuild-terracotta, #B5583C) 14%, transparent)",
                  border: "1px solid color-mix(in srgb, var(--rsbuild-terracotta, #B5583C) 28%, transparent)",
                  padding: "2px 8px",
                  borderRadius: "999px"
                }}
              >
                Canal Operacional · {companyLabel}
              </span>
              <span
                style={{
                  fontSize: "12px",
                  fontWeight: 600,
                  color: llmStatus.executionEnabled ? "#15803d" : llmStatus.connected ? "#a16207" : "var(--muted)",
                  background: llmStatus.executionEnabled ? "rgba(22, 163, 74, 0.12)" : llmStatus.connected ? "rgba(202, 138, 4, 0.12)" : "var(--bg)",
                  border: llmStatus.executionEnabled ? "1px solid rgba(22, 163, 74, 0.3)" : "1px solid var(--line)",
                  padding: "2px 8px",
                  borderRadius: "999px"
                }}
              >
                {statusLabel}
              </span>
            </div>
            <h2 id="rubi-channel-title" style={{ margin: 0, fontSize: "18px", fontWeight: 700 }}>
              Rubi · Canal Contextual ({sectionMeta.title})
            </h2>
            {llmStatus.checked && !llmStatus.connected && (
              <p style={{ margin: "6px 0 0", fontSize: "12px", color: "var(--muted)" }}>
                IA não configurada. A Rubi responde só com o contexto local e não executa ferramentas.
              </p>
            )}
            {llmStatus.checked && llmStatus.connected && !llmStatus.executionEnabled && (
              <p style={{ margin: "6px 0 0", fontSize: "12px", color: "var(--muted)" }}>
                Execução desligada nesta organização. A conversa continua, sem ferramentas.
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar canal da Rubi"
            style={{
              flexShrink: 0,
              background: "transparent",
              border: "1px solid var(--line)",
              color: "var(--muted)",
              width: "30px",
              height: "30px",
              borderRadius: "8px",
              display: "grid",
              placeItems: "center",
              cursor: "pointer"
            }}
          >
            ✕
          </button>
        </div>

        {/* Corpo rolável */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            padding: "16px 20px",
            display: "grid",
            gap: "14px",
            alignContent: "start"
          }}
        >
          {/* Skills contextuais: catálogo privado não é renderizado para perfis comuns */}
          {skills.length > 0 && <div>
            <div
              style={{
                fontSize: "12.5px",
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.06em",
                color: "var(--muted)",
                marginBottom: "8px"
              }}
            >
              Skills e Automações deste Workspace
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                gap: "8px"
              }}
            >
              {skills.slice(0, 4).map((skill) => (
                <button
                  key={skill.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void submitPrompt(skill.promptTemplate, skill)}
                  style={{
                    textAlign: "left",
                    padding: "10px 12px",
                    borderRadius: "10px",
                    border: "1px solid var(--line)",
                    background: "var(--bg)",
                    color: "var(--ink)",
                    cursor: "pointer",
                    display: "grid",
                    gap: "4px"
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "6px", alignItems: "center" }}>
                    <span style={{ fontSize: "12.5px", fontWeight: 700 }}>{skill.title}</span>
                    <span
                      style={{
                        fontSize: "12px",
                        fontWeight: 600,
                        color: "var(--rsbuild-terracotta, #B5583C)",
                        whiteSpace: "nowrap"
                      }}
                    >
                      {skill.engine.toUpperCase()}
                    </span>
                  </div>
                  <span style={{ fontSize: "11.5px", color: "var(--muted)", lineHeight: 1.4 }}>
                    {skill.subtitle}
                  </span>
                </button>
              ))}
            </div>
          </div>}

          {/* Trilha de conversa */}
          <div style={{ display: "grid", gap: "10px" }}>
            {messages.map((msg) => (
              <div
                key={msg.id}
                style={{
                  justifySelf: msg.role === "user" ? "end" : "stretch",
                  maxWidth: msg.role === "user" ? "84%" : "100%",
                  padding: "11px 14px",
                  borderRadius: "10px",
                  border:
                    msg.role === "user"
                      ? "1px solid color-mix(in srgb, var(--rsbuild-terracotta, #B5583C) 35%, transparent)"
                      : "1px solid var(--line)",
                  background:
                    msg.role === "user"
                      ? "color-mix(in srgb, var(--rsbuild-terracotta, #B5583C) 10%, var(--surface))"
                      : "var(--bg)",
                  display: "grid",
                  gap: "6px"
                }}
              >
                {msg.badge && (
                  <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--rsbuild-terracotta, #B5583C)" }}>
                    {msg.badge}
                  </span>
                )}
                <div style={{ fontSize: "13px", lineHeight: 1.55, whiteSpace: "pre-line" }}>{stripRubiMarkdown(msg.text)}</div>
                {msg.toolTrace && msg.toolTrace.length > 0 && (
                  <div style={{ display: "grid", gap: "4px" }}>
                    {msg.toolTrace.map((trace, index) => (
                      <div key={`${msg.id}-tool-${index}`} style={{ fontSize: "11.5px", color: "var(--muted)" }}>
                        Ferramenta {trace.name} · {trace.status}: {trace.summary}
                      </div>
                    ))}
                  </div>
                )}
                {msg.proposals?.map((proposal) => (
                  <div
                    key={proposal.id}
                    style={{
                      border: "1px solid var(--line)",
                      borderRadius: "8px",
                      padding: "8px 10px",
                      display: "grid",
                      gap: "6px",
                      background: "var(--surface)"
                    }}
                  >
                    <strong style={{ fontSize: "12.5px" }}>{proposal.title}</strong>
                    <span style={{ fontSize: "12px" }}>{proposal.summary}</span>
                    {proposal.previewLines.map((line) => (
                      <span key={line} style={{ fontSize: "11.5px", color: "var(--muted)" }}>{line}</span>
                    ))}
                    {proposal.status === "pending" ? (
                      <div style={{ display: "flex", gap: "8px" }}>
                        <button type="button" className="primary-button" disabled={busy} onClick={() => void decideProposal(msg.id, proposal, "confirm")} style={{ fontSize: "11.5px", padding: "5px 10px" }}>
                          Confirmar
                        </button>
                        <button type="button" className="secondary-button" disabled={busy} onClick={() => void decideProposal(msg.id, proposal, "decline")} style={{ fontSize: "11.5px", padding: "5px 10px" }}>
                          Recusar
                        </button>
                      </div>
                    ) : (
                      <span style={{ fontSize: "11.5px", fontWeight: 700 }}>
                        {proposal.status === "approved"
                          ? "Aprovada · sem execução"
                          : proposal.status === "executed"
                            ? "Executada"
                            : "Recusada"}
                      </span>
                    )}
                  </div>
                ))}
                {msg.suggestedSection && onNavigateToSection && (
                  <div>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => {
                        onNavigateToSection(msg.suggestedSection!);
                        onClose();
                      }}
                      style={{ fontSize: "11.5px", padding: "5px 10px" }}
                    >
                      Abrir {getRubiSectionMeta(msg.suggestedSection).title}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Entrada + Atalhos */}
        <div
          style={{
            flexShrink: 0,
            padding: "12px 20px 14px",
            borderTop: "1px solid var(--line)",
            background: "var(--surface)",
            display: "grid",
            gap: "10px"
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitPrompt(prompt);
            }}
            style={{ display: "flex", gap: "8px" }}
          >
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              maxLength={1200}
              placeholder={`Pergunte algo sobre ${sectionMeta.title} em ${companyLabel}…`}
              style={{
                flex: 1,
                minWidth: 0,
                padding: "9px 12px",
                borderRadius: "8px",
                border: "1px solid var(--line)",
                background: "var(--bg)",
                color: "var(--ink)",
                fontSize: "13px"
              }}
            />
            <button
              type="submit"
              className="primary-button"
              disabled={busy || !prompt.trim()}
              style={{ padding: "9px 16px", fontSize: "12.5px", whiteSpace: "nowrap" }}
            >
              {busy ? (llmStatus.executionEnabled ? "Consultando ferramentas…" : "Analisando…") : "Enviar"}
            </button>
          </form>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              {onOpenWorkspaceMap && (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    onClose();
                    onOpenWorkspaceMap();
                  }}
                  style={{ fontSize: "11.5px", padding: "5px 10px" }}
                >
                  Mapa do Workspace
                </button>
              )}
              {onOpenGuides && (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    onClose();
                    onOpenGuides();
                  }}
                  style={{ fontSize: "11.5px", padding: "5px 10px" }}
                >
                  Guias de Ajuda
                </button>
              )}
              {isHoldingWorkspace(workspaceContext) && canSeeAdvancedDetails && onNavigateToSection && (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    onNavigateToSection("agentes");
                    onClose();
                  }}
                  style={{ fontSize: "11.5px", padding: "5px 10px" }}
                >
                  Configurar IAs / JEV
                </button>
              )}
            </div>
            <span style={{ fontSize: "12.5px", color: "var(--muted)" }}>
              {canSeeAdvancedDetails ? "Conectores preparados: Skill · JEV · LLM gratuito" : "Ajuda contextual do workspace"}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
