"use client";

import { RubiPresence, type RubiPresenceState } from "@/app/components/ai/rubi-presence";

export type RubiOrbitModule = {
  label: string;
  hint?: string;
  onClick: () => void;
};

type Props = {
  eyebrow: string;
  line: string;
  state?: RubiPresenceState;
  primaryLabel: string;
  onPrimary: () => void;
  modules: RubiOrbitModule[];
};

/**
 * Central de comandos: Rubi no centro, módulos ao redor em órbita leve
 * ligados por conexões sutis. Sem 3D pesado; no celular a Rubi fica no
 * topo e os módulos viram grade organizada abaixo.
 */
export function RubiCommandCenter({ eyebrow, line, state = "observando", primaryLabel, onPrimary, modules }: Props) {
  const half = Math.ceil(modules.length / 2);
  const left = modules.slice(0, half);
  const right = modules.slice(half);

  const renderModule = (mod: RubiOrbitModule) => (
    <button key={mod.label} type="button" className="rubi-orbit-module" onClick={mod.onClick}>
      <span className="rubi-orbit-dot" aria-hidden="true" />
      <span style={{ display: "grid", gap: 2, minWidth: 0 }}>
        <strong style={{ fontSize: 14, lineHeight: 1.3 }}>{mod.label}</strong>
        {mod.hint && <span style={{ color: "var(--muted)", fontSize: 12.5, lineHeight: 1.45 }}>{mod.hint}</span>}
      </span>
    </button>
  );

  return (
    <section aria-label="Central de comandos da Rubi" className="card rubi-command-center">
      <style>{`
        .rubi-command-center{position:relative;padding:26px 22px;overflow:hidden}
        .rubi-orbit{display:grid;grid-template-columns:1fr auto 1fr;gap:18px;align-items:center;position:relative}
        .rubi-orbit-ring{position:absolute;inset:50% auto auto 50%;width:340px;height:340px;transform:translate(-50%,-50%);border:1px dashed rgba(181,88,60,.35);border-radius:50%;pointer-events:none}
        .rubi-orbit-col{display:grid;gap:12px;position:relative}
        .rubi-orbit-col.left{justify-items:end}
        .rubi-orbit-col.right{justify-items:start}
        .rubi-orbit-module{position:relative;display:flex;align-items:center;gap:10px;min-height:52px;padding:10px 14px;border-radius:14px;border:1px solid var(--line);background:var(--surface);color:var(--ink);text-align:left;cursor:pointer;max-width:230px;width:100%}
        .rubi-orbit-module:hover{border-color:rgba(181,88,60,.55)}
        .rubi-orbit-module:focus-visible{outline:2px solid var(--rsbuild-terracotta,#B5583C);outline-offset:2px}
        .rubi-orbit-dot{flex:none;width:9px;height:9px;border-radius:50%;background:#b02a3c;box-shadow:0 0 0 4px rgba(176,42,60,.15)}
        .rubi-orbit-col.left .rubi-orbit-module::after,.rubi-orbit-col.right .rubi-orbit-module::before{content:"";position:absolute;top:50%;width:26px;border-top:1px dashed rgba(181,88,60,.45)}
        .rubi-orbit-col.left .rubi-orbit-module::after{left:100%}
        .rubi-orbit-col.right .rubi-orbit-module::before{right:100%}
        .rubi-center{display:grid;justify-items:center;gap:10px;text-align:center;max-width:340px;position:relative}
        @media (max-width:760px){
          .rubi-orbit{grid-template-columns:1fr}
          .rubi-orbit-ring{display:none}
          .rubi-orbit-col{grid-template-columns:1fr 1fr}
          .rubi-orbit-col.left,.rubi-orbit-col.right{justify-items:stretch}
          .rubi-orbit-module{max-width:none;min-height:56px}
          .rubi-orbit-col.left .rubi-orbit-module::after,.rubi-orbit-col.right .rubi-orbit-module::before{display:none}
          .rubi-center{order:-1;margin:0 auto}
        }
        @media (prefers-reduced-motion: reduce){.rubi-orbit-ring{border-style:solid}}
      `}</style>
      <div className="rubi-orbit">
        <div className="rubi-orbit-ring" aria-hidden="true" />
        <div className="rubi-orbit-col left">{left.map(renderModule)}</div>
        <div className="rubi-center">
          <RubiPresence state={state} size={128} />
          <div className="eyebrow">{eyebrow}</div>
          <p style={{ margin: 0, color: "var(--ink)", fontSize: 15, lineHeight: 1.55 }}>{line}</p>
          <button type="button" className="primary-button" onClick={onPrimary} style={{ minHeight: 44 }}>
            {primaryLabel}
          </button>
        </div>
        <div className="rubi-orbit-col right">{right.map(renderModule)}</div>
      </div>
    </section>
  );
}
