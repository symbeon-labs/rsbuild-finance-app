"use client";

import { useState } from "react";

/**
 * Apresentação do módulo de Precificação em Finanças.
 *
 * A camada está sendo criada separadamente e ainda será integrada ao fluxo
 * da plataforma. Esta página apresenta o módulo, onde ele se conecta e o
 * que falta para acoplar — sem dado inventado.
 */
const FLOW = [
  { step: "1", title: "Custo", description: "Produto, impostos, frete e despesas que compõem o preço." },
  { step: "2", title: "Margem", description: "Margem alvo por produto, cliente ou canal de venda." },
  { step: "3", title: "Preço sugerido", description: "Preço calculado com a margem protegida, pronto para revisar." },
  { step: "4", title: "Aprovação", description: "Mudança aprovada por alçada e registrada em auditoria." },
];

const INTEGRATIONS = [
  { title: "Entradas · Omie", description: "Produtos, custos e títulos que alimentam o cálculo." },
  { title: "Caixa", description: "Preço aprovado vira expectativa de entrada e margem realizada." },
  { title: "Conciliar", description: "O que foi vendido pelo preço novo confere com o extrato." },
  { title: "Governança", description: "Aprovação por alçada e trilha de quem mudou cada preço." },
];

const ROADMAP = [
  { phase: "Agora", text: "Bloco reservado em Finanças, nomeado na biblioteca da plataforma e encontrável pela Central." },
  { phase: "Acoplamento", text: "A camada externa entra neste bloco, com os dados da organização ativa." },
  { phase: "Integração", text: "Custo e preço passam a conversar com Omie, Caixa e Conciliar no mesmo fluxo." },
];

export function PrecificacaoView({ organizationId }: { organizationId?: string }) {
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  async function syncProducts() {
    if (!organizationId) return;
    setSyncing(true); setSyncMessage(null);
    try {
      let page = 1; let snapshotId: string | null = null; let total = 0; let synced = 0;
      for (;;) {
        const response: Response = await fetch("/api/omie/sync-titles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationId, mode: "products", page, snapshotId }) });
        const data: { detail?: string; error?: string; snapshotId: string; totalRecords: number; count: number; page: number; totalPages: number; done: boolean } | null = await response.json().catch(() => null);
        if (!response.ok || !data) throw new Error(data?.detail || data?.error || `Não foi possível sincronizar os produtos (HTTP ${response.status}, página ${page}).`);
        snapshotId = data.snapshotId; total = data.totalRecords; synced += data.count;
        setSyncMessage(`Sincronizando produtos do Omie: página ${data.page} de ${data.totalPages} · ${synced} de ${total} produto(s)…`);
        if (data.done) break;
        page = data.page + 1;
      }
      setSyncMessage(`Produtos do Omie sincronizados para o registro local: ${synced} produto(s), somente leitura.`);
    } catch (error) { setSyncMessage(error instanceof Error ? error.message : "Não foi possível sincronizar os produtos."); }
    finally { setSyncing(false); }
  }
  return (
    <div style={{ display: "grid", gap: 22, maxWidth: 1160, margin: "0 auto" }}>
      <header
        className="cockpit-hero"
        style={{
          padding: "24px",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          background: "var(--surface)",
          borderLeft: "4px solid var(--rsbuild-terracotta, #B5583C)",
        }}
      >
        <div style={{ maxWidth: 760, display: "grid", gap: 6 }}>
          <div className="eyebrow">FINANÇAS · NOVO MÓDULO</div>
          <h1 style={{ margin: 0, color: "var(--ink)", fontSize: "clamp(24px, 2.6vw, 32px)", lineHeight: 1.15 }}>
            Precificação
          </h1>
          <p style={{ margin: 0, color: "var(--muted)", fontSize: 14, lineHeight: 1.55 }}>
            Preço com margem protegida: do custo ao preço de venda, com aprovação registrada.
            Produtos e preços vêm do Omie para o registro local da plataforma, somente leitura — divergência preço x custo/margem é sinalizada aqui, sem escrever no Omie.
          </p>
        </div>
        <div style={{ display: "grid", gap: 8, justifyItems: "end" }}>
          <span className="status-pill" style={{ fontSize: 12, whiteSpace: "nowrap" }}>EM INTEGRAÇÃO</span>
          <button type="button" className="primary-action" disabled={!organizationId || syncing} onClick={syncProducts} style={{ minHeight: 44 }}>
            {syncing ? "Sincronizando produtos…" : "Sincronizar produtos do Omie"}
          </button>
          {syncMessage && <p role="status" style={{ margin: 0, fontSize: 13, color: "var(--muted)", maxWidth: 360, textAlign: "right" }}>{syncMessage}</p>}
        </div>
      </header>

      <section aria-label="Como o módulo funciona" style={{ display: "grid", gap: 12 }}>
        <h2 style={{ margin: 0, color: "var(--ink)", fontSize: 18 }}>Como funciona</h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: 12 }}>
          {FLOW.map((item) => (
            <section key={item.title} className="panel" style={{ display: "grid", gap: 8, alignContent: "start" }}>
              <span
                aria-hidden="true"
                style={{
                  display: "grid", placeItems: "center", width: 30, height: 30, borderRadius: 999,
                  background: "var(--rsbuild-terracotta-soft, rgba(181,88,60,.12))",
                  color: "var(--rsbuild-terracotta, #B5583C)", fontWeight: 800, fontSize: 13,
                }}
              >
                {item.step}
              </span>
              <h3 style={{ margin: 0, fontSize: 15 }}>{item.title}</h3>
              <p style={{ margin: 0, color: "var(--muted)", fontSize: 13, lineHeight: 1.5 }}>{item.description}</p>
            </section>
          ))}
        </div>
      </section>

      <section aria-label="Integração com a plataforma" style={{ display: "grid", gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, color: "var(--ink)", fontSize: 18 }}>Onde ele se conecta</h2>
          <p style={{ margin: "4px 0 0", color: "var(--muted)", fontSize: 13 }}>
            Precificação não vive isolada: ela entra no fluxo que a operação já usa.
          </p>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))", gap: 12 }}>
          {INTEGRATIONS.map((item) => (
            <section key={item.title} className="panel" style={{ display: "grid", gap: 6, alignContent: "start" }}>
              <h3 style={{ margin: 0, fontSize: 14 }}>{item.title}</h3>
              <p style={{ margin: 0, color: "var(--muted)", fontSize: 13, lineHeight: 1.5 }}>{item.description}</p>
            </section>
          ))}
        </div>
      </section>

      <section aria-label="Estado da integração" className="panel" style={{ display: "grid", gap: 12 }}>
        <h2 style={{ margin: 0, color: "var(--ink)", fontSize: 16 }}>Estado da integração</h2>
        <div style={{ display: "grid", gap: 10 }}>
          {ROADMAP.map((item, index) => (
            <div key={item.phase} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
              <span
                aria-hidden="true"
                style={{
                  flex: "0 0 auto", marginTop: 2, width: 10, height: 10, borderRadius: 999,
                  background: index === 0 ? "var(--rsbuild-terracotta, #B5583C)" : "var(--line)",
                }}
              />
              <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: "var(--muted)" }}>
                <strong style={{ color: "var(--ink)" }}>{item.phase}.</strong> {item.text}
              </p>
            </div>
          ))}
        </div>
        <p style={{ margin: 0, color: "var(--muted)", fontSize: 13, lineHeight: 1.55 }}>
          Fica em Finanças porque preço decide margem e caixa. A Governança participa na aprovação
          e na auditoria, sem virar o lugar do trabalho diário.
        </p>
      </section>
    </div>
  );
}
