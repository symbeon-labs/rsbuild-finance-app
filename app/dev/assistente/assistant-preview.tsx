"use client";

import { useState } from "react";
import { RubiFaceButton, RubiSprite } from "@/app/components/ai/pet-sprite";
import {
  ASSISTANT_STATES,
  ASSISTANT_STATE_LABELS,
  assistantAccessibleName,
  resolveAssistantState,
  resolveRubiExpression,
  RUBI_EXPRESSIONS,
  RUBI_EXPRESSION_LABELS,
  RUBI_EXPRESSION_SPRITE_STATE,
  type AssistantState
} from "@/lib/assistant-motion";

type Scenario = "idle" | "attention" | "arrive" | "menu" | "listen";
type Mark = "ok" | "bad";

const INTERACTIONS: {
  id: string;
  label: string;
  hint: string;
  state: AssistantState;
  className?: string;
  badge?: number;
  mark?: Mark;
}[] = [
  { id: "normal", label: "Repouso", hint: "Estado base", state: "idle" },
  { id: "hover", label: "Hover", hint: "Brilho mais forte", state: "confident", className: "is-hover" },
  { id: "press", label: "Pressão", hint: "Toque", state: "confident", className: "is-pressed" },
  { id: "blink", label: "Piscar", hint: "Quadro do piscar", state: "idle", className: "rs-rubi-force-blink" },
  { id: "loading", label: "Carregando", hint: "Pontos em giro", state: "analyzing" },
  { id: "success", label: "Sucesso", hint: "Selo verde", state: "happy", mark: "ok" },
  { id: "error", label: "Erro", hint: "Selo vermelho", state: "error", mark: "bad" },
  { id: "notice", label: "Notificação", hint: "Selo e anel suave", state: "idle", className: "has-unread", badge: 1 },
  { id: "pulse", label: "Pulso", hint: "Chamada de atenção", state: "attention", className: "is-attention" },
  { id: "unread", label: "Não lidos", hint: "Como no produto", state: "attention", className: "has-unread is-attention", badge: 2 },
  { id: "urgent", label: "Urgente", hint: "Alerta prioritário", state: "attention", className: "has-unread is-attention is-urgent", badge: 3 },
  { id: "exit", label: "Saída", hint: "Encerramento", state: "happy", className: "is-exit" }
];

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
  const expression = resolveRubiExpression(presence);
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
        A Rubi é a assistente contextual da RSBUILD. Prévia local com dados fictícios, para ver repouso, atenção, chegada, menu e escuta nos temas claro e escuro. A folha abaixo isola cada expressão.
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
          expression={expression}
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
          expression={expression}
          label={assistantAccessibleName(unread)}
          unread={unread}
        />
      </div>

      <div className="rs-rubi-sheet">
        <h2>Expressões</h2>
        <p className="rs-rubi-preview-lead">
          Rosto focado em olhos expressivos e luminosos estilo display digital, sem sobrancelhas nem boca. No repouso os olhos são arcos quentes que piscam suavemente a cada 3 s. Nos outros estados a expressão vem do formato dos olhos (arcos, cápsulas, círculos, cruzes) e de glifos sutis. A cada 6 s a Rubi olha para os lados ou faz um giro suave no ar. Com movimento reduzido, o rosto permanece sereno e estático.
        </p>
        <section className="rs-rubi-gallery" aria-label="Expressões canônicas da Rubi">
          {RUBI_EXPRESSIONS.map((item) => (
            <article key={item} className="rs-rubi-card" data-rubi-expression={item}>
              <RubiSprite state={RUBI_EXPRESSION_SPRITE_STATE[item]} expression={item} />
              <strong>{RUBI_EXPRESSION_LABELS[item]}</strong>
            </article>
          ))}
        </section>
        <section className="rs-rubi-gallery" aria-label="Estados legados da Rubi">
          {ASSISTANT_STATES.map((item) => (
            <article key={item} className="rs-rubi-card" data-rubi-state={item}>
              <RubiSprite state={item} />
              <strong>{ASSISTANT_STATE_LABELS[item]}</strong>
            </article>
          ))}
        </section>

        <h2>Interações</h2>
        <p className="rs-rubi-preview-lead">
          O botão no produto combina repouso, surpresa na primeira visita, alegre com o menu, atenção com avisos não lidos, confiante no hover e ouvindo com o painel aberto. Sucesso, erro e carregando aparecem aqui como linguagem visual, sem fluxo novo.
        </p>
        <section className="rs-rubi-gallery" aria-label="Interações da Rubi">
          {INTERACTIONS.map((item) => (
            <article key={item.id} className="rs-rubi-card rs-rubi-card-pose" data-rubi-pose={item.id}>
              <div className={["rs-rubi-button", item.className].filter(Boolean).join(" ")} aria-hidden="true">
                <span className="rs-rubi-ring" />
                <span className="rs-rubi-ring rs-rubi-ring-outer" />
                <RubiSprite state={item.state} />
                {item.badge ? <span className="rs-rubi-badge">{item.badge}</span> : null}
                {item.mark ? <PoseMark tone={item.mark} /> : null}
              </div>
              <strong>{item.label}</strong>
              <em>{item.hint}</em>
            </article>
          ))}
        </section>
      </div>
    </main>
  );
}

function PoseMark({ tone }: { tone: Mark }) {
  const isOk = tone === "ok";
  return (
    <span className={isOk ? "rs-rubi-mark rs-rubi-mark-ok" : "rs-rubi-mark rs-rubi-mark-bad"}>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        {isOk ? (
          <path d="M2.2 6.2 4.7 8.7 9.8 3.4" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        ) : (
          <path d="M3 3 9 9M9 3 3 9" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
        )}
      </svg>
    </span>
  );
}

function Stage({
  theme,
  title,
  state,
  expression,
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
  expression: import("@/lib/assistant-motion").RubiExpression;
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
            expression={expression}
            attention={expression === "alerta" || expression === "aguardando"}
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
            <RubiSprite state={state} expression={expression} />
            {unread > 0 && <span className="rs-rubi-badge">{unread}</span>}
          </div>
        )}
        {interactive && scenario === "menu" && (
          <div className="rs-rubi-menu" role="group" aria-label="Ações da Rubi">
            <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--line)", fontWeight: 700 }}>
              <div>Rubi</div>
              <div style={{ fontSize: 12, fontWeight: 500, color: "var(--muted)", marginTop: 2 }}>assistente contextual</div>
            </div>
            {["Guias de Ajuda", "Mapa do Workspace", "Feedback e Sugestões"].map((action) => (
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
