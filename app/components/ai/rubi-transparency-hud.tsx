"use client";

import { useEffect, useRef, useState } from "react";
import type { TransparencyLine } from "@/lib/rubi-transparency";

type Instances = { total: number; workspaces: string[]; scope: "central" | "workspace" };

const timeFmt = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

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
        setFailed(false);
      } catch {
        if (alive) setFailed(true);
      }
    };
    void load();
    const timer = setInterval(load, 15000);
    return () => { alive = false; clearInterval(timer); };
  }, [organizationId]);

  const toggle = () => {
    setOpen((value) => {
      try { localStorage.setItem("rubi-transparency-open", value ? "0" : "1"); } catch { /* sem persistir */ }
      return !value;
    });
  };

  return (
    <>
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
      <aside className="rubi-instances" aria-label="Instâncias ativas da Rubi">
        <span className="rubi-instances-label">
          {instances?.scope === "workspace" ? "Rubi neste workspace" : "Instâncias ativas"}
        </span>
        <strong className="rubi-instances-total">
          {instances === null ? "—" : instances.scope === "workspace" ? (instances.total ? "Ativa" : "Inativa") : instances.total}
        </strong>
        {instances && instances.scope === "central" && instances.workspaces.length > 0 && (
          <span className="rubi-instances-list">{instances.workspaces.join(" · ")}</span>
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
    </>
  );
}
