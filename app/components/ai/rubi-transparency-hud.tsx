"use client";

import { useEffect, useRef, useState } from "react";
import type { TransparencyLine } from "@/lib/rubi-transparency";
import type { GovernanceItem } from "@/lib/rubi-governance";

type Instances = { total: number; workspaces: string[]; scope: "central" | "workspace" };

const timeFmt = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "America/Bahia" });

/**
 * Terminal de transparência + mostrador de instâncias da Central.
 * Só registro real vindo da API; sem leitura, diz que não leu.
 * Pausa no hover, recolhível, reduced-motion sem rolagem automática.
 */
export function RubiTransparencyHud({ organizationId }: { organizationId: string }) {
  const [lines, setLines] = useState<TransparencyLine[] | null>(null);
  const [instances, setInstances] = useState<Instances | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(true);
  const [selected, setSelected] = useState<TransparencyLine | null>(null);
  const [governance, setGovernance] = useState<GovernanceItem[] | null>(null);
  const [govOpen, setGovOpen] = useState(false);
  const [govSelected, setGovSelected] = useState<GovernanceItem | null>(null);
  const [backstageAvailable, setBackstageAvailable] = useState(false);
  const [backstageOpen, setBackstageOpen] = useState(false);
  const [backstage, setBackstage] = useState<GovernanceItem[] | null>(null);
  const [backstageSelected, setBackstageSelected] = useState<GovernanceItem | null>(null);
  const pausedRef = useRef(false);

  useEffect(() => {
    try { setOpen(localStorage.getItem("rubi-transparency-open") !== "0"); } catch { /* mantém aberto */ }
  }, []);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (pausedRef.current || document.hidden) return;
      try {
        const res = await fetch(`/api/rubi/transparency?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const data = await res.json();
        if (!alive) return;
        setLines(Array.isArray(data.lines) ? data.lines : []);
        setInstances(data.instances ?? null);
        setGovernance(Array.isArray(data.governance) ? data.governance : null);
        if (data.backstageAvailable === true) setBackstageAvailable(true);
        setFailed(false);
      } catch {
        if (alive) setFailed(true);
      }
    };
    void load();
    const timer = setInterval(load, 15000);
    return () => { alive = false; clearInterval(timer); };
  }, [organizationId]);

  const toggleBackstage = async () => {
    const next = !backstageOpen;
    setBackstageOpen(next);
    if (!next || backstage !== null) return;
    try {
      const res = await fetch(`/api/rubi/transparency?organizationId=${encodeURIComponent(organizationId)}&backstage=1`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      setBackstage(Array.isArray(data.governance) ? data.governance : []);
    } catch { setBackstage([]); }
  };

  const toggle = () => {
    setOpen((value) => {
      try { localStorage.setItem("rubi-transparency-open", value ? "0" : "1"); } catch { /* sem persistir */ }
      return !value;
    });
  };

  return (
    <>
      <div className="rubi-hud-stack">
      <aside className="rubi-terminal" aria-label="Terminal de transparência da Rubi"
        onPointerEnter={() => { pausedRef.current = true; }}
        onPointerLeave={() => { pausedRef.current = false; }}>
        <button type="button" className="rubi-terminal-head" aria-expanded={open} onClick={toggle}>
          <span className="rubi-terminal-dot" aria-hidden="true" />
          Transparência · registros reais
          <span aria-hidden="true">{open ? "▾" : "▸"}</span>
        </button>
        {open && (
          <div className="rubi-terminal-body" role="log" aria-label="Registros recentes da Rubi">
            {failed && lines === null ? (
              <p className="rubi-terminal-empty">Sem leitura agora — nada inventado aqui.</p>
            ) : lines === null ? (
              <p className="rubi-terminal-empty">Lendo registros…</p>
            ) : lines.length === 0 ? (
              <p className="rubi-terminal-empty">Nenhum registro ainda neste workspace.</p>
            ) : (
              [...lines].reverse().map((line) => (
                <button key={line.id} type="button" className="rubi-terminal-line"
                  aria-label={`Abrir camada ${line.layer}: ${line.text}`}
                  onClick={() => setSelected(line)}>
                  <time dateTime={line.at}>{timeFmt.format(new Date(line.at))}</time>
                  <span>{line.text}</span>
                </button>
              ))
            )}
          </div>
        )}
        {open && selected && (
          <div className="rubi-terminal-detail" role="region" aria-label={`Camada ${selected.layer}`}>
            <div className="rubi-terminal-detail-head">
              <strong>{selected.layer}</strong>
              <button type="button" aria-label="Fechar camada" onClick={() => setSelected(null)}>×</button>
            </div>
            {selected.detail.map((item) => (
              <p key={item.label}><span>{item.label}</span>{item.value}</p>
            ))}
          </div>
        )}
      </aside>
      <aside className="rubi-terminal rubi-governance" aria-label="Governança da Rubi">
        <button type="button" className="rubi-terminal-head" aria-expanded={govOpen}
          onClick={() => setGovOpen((v) => !v)}>
          <span className="rubi-terminal-dot rubi-governance-dot" aria-hidden="true" />
          Governança · concessões e propostas
          <span aria-hidden="true">{govOpen ? "▾" : "▸"}</span>
        </button>
        {govOpen && (
          <div className="rubi-terminal-body rubi-governance-body">
            {governance === null ? (
              <p className="rubi-terminal-empty">{failed ? "Sem leitura agora — nada inventado aqui." : "Lendo registros…"}</p>
            ) : governance.map((item) => (
              <button key={item.key} type="button" className="rubi-terminal-line rubi-governance-line"
                aria-label={`Abrir camada ${item.layer}: ${item.label} ${item.value}`}
                onClick={() => setGovSelected(item)}>
                <span>{item.label}</span>
                <strong>{item.value}</strong>
              </button>
            ))}
          </div>
        )}
        {govOpen && govSelected && (
          <div className="rubi-terminal-detail" role="region" aria-label={`Camada ${govSelected.layer}`}>
            <div className="rubi-terminal-detail-head">
              <strong>{govSelected.layer}</strong>
              <button type="button" aria-label="Fechar camada" onClick={() => setGovSelected(null)}>×</button>
            </div>
            {govSelected.detail.map((item) => (
              <p key={item.label}><span>{item.label}</span>{item.value}</p>
            ))}
          </div>
        )}
      </aside>
      {backstageAvailable && (
        <aside className="rubi-terminal rubi-backstage" aria-label="Caixinha de bastidor RSBUILD">
          <button type="button" className="rubi-terminal-head" aria-expanded={backstageOpen} onClick={toggleBackstage}>
            <span className="rubi-terminal-dot rubi-backstage-dot" aria-hidden="true" />
            Caixinha · bastidor RSBUILD
            <span aria-hidden="true">{backstageOpen ? "▾" : "▸"}</span>
          </button>
          {backstageOpen && (
            <div className="rubi-terminal-body rubi-governance-body">
              {backstage === null ? (
                <p className="rubi-terminal-empty">Lendo bastidor… acesso registrado.</p>
              ) : backstage.length === 0 ? (
                <p className="rubi-terminal-empty">Sem leitura do bastidor agora.</p>
              ) : backstage.map((item) => (
                <button key={item.key} type="button" className="rubi-terminal-line rubi-governance-line"
                  aria-label={`Abrir camada ${item.layer}: ${item.label} ${item.value}`}
                  onClick={() => setBackstageSelected(item)}>
                  <span>{item.label}</span>
                  <strong>{item.value}</strong>
                </button>
              ))}
            </div>
          )}
          {backstageOpen && backstageSelected && (
            <div className="rubi-terminal-detail" role="region" aria-label={`Camada ${backstageSelected.layer}`}>
              <div className="rubi-terminal-detail-head">
                <strong>{backstageSelected.layer}</strong>
                <button type="button" aria-label="Fechar camada" onClick={() => setBackstageSelected(null)}>×</button>
              </div>
              {backstageSelected.detail.map((item) => (
                <p key={item.label}><span>{item.label}</span>{item.value}</p>
              ))}
            </div>
          )}
        </aside>
      )}
      </div>
      <aside className="rubi-instances" aria-label="Instâncias operacionais da Rubi">
        <span className="rubi-instances-label">
          {instances?.scope === "workspace" ? "Rubi neste workspace" : "Instâncias operacionais"}
        </span>
        <strong className="rubi-instances-total">
          {instances === null ? "—" : instances.scope === "workspace" ? (instances.total ? "Operacional" : "Em espera") : instances.total}
        </strong>
        {instances && instances.scope === "central" && instances.workspaces.length > 0 && (
          <span className="rubi-instances-list">{instances.workspaces.join(" · ")}</span>
        )}
      </aside>
    </>
  );
}
