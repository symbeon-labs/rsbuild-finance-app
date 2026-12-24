"use client";

import { useEffect, useState } from "react";
import { RubiCommandCenter, type RubiOrbitModule } from "@/app/components/ai/rubi-command-center";
import { RubiChannelDrawer } from "@/app/components/ai/rubi-channel-drawer";
import { RsbuildIcon } from "@/app/components/rsbuild-icons";
import type { TransparencyLine } from "@/lib/rubi-transparency";
import {
  safeTorreNumber,
  summarizeTorreTransparency,
  torreGauges,
  torreRubiLine,
  torreRubiState,
  type TorreTransparencySummary
} from "@/lib/torre-rubi";
import type { TorreContext } from "./use-torre-controle";
import { RUBI_CONVERSATION_LABEL, resolveRubiContextualAction } from "@/lib/rubi-contextual-action";

/**
 * Rubi na Torre de Controle: mesma identidade da Central, presença
 * própria de observação (órbita lenta contrária, varredura, áreas
 * reportando), orbitando as áreas
 * da Torre com badge de estado real. Mostradores abaixo leem a mesma
 * fonte única da Central — nenhum contador recalculado aqui.
 */
export function TorreRubi({ ctx }: { ctx: TorreContext }) {
  const [rubiOpen, setRubiOpen] = useState(false);
  const [summary, setSummary] = useState<TorreTransparencySummary | null>(null);
  const [lines, setLines] = useState<TransparencyLine[]>([]);
  const [instances, setInstances] = useState<{ total: number; scope: string } | null>(null);
  const { organizationId, organizationSlug, companyName, opsStats, opsStatsLoading, onNavigateToTab, setActiveSubTab, controllershipSummary, documentaryReviewCount } = ctx;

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

  const modules: RubiOrbitModule[] = [
    { label: "Operação", color: "#c98a5a", icon: "control-tower", hint: "Indicadores e ação imediata", badge: safeTorreNumber(opsStats?.attentionCount) || undefined, status: opsStats ? `${safeTorreNumber(opsStats.pendingReviewCount)} pendentes` : undefined, onClick: () => setActiveSubTab("estrategia") },
    { label: "Caixa 7–60d", color: "#7fa3c0", icon: "analytics", hint: "Projeção de caixa", status: opsStats ? `${safeTorreNumber(opsStats.titlesOpenCount)} títulos abertos` : undefined, onClick: () => setActiveSubTab("fluxo") },
    { label: "Alertas e trilha", color: "#6fb3a6", icon: "guardian", hint: "Alertas e trilha", badge: controllershipSummary.totalAlerts || undefined, onClick: () => setActiveSubTab("controladoria") },
    { label: "Documentos e Omie", color: "#a58ac2", icon: "matching", hint: "Documentos e integração", badge: documentaryReviewCount || undefined, onClick: () => setActiveSubTab("sincronizacao") },
    { label: "Resultado", color: "#d9a441", icon: "finance", hint: "Resultado de caixa", onClick: () => setActiveSubTab("dre") },
    { label: "Conciliar", color: "#d98a68", icon: "reconciliation", hint: "Mesa de conciliação", badge: safeTorreNumber(opsStats?.readyToSettleCount) || undefined, status: opsStats ? `${safeTorreNumber(opsStats.readyToSettleCount)} prontos p/ baixa` : undefined, onClick: () => onNavigateToTab("conciliacao") }
  ];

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
    <section aria-label="Torre de Controle, cérebro da operação" style={{ display: "grid", gap: 14 }}>
      <RubiCommandCenter
        variant="torre"
        workspaceKey={organizationSlug || "torre"}
        organizationId={organizationId || undefined}
        eyebrow="TORRE DE CONTROLE · CÉREBRO DA OPERAÇÃO"
        line={torreRubiLine(opsStats, Boolean(opsStatsLoading))}
        state={torreRubiState(opsStats)}
        primaryLabel={rubiAction.label}
        primaryDisabled={rubiAction.disabled}
        onPrimary={runRubiAction}
        secondaryLabel={RUBI_CONVERSATION_LABEL}
        onSecondary={() => setRubiOpen(true)}
        ariaLabel="Torre de Controle escaneando as áreas"
        modules={modules}
      />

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
        <div aria-label="Registros se organizando" className="torre-records">
          <div className="eyebrow">REGISTROS SE ORGANIZANDO · ÚLTIMOS EVENTOS REAIS</div>
          <ol style={{ listStyle: "none", margin: "10px 0 0", padding: 0, display: "grid", gap: 6 }}>
            {lines.map((line, i) => (
              <li key={line.id} className="torre-record" style={{ animationDelay: `${(i * 0.12).toFixed(2)}s` }}>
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

      {opsStatsLoading && !opsStats ? (
        <p role="status" style={{ color: "var(--muted)", margin: 0, fontSize: 13 }}>Lendo movimentos e títulos do registro…</p>
      ) : opsStats ? (
        <div>
          <div className="eyebrow">VISÃO DA DIRETORIA · O QUE O INSTRUMENTO ESTÁ VENDO AGORA</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))", gap: 12, marginTop: 10 }}>
            {torreGauges(opsStats).map((gauge) => (
              <button
                key={gauge.id}
                type="button"
                onClick={() => onNavigateToTab(gauge.target)}
                className="card cockpit-card"
                aria-label={`${gauge.label}: ${gauge.value}. Fonte: ${gauge.source}. Abrir camada.`}
                style={{ display: "grid", gap: 6, padding: 16, borderRadius: 14, textAlign: "left", color: "var(--ink)", cursor: "pointer", minHeight: 44, borderTop: `3px solid ${GAUGE_COLORS[gauge.id] ?? "#d98a68"}` }}
              >
                <span style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                  <strong style={{ fontSize: 26, lineHeight: 1 }}>{gauge.value}</strong>
                  {gauge.alert && <span style={{ color: "var(--rsbuild-terracotta)", fontSize: 11, fontWeight: 800, letterSpacing: ".6px" }}>ATENÇÃO</span>}
                </span>
                <span style={{ fontSize: 13.5, fontWeight: 650 }}>{gauge.label}</span>
                <span style={{ fontSize: 12.5, color: "var(--muted)", lineHeight: 1.45 }}>{gauge.hint}</span>
                {typeof gauge.proportion === "number" && (
                  <span aria-hidden="true" style={{ height: 6, borderRadius: 999, background: "var(--line)", overflow: "hidden" }}>
                    <span style={{ display: "block", height: "100%", width: `${Math.min(100, Math.max(0, gauge.proportion * 100))}%`, background: "var(--rsbuild-terracotta)" }} />
                  </span>
                )}
                <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
                  Fonte: {gauge.source}{observedLabel ? ` · leitura ${observedLabel}` : ""}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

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

const GAUGE_COLORS: Record<string, string> = {
  prontos: "#8ab08a",
  atencao: "#d97a7a",
  movimentos: "#7fa3c0",
  titulos: "#d9a441"
};
