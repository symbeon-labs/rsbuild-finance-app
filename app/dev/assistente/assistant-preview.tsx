"use client";

import { useState } from "react";
import { RubiFaceButton, RubiSprite } from "@/app/components/ai/pet-sprite";
import {
  ASSISTANT_STATES,
  ASSISTANT_STATE_LABELS,
  assistantAccessibleName,
  resolveAssistantState,
  type AssistantState
} from "@/lib/assistant-motion";

type Scenario = "idle" | "attention" | "arrive" | "menu" | "listen";

const SCENARIOS: { id: Scenario; label: string }[] = [
  { id: "idle", label: "Repouso" },
  { id: "attention", label: "Atenção" },
  { id: "arrive", label: "Primeira visita" },
  { id: "menu", label: "Menu aberto" },
  { id: "listen", label: "Ouvindo" }
];

export function AssistantPreview() {
  const [scenario, setScenario] = useState<Scenario>("idle");
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [note, setNote] = useState("Passe o mouse, use Tab ou clique. Nada aqui fala com um serviço externo.");

  const presence = {
    isFirstVisit: scenario === "arrive",
    isNotificationsOpen: scenario === "listen",
    isMenuOpen: scenario === "menu",
    hasAttention: scenario === "attention",
    isEngaged: hovered || focused
  };
  const state = resolveAssistantState(presence);
  const unread = scenario === "attention" ? 2 : 0;

  function onLaunch() {
    if (scenario === "attention") {
      setScenario("listen");
      setNote("Avisos fictícios. A Rubi passa a ouvir.");
      return;
    }
    if (scenario === "menu" || scenario === "listen") {
      setScenario("idle");
      setNote("Painel fechado. A Rubi volta ao repouso.");
      return;
    }
    setScenario("menu");
    setNote("Menu aberto. As ações abaixo são só demonstração.");
  }

  return (
    <main className={reduced ? "rs-rubi-preview rs-rubi-force-reduce" : "rs-rubi-preview"}>
      <h1>Rubi</h1>
      <p className="rs-rubi-preview-lead">
        A Rubi é a assistente contextual da RSBUILD. Prévia local com dados fictícios, para ver repouso, atenção, chegada, menu e escuta nos temas claro e escuro.
      </p>

      <div className="rs-rubi-controls">
        {SCENARIOS.map((item) => (
          <button key={item.id} type="button" aria-pressed={scenario === item.id} onClick={() => setScenario(item.id)}>
            {item.label}
          </button>
        ))}
        <button type="button" aria-pressed={reduced} onClick={() => setReduced((value) => !value)}>
          Movimento reduzido
        </button>
      </div>
      <p className="rs-rubi-preview-lead">{note}</p>

      <div className="rs-rubi-stage-grid">
        <Stage
          theme="light"
          title="Tema claro"
          state={state}
          label={assistantAccessibleName(unread)}
          unread={unread}
          interactive
          scenario={scenario}
          onLaunch={onLaunch}
          onHoverChange={setHovered}
          onFocusChange={setFocused}
          onDemo={(action) => setNote(`Demonstração: ${action}. Nenhum dado foi enviado.`)}
        />
        <Stage
          theme="dark"
          title="Tema escuro"
          state={state}
          label={assistantAccessibleName(unread)}
          unread={unread}
        />
      </div>

      <section className="rs-rubi-gallery" aria-label="Estados da Rubi">
        {ASSISTANT_STATES.map((item) => (
          <article key={item} className="rs-rubi-card">
            <RubiSprite state={item} />
            <strong>{ASSISTANT_STATE_LABELS[item]}</strong>
          </article>
        ))}
      </section>
    </main>
  );
}

function Stage({
  theme,
  title,
  state,
  label,
  unread,
  interactive = false,
  scenario,
  onLaunch,
  onHoverChange,
  onFocusChange,
  onDemo
}: {
  theme: "light" | "dark";
  title: string;
  state: AssistantState;
  label: string;
  unread: number;
  interactive?: boolean;
  scenario?: Scenario;
  onLaunch?: () => void;
  onHoverChange?: (hovered: boolean) => void;
  onFocusChange?: (focused: boolean) => void;
  onDemo?: (action: string) => void;
}) {
  const bubble = !interactive
    ? null
    : scenario === "arrive"
      ? "Oi, eu sou a Rubi"
      : scenario === "attention"
        ? "2 avisos novos"
        : state === "confident"
          ? "Rubi, assistente contextual"
          : null;

  return (
    <section className={theme === "dark" ? "rs-rubi-theme-dark" : "rs-rubi-theme-light"} aria-hidden={interactive ? undefined : true}>
      <div className="rs-rubi-stage-label">{title}</div>
      <div className="rs-rubi-stage-anchor">
        {bubble && (
          <div className="rs-rubi-bubble" aria-hidden="true">
            {bubble}
            <span className="rs-rubi-bubble-tail" />
          </div>
        )}
        {interactive ? (
          <RubiFaceButton
            state={state}
            attention={state === "attention"}
            arriving={scenario === "arrive"}
            label={label}
            expanded={scenario === "menu" || scenario === "listen"}
            badgeCount={unread}
            onClick={onLaunch}
            onHoverChange={onHoverChange}
            onFocusChange={onFocusChange}
          />
        ) : (
          <div className={state === "attention" ? "rs-rubi-button is-attention" : "rs-rubi-button"}>
            <span className="rs-rubi-ring" />
            <RubiSprite state={state} />
            {unread > 0 && <span className="rs-rubi-badge">{unread}</span>}
          </div>
        )}
        {interactive && scenario === "menu" && (
          <div className="rs-rubi-menu" role="group" aria-label="Ações da Rubi">
            <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--line)", fontWeight: 700 }}>
              <div>Rubi</div>
              <div style={{ fontSize: 12, fontWeight: 500, color: "var(--muted)", marginTop: 2 }}>assistente contextual</div>
            </div>
            {["Guias de Ajuda", "Guia Ciclo 01", "Feedback e Sugestões"].map((action) => (
              <button key={action} type="button" onClick={() => onDemo?.(action)} style={{ width: "100%", textAlign: "left", padding: "12px 16px", background: "transparent", border: 0, color: "inherit" }}>
                {action}
              </button>
            ))}
          </div>
        )}
        {interactive && scenario === "listen" && (
          <div className="rs-rubi-notices" role="group" aria-label="Avisos da Rubi">
            <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--line)", fontWeight: 700 }}>Avisos da Rubi</div>
            <div style={{ padding: 16, fontSize: 13 }}>
              <strong>Exemplo fictício</strong>
              <p style={{ margin: "6px 0 0", color: "var(--muted)" }}>Um aviso de demonstração, sem vínculo com uma organização.</p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
