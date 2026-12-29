"use client";

import { useEffect, useState } from "react";
import { RubiChannelDrawer } from "@/app/components/ai/rubi-channel-drawer";
import { RsbuildIcon } from "@/app/components/rsbuild-icons";
import type { TransparencyLine } from "@/lib/rubi-transparency";
import {
  safeTorreNumber,
  summarizeTorreTransparency,
  torreGauges,
  torreRubiLine,
  type TorreTransparencySummary
} from "@/lib/torre-rubi";
import type { TorreContext } from "./use-torre-controle";
import { RUBI_CONVERSATION_LABEL, resolveRubiContextualAction } from "@/lib/rubi-contextual-action";

/**
 * Torre de Controle sóbria (correção de escopo de JX, 29/12/2026): a Torre
 * continua no operacional e no QA, só sem animação — nada de orbital,
 * partículas ou medidores decorativos. Leitura
 * executiva em KPIs primeiro e registros reais; Rubi discreta abaixo dos
 * KPIs, estado só de evento
 * real, presença no botão do canto.
 */
export function TorreRubi({ ctx }: { ctx: TorreContext }) {
  const [rubiOpen, setRubiOpen] = useState(false);
  const [summary, setSummary] = useState<TorreTransparencySummary | null>(null);
  const [lines, setLines] = useState<TransparencyLine[]>([]);
  const [instances, setInstances] = useState<{ total: number; scope: string } | null>(null);
  const { organizationId, organizationSlug, companyName, opsStats, opsStatsLoading, onNavigateToTab } = ctx;

  useEffect(() => {
    if (!organizationId) return;
    let alive = true;
    const load = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch(`/api/rubi/transparency?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (!alive) return;
        const lines: TransparencyLine[] = Array.isArray(data.lines) ? data.lines : [];
        setSummary(summarizeTorreTransparency(lines));
        setLines(lines.slice(0, 6));
        setInstances(data.instances ?? null);
      } catch { /* sem registro inventado: resumo simplesmente não aparece */ }
    };
    void load();
    const timer = setInterval(load, 30000);
    return () => { alive = false; clearInterval(timer); };
  }, [organizationId]);


  const wakeLabel = summary?.lastWakeAt
    ? new Date(summary.lastWakeAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Bahia" })
    : null;
  const rubiAction = resolveRubiContextualAction({
    loading: Boolean(opsStatsLoading && !opsStats),
    readyToSettleCount: opsStats?.readyToSettleCount,
    readyToConferenceCount: opsStats?.readyToConferenceCount,
    attentionCount: opsStats?.attentionCount,
    suggestedCount: opsStats?.suggestedCount,
    pendingReviewCount: opsStats?.pendingReviewCount,
    proofsPendingCount: opsStats?.proofsPendingCount,
    pendingProposals: summary?.pendingProposals
  });
  const runRubiAction = () => {
    if (rubiAction.target === "conciliacao") onNavigateToTab("conciliacao");
    else if (rubiAction.target === "canhotos") onNavigateToTab("canhotos");
    else if (rubiAction.target === "propostas" || rubiAction.target === "memoria") onNavigateToTab("auditoria");
    else if (rubiAction.target === "conversa") setRubiOpen(true);
  };
  const observedLabel = opsStats?.observedAt
    ? new Date(opsStats.observedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Bahia" })
    : null;

  return (
    <section aria-label="Torre de Controle, visão da diretoria" style={{ display: "grid", gap: 14 }}>
      {opsStatsLoading && !opsStats ? (
        <p role="status" style={{ color: "var(--muted)", margin: 0, fontSize: 13 }}>Lendo movimentos e títulos do registro…</p>
      ) : opsStats ? (
        <div>
          <div className="eyebrow">VISÃO DA DIRETORIA · ESTADO AGORA</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))", gap: 12, marginTop: 10 }}>
            {torreGauges(opsStats).map((gauge) => (
              <button
                key={gauge.id}
                type="button"
                onClick={() => onNavigateToTab(gauge.target)}
                className="card cockpit-card"
                aria-label={`${gauge.label}: ${gauge.value}. Fonte: ${gauge.source}. Abrir camada.`}
                style={{ display: "grid", gap: 6, padding: 16, borderRadius: 14, textAlign: "left", color: "var(--ink)", cursor: "pointer", minHeight: 44 }}
              >
                <span style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                  <strong style={{ fontSize: 26, lineHeight: 1 }}>{gauge.value}</strong>
                  {gauge.alert && <span style={{ color: "var(--rsbuild-terracotta)", fontSize: 11, fontWeight: 800, letterSpacing: ".6px" }}>ATENÇÃO</span>}
                </span>
                <span style={{ fontSize: 13.5, fontWeight: 650 }}>{gauge.label}</span>
                <span style={{ fontSize: 12.5, color: "var(--muted)", lineHeight: 1.45 }}>{gauge.hint}</span>
                <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
                  Fonte: {gauge.source}{observedLabel ? ` · leitura ${observedLabel}` : ""}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="panel" style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", padding: "12px 16px" }}>
        <strong style={{ fontSize: 13.5 }}>Rubi</strong>
        <span style={{ fontSize: 13.5, color: "var(--muted)", flex: "1 1 280px" }}>
          {torreRubiLine(opsStats, Boolean(opsStatsLoading))}
        </span>
        <button type="button" className="secondary-button" disabled={rubiAction.disabled} onClick={runRubiAction} style={{ minHeight: 44 }}>
          {rubiAction.label}
        </button>
        <button type="button" className="secondary-button" onClick={() => setRubiOpen(true)} style={{ minHeight: 44 }}>
          {RUBI_CONVERSATION_LABEL}
        </button>
      </div>

      {summary && (
        <div aria-label="Propostas, Despertar e escalações registrados" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <SummaryChip icon="approval" label={`${summary.pendingProposals} proposta(s) aguardando humano`} onClick={() => onNavigateToTab("auditoria")} />
          <SummaryChip icon="guardian" label={wakeLabel ? `Último Despertar · ${wakeLabel}` : "Sem Despertar registrado ainda"} onClick={() => onNavigateToTab("auditoria")} />
          <SummaryChip icon="matching" label={`${summary.escalations} escalação(ões) registradas`} onClick={() => onNavigateToTab("auditoria")} />
          <SummaryChip icon="analytics" label={`${summary.routines} rotina(s) de verificação registradas`} onClick={() => onNavigateToTab("auditoria")} />
          {instances && (
            <SummaryChip icon="control-tower" label={instances.scope === "central" ? `${instances.total} instância(s) operacionais` : instances.total > 0 ? "Rubi operacional neste workspace" : "Rubi em espera neste workspace"} onClick={() => onNavigateToTab("auditoria")} />
          )}
        </div>
      )}

      {lines.length > 0 && (
        <div aria-label="Últimos registros reais" className="torre-records">
          <div className="eyebrow">ÚLTIMOS REGISTROS REAIS</div>
          <ol style={{ listStyle: "none", margin: "10px 0 0", padding: 0, display: "grid", gap: 6 }}>
            {lines.map((line) => (
              <li key={line.id} className="torre-record">
                <button
                  type="button"
                  onClick={() => onNavigateToTab("auditoria")}
                  style={{ display: "flex", gap: 10, alignItems: "baseline", width: "100%", textAlign: "left", background: "none", border: 0, padding: "6px 2px", cursor: "pointer", color: "inherit", minHeight: 44 }}
                  aria-label={`${line.text}. Abrir auditoria.`}
                >
                  <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, flexShrink: 0, background: RECORD_COLORS[line.kind] ?? "#d98a68" }} />
                  <span style={{ fontSize: 13.5 }}>{line.text}</span>
                  <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--muted)", whiteSpace: "nowrap" }}>
                    {new Date(line.at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Bahia" })}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}

      <RubiChannelDrawer
        isOpen={rubiOpen}
        onClose={() => setRubiOpen(false)}
        workspaceContext={{ organizationId, organizationSlug, companyName, currentSection: "torre-controle" }}
        onNavigateToSection={onNavigateToTab}
      />
    </section>
  );
}

function SummaryChip({ icon, label, onClick }: { icon: "approval" | "guardian" | "matching" | "analytics" | "control-tower"; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="secondary-button"
      style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 44 }}
    >
      <RsbuildIcon name={icon} size={16} tone="primary" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

const RECORD_COLORS: Record<string, string> = {
  despertar: "#6fb3a6",
  proposta: "#d9a441",
  decisao: "#d98a68",
  escalacao: "#d97a7a",
  auditoria: "#8f9bb3",
  rotina: "#7fa3c0",
  registro: "#a58ac2"
};

