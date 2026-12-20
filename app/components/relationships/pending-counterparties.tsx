"use client";

import { useCallback, useEffect, useState } from "react";
import { listPendingCounterparties, quickRegisterCounterparty } from "@/app/actions/counterparties";
import { formatDocument } from "@/lib/brazilian-documents";
import type { PendingCounterparty } from "@/lib/counterparty-detection";

const TYPE_LABELS: Record<string, string> = { cliente: "Cliente", fornecedor: "Fornecedor", outros: "Outro" };

/**
 * Fila de contrapartes observadas em títulos financeiros que ainda não
 * possuem cadastro em Relacionamentos. Cadastro rápido em um clique.
 */
export function PendingCounterpartiesPanel({ organizationId }: { organizationId: string }) {
  const [items, setItems] = useState<PendingCounterparty[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [registering, setRegistering] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    const result = await listPendingCounterparties(organizationId);
    if (result.ok) setItems(result.counterparties);
    else setError(result.error ?? "Não foi possível verificar pendências de cadastro.");
    setLoading(false);
  }, [organizationId]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function register(item: PendingCounterparty) {
    setRegistering(item.name); setError(""); setNotice("");
    const result = await quickRegisterCounterparty(organizationId, {
      name: item.name,
      document: item.document,
      suggestedType: item.suggestedType,
      occurrences: item.occurrences
    });
    setRegistering(null);
    if (!result.ok) { setError(result.error ?? "Não foi possível concluir o cadastro."); return; }
    setNotice(`"${item.name}" cadastrado como ${TYPE_LABELS[item.suggestedType] ?? "relacionamento"}.`);
    setItems((current) => current.filter((entry) =>
      item.document ? entry.document !== item.document : entry.name !== item.name
    ));
    window.dispatchEvent(new Event("rsbuild:relationships-changed"));
  }

  if (!loading && items.length === 0 && !error && !notice) return null;

  return <section style={{ display: "grid", gap: 12 }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <div>
        <strong style={{ fontSize: 12, color: "var(--ink)" }}>PENDÊNCIAS DE CADASTRO</strong>
        <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--muted)" }}>
          Contrapartes encontradas nos títulos financeiros que ainda não estão em Relacionamentos
        </p>
      </div>
      <button type="button" className="secondary-button" onClick={() => void refresh()} style={{ fontSize: 12, padding: "6px 10px" }}>↻ Atualizar</button>
    </div>

    {notice && <div role="status" style={{ fontSize: 12, color: "var(--green-text,#047857)" }}>{notice}</div>}
    {error && <div role="alert" style={{ fontSize: 12, color: "var(--red,#B91C1C)" }}>{error}</div>}

    <div style={{ display: "grid", gap: 6, maxHeight: 260, overflowY: "auto" }}>
      {loading && <div style={{ padding: 14, textAlign: "center", color: "var(--muted)", fontSize: 11 }}>Analisando títulos financeiros…</div>}
      {!loading && items.map((item) => (
        <article key={`${item.document ?? "s"}-${item.name}`} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "9px 10px", border: "1px solid var(--line)", borderRadius: 7, background: "var(--surface)" }}>
          <div style={{ minWidth: 0 }}>
            <strong style={{ display: "block", fontSize: 12.5, color: "var(--ink)", overflowWrap: "anywhere" }}>{item.name}</strong>
            <span style={{ display: "block", fontSize: 9, color: "var(--muted)", marginTop: 3 }}>
              {item.document ? formatDocument(item.document) : "Sem documento"} · {item.occurrences} título{item.occurrences === 1 ? "" : "s"} · sugere {TYPE_LABELS[item.suggestedType] ?? "outros"}
            </span>
          </div>
          <button
            type="button"
            className="primary-button"
            disabled={registering !== null}
            onClick={() => void register(item)}
            style={{ fontSize: 9, padding: "6px 10px", flexShrink: 0 }}
          >
            {registering === item.name ? "Cadastrando…" : "Cadastrar"}
          </button>
        </article>
      ))}
      {!loading && items.length === 0 && (
        <div style={{ padding: 14, textAlign: "center", border: "1px dashed var(--line)", borderRadius: 8, color: "var(--muted)", fontSize: 11 }}>
          Nenhuma pendência — todas as contrapartes dos títulos já estão cadastradas.
        </div>
      )}
    </div>
  </section>;
}
