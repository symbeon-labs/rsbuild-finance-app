"use client";

import { useEffect, useMemo, useState } from "react";
import type { NavSection } from "@/app/types/workspace";
import { RubiPresence, type RubiPresenceState } from "@/app/components/ai/rubi-presence";
import { RsbuildIcon, type RsbuildIconName } from "@/app/components/rsbuild-icons";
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
  const [intelligenceStatus, setIntelligenceStatus] = useState<{
    checked: boolean;
    connected: boolean;
    executionEnabled: boolean;
    executionReason: string | null;
  }>({ checked: false, connected: false, executionEnabled: false, executionReason: null });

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
        setIntelligenceStatus({
          checked: true,
          connected: Boolean(data.intelligenceConnected),
          executionEnabled: Boolean(data.executionEnabled),
          executionReason: data.executionReason ?? null
        });
      })
      .catch(() => {
        if (active) setIntelligenceStatus({ checked: true, connected: false, executionEnabled: false, executionReason: "ia_nao_configurada" });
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
        text: workspaceContext?.selectedReconciliation
          ? "Tenho o movimento selecionado. Posso explicar os dados e as evidências; a confirmação continua sendo sua."
          : "Estou nesta tela com você. Pergunte ou toque numa capacidade."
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
          mode: "conversation" | "local_context" | "tools";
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
              : data.mode === "conversation"
                ? "Rubi · Conversa"
                : data.aiConfigured === false
                  ? "Contexto local"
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

  // Estado honesto por função, dito uma vez: sem inteligência ligada neste
  // workspace ela responde com o contexto local; o próximo passo é ligar
  // a Decisão/Conversa do filho (governança RSBUILD), sem fingir conversa.
  const functionLine = !intelligenceStatus.checked
    ? "Lendo o estado deste workspace…"
    : !intelligenceStatus.connected
      ? "Contexto local ativo · Decisão e Conversa ainda não ligadas neste workspace"
      : intelligenceStatus.executionEnabled
        ? "Conversa ligada · execução governada, proposta antes de agir"
        : "Conversa ligada · execução desligada, nada age sozinho";
  const hasPendingProposal = messages.some((msg) => msg.proposals?.some((item) => item.status === "pending"));
  const expression: RubiPresenceState = busy ? "pensando" : hasPendingProposal ? "aguardando" : "observando";
  const skillIcon = (skill: RubiSkill): RsbuildIconName =>
    skill.statusLabel.includes("Conciliação") ? "reconciliation"
      : skill.statusLabel.includes("Finanças") ? "finance"
        : skill.statusLabel.includes("Logística") ? "logistics"
          : skill.statusLabel.includes("Segurança") ? "guardian"
            : skill.statusLabel.includes("Decisão") ? "approval"
              : "matching";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="rubi-channel-title"
      className="rubi-channel-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div id="rubi-channel-dialog" className="rubi-channel">
        <header className="rubi-channel-head">
          <RubiPresence state={expression} size={92} />
          <div className="rubi-channel-head-copy">
            <span className="rubi-channel-eyebrow">{companyLabel} · {sectionMeta.title}</span>
            <h2 id="rubi-channel-title">Falar com a Rubi</h2>
            <p role="status">{functionLine}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar canal da Rubi" className="rubi-channel-close">
            ✕
          </button>
        </header>

        <div className="rubi-channel-body">
          <div className="rubi-channel-thread" aria-live="polite">
            {messages.map((msg) => (
              <div key={msg.id} className={`rubi-channel-msg is-${msg.role}`}>
                {msg.badge && <span className="rubi-channel-badge">{msg.badge}</span>}
                <div className="rubi-channel-text">{stripRubiMarkdown(msg.text)}</div>
                {msg.toolTrace && msg.toolTrace.length > 0 && (
                  <div className="rubi-channel-trace">
                    {msg.toolTrace.map((trace, index) => (
                      <div key={`${msg.id}-tool-${index}`}>{trace.name} · {trace.status}: {trace.summary}</div>
                    ))}
                  </div>
                )}
                {msg.proposals?.map((proposal) => (
                  <div key={proposal.id} className="rubi-channel-proposal">
                    <strong>{proposal.title}</strong>
                    <span>{proposal.summary}</span>
                    {proposal.previewLines.map((line) => (
                      <span key={line} className="rubi-channel-proposal-line">{line}</span>
                    ))}
                    {proposal.status === "pending" ? (
                      <div className="rubi-channel-actions">
                        <button type="button" className="primary-button" disabled={busy} onClick={() => void decideProposal(msg.id, proposal, "confirm")}>
                          Confirmar
                        </button>
                        <button type="button" className="secondary-button" disabled={busy} onClick={() => void decideProposal(msg.id, proposal, "decline")}>
                          Recusar
                        </button>
                      </div>
                    ) : (
                      <span className="rubi-channel-proposal-state">
                        {proposal.status === "approved" ? "Aprovada · sem execução" : proposal.status === "executed" ? "Executada" : "Recusada"}
                      </span>
                    )}
                  </div>
                ))}
                {msg.suggestedSection && onNavigateToSection && (
                  <div>
                    <button
                      type="button"
                      className="secondary-button rubi-channel-open"
                      onClick={() => {
                        onNavigateToSection(msg.suggestedSection!);
                        onClose();
                      }}
                    >
                      Abrir {getRubiSectionMeta(msg.suggestedSection).title}
                    </button>
                  </div>
                )}
              </div>
            ))}
            {busy && <div className="rubi-channel-msg is-rubi is-thinking" role="status">Pensando…</div>}
          </div>

          {skills.length > 0 && (
            <div className="rubi-channel-skills" aria-label="Capacidades neste contexto">
              {skills.slice(0, 4).map((skill) => (
                <button
                  key={skill.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void submitPrompt(skill.promptTemplate, skill)}
                  className="rubi-channel-chip"
                  title={skill.subtitle}
                >
                  <span className="rubi-channel-chip-core" aria-hidden="true">
                    <RsbuildIcon name={skillIcon(skill)} size={20} />
                  </span>
                  <span className="rubi-channel-chip-label">{skill.title}</span>
                  <span className="rubi-channel-chip-status">{skill.statusLabel}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <footer className="rubi-channel-foot">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitPrompt(prompt);
            }}
            className="rubi-channel-form"
          >
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              maxLength={1200}
              placeholder={`Pergunte sobre ${sectionMeta.title}…`}
              aria-label="Pergunta para a Rubi"
            />
            <button type="submit" className="primary-button" disabled={busy || !prompt.trim()}>
              {busy ? "…" : "Enviar"}
            </button>
          </form>
          {(onOpenWorkspaceMap || onOpenGuides || (isHoldingWorkspace(workspaceContext) && canSeeAdvancedDetails && onNavigateToSection)) && (
            <div className="rubi-channel-links">
              {onOpenWorkspaceMap && (
                <button type="button" onClick={() => { onClose(); onOpenWorkspaceMap(); }}>Mapa do Workspace</button>
              )}
              {onOpenGuides && (
                <button type="button" onClick={() => { onClose(); onOpenGuides(); }}>Guias de Ajuda</button>
              )}
              {isHoldingWorkspace(workspaceContext) && canSeeAdvancedDetails && onNavigateToSection && (
                <button type="button" onClick={() => { onNavigateToSection("agentes"); onClose(); }}>Central de Neurônios</button>
              )}
            </div>
          )}
        </footer>
      </div>
    </div>
  );
}
