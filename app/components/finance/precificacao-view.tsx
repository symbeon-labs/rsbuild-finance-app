"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Precificação em Finanças: lê os produtos Omie do registro local
 * (GET /api/omie/products, snapshot mais recente, 50/página com busca).
 * Custo CMC/última compra da posição de estoque Omie; sem custo
 * sinalizado, margem nunca inventada — nada inventado, nada escrito no Omie.
 */
type Product = { omieCode: string; description: string; unitPriceMinor: number; unit: string | null; ncm: string | null; ean: string | null; familyCode: string | null; familyName: string | null; tablePriceMinor?: number | null; hasCost: boolean; costCmcMinor: number | null; lastPurchaseMinor: number | null };
type ProductsPage = {
  products: Product[]; page: number; pageSize: number; total: number; totalPages: number;
  snapshot: { id: string; recordCount: number; createdAt: string } | null; snapshotTotal: number;
  registry: { totalRows: number; snapshotCount: number }; costAvailable: boolean; withCost?: number;
  families?: Array<{ name: string; code: string | null; count: number }>; withFamily?: number; withoutFamily?: number; family?: string;
  priceTables?: Array<{ code: string; name: string; active: boolean; count: number }>; priceTable?: string;
};
const brl = (minor: number) => (minor / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const fmtDate = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const FLOW = [
  { step: "1", title: "Registro local", description: "Produtos, tabelas de preço e custos do Omie, somente leitura. A tela lê o registro; o Omie só é chamado na sincronização." },
  { step: "2", title: "Custo", description: "CMC e última compra lado a lado. Sem custo, sinalizado — margem nunca inventada." },
  { step: "3", title: "Margem", description: "Preço contra o CMC, com sinal: abaixo do custo, margem baixa ou ok. Cenários por base de custo ainda não entregues." },
  { step: "4", title: "Conferir alterações", description: "Sincronize o catálogo ou um item, ou rode o teste seco: detecta preço/custo alterado no Omie sem alertar nem alterar nada." },
];

const INTEGRATIONS = [
  { title: "Entradas · Omie", description: "Fonte única, somente leitura: produto, tabela, CMC e última compra entram no registro local." },
  { title: "Caixa", description: "Ainda não conectado: preço não vira expectativa de entrada nesta entrega." },
  { title: "Conciliar", description: "Ainda não conectado: venda pelo preço novo não confere com o extrato por aqui." },
  { title: "Governança", description: "Preço só muda com aprovação registrada — fluxo de aprovação ainda não entregue; nada escreve no Omie." },
];

const ROADMAP = [
  { phase: "Agora", text: "Registro local buscável e exportável no recorte, custo CMC/última compra, margem sinalizada, sync de catálogo e de item, detecção de alteração em teste seco." },
  { phase: "Próximo", text: "Aprovação registrada de mudança de preço e cenários de margem por base de custo — propostos, não entregues." },
  { phase: "Depois", text: "Automação de detecção com alerta e ligação com Caixa e Conciliar — dependem de decisão, sem promessa de data." },
];

export function PrecificacaoView({ organizationId }: { organizationId?: string }) {
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [data, setData] = useState<ProductsPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [page, setPage] = useState(1);
  const [family, setFamily] = useState("");
  const [priceTable, setPriceTable] = useState("");
  const [exporting, setExporting] = useState<"xlsx" | "csv" | null>(null);
  const [itemSync, setItemSync] = useState<Record<string, { status: "syncing" | "success" | "error"; message: string }>>({});
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [dryDiffing, setDryDiffing] = useState(false);
  const [dryDiffMessage, setDryDiffMessage] = useState<string | null>(null);
  const [dryDiffReport, setDryDiffReport] = useState<string[] | null>(null);
  const requestRef = useRef(0);

  useEffect(() => { const t = setTimeout(() => { setDebouncedQuery(query.trim()); setPage(1); }, 300); return () => clearTimeout(t); }, [query]);

  const load = useCallback(async (targetPage: number, search: string, familyFilter = "", priceTableFilter = "") => {
    if (!organizationId) { setData(null); return; }
    const request = ++requestRef.current;
    setLoading(true); setLoadError(null);
    try {
      const params = new URLSearchParams({ organizationId, page: String(targetPage), pageSize: "50" });
      if (search) params.set("q", search);
      if (familyFilter) params.set("family", familyFilter);
      if (priceTableFilter) params.set("priceTable", priceTableFilter);
      const response = await fetch(`/api/omie/products?${params}`, { cache: "no-store" });
      const body = await response.json().catch(() => null) as (ProductsPage & { detail?: string; error?: string }) | null;
      if (!response.ok || !body) throw new Error(body?.detail || body?.error || `Não foi possível ler os produtos (HTTP ${response.status}).`);
      if (requestRef.current !== request) return;
      setData(body);
    } catch (error) {
      if (requestRef.current === request) setLoadError(error instanceof Error ? error.message : "Não foi possível ler os produtos do registro local.");
    } finally { if (requestRef.current === request) setLoading(false); }
  }, [organizationId]);

  useEffect(() => { void load(page, debouncedQuery, family, priceTable); }, [load, page, debouncedQuery, family, priceTable]);

  async function exportProducts(format: "xlsx" | "csv") {
    if (!organizationId || exporting) return;
    setExporting(format); setExportMessage(null);
    try {
      const params = new URLSearchParams({ organizationId, format });
      if (debouncedQuery) params.set("q", debouncedQuery);
      if (family) params.set("family", family);
      if (priceTable) params.set("priceTable", priceTable);
      const response = await fetch(`/api/omie/products/export?${params}`, { cache: "no-store" });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { detail?: string; error?: string } | null;
        throw new Error(body?.detail || body?.error || `Não foi possível exportar (HTTP ${response.status}).`);
      }
      const rows = response.headers.get("X-Export-Rows");
      const disposition = response.headers.get("Content-Disposition") ?? "";
      const filename = disposition.match(/filename="([^"]+)"/)?.[1] ?? `precificacao.${format}`;
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setExportMessage(`Exportados ${rows ? Number(rows).toLocaleString("pt-BR") : "—"} produto(s) do recorte atual em ${format.toUpperCase()}.`);
    } catch (error) {
      setExportMessage(error instanceof Error ? error.message : "Não foi possível exportar os produtos.");
    } finally { setExporting(null); }
  }
  async function syncItem(product: Product) {
    if (!organizationId || itemSync[product.omieCode]?.status === "syncing") return;
    setItemSync((current) => ({ ...current, [product.omieCode]: { status: "syncing", message: "Sincronizando item…" } }));
    try {
      const response = await fetch("/api/omie/products/sync-item", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationId, omieCode: product.omieCode, tableCode: priceTable || undefined }) });
      const body = await response.json().catch(() => null) as {
        detail?: string; error?: string; message?: string; status?: string;
        after?: { description: string; unitPriceMinor: number; unit: string | null; ncm: string | null; ean: string | null; familyCode: string | null; familyName: string | null; costCmcMinor: number | null; lastPurchaseMinor: number | null; tablePrices: Array<{ tableCode: string; priceMinor: number }> };
      } | null;
      // 429 parcial: o item gravou o que confirmou antes do limite; a
      // linha atualiza e a mensagem nomeia o que ficou pendente.
      if (!body?.after) throw new Error(body?.detail || body?.error || `Não foi possível sincronizar o item (HTTP ${response.status}).`);
      const after = body.after;
      setData((current) => current ? {
        ...current,
        products: current.products.map((row) => row.omieCode !== product.omieCode ? row : {
          ...row,
          description: after.description, unitPriceMinor: after.unitPriceMinor, unit: after.unit,
          ncm: after.ncm, ean: after.ean, familyCode: after.familyCode, familyName: after.familyName,
          costCmcMinor: after.costCmcMinor, lastPurchaseMinor: after.lastPurchaseMinor,
          hasCost: after.costCmcMinor != null || after.lastPurchaseMinor != null,
          tablePriceMinor: priceTable ? (after.tablePrices.find((t) => t.tableCode === priceTable)?.priceMinor ?? row.tablePriceMinor ?? null) : row.tablePriceMinor,
        }),
      } : current);
      setItemSync((current) => ({ ...current, [product.omieCode]: { status: response.ok && body.status !== "partial" ? "success" : "error", message: body.message || "Item sincronizado." } }));
    } catch (error) {
      setItemSync((current) => ({ ...current, [product.omieCode]: { status: "error", message: error instanceof Error ? error.message : "Não foi possível sincronizar o item." } }));
    }
  }
  async function dryDiff() {
    if (!organizationId || dryDiffing) return;
    setDryDiffing(true); setDryDiffReport(null);
    const post = async (payload: Record<string, unknown>) => {
      const response = await fetch("/api/omie/products/price-diff", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationId, ...payload }) });
      const body = await response.json().catch(() => null) as Record<string, unknown> & { detail?: string; error?: string } | null;
      if (!response.ok || !body) throw new Error(body?.detail || body?.error || `Diff seco falhou (HTTP ${response.status}).`);
      return body;
    };
    try {
      setDryDiffMessage("Conferindo alterações no Omie (teste seco, sem alertar)…");
      const probe = await post({ phase: "probe" });
      const runId = String(probe.runId);
      const probeInfo = probe.probe as { filterVerdict?: string; products?: { totalRecords?: number; dateLikeFields?: string[] }; costs?: { dateLikeFields?: string[] } };
      let calls = Number((probe.omieCalls as { calls?: number })?.calls ?? 0);
      let rateLimited = Number((probe.omieCalls as { rateLimited?: number })?.rateLimited ?? 0);
      const changed = new Map<string, { fields: string[]; before: Record<string, number | null>; after: Record<string, number | null> }>();
      const newCodes = new Set<string>();
      const seenProductCodes: string[] = [];
      for (const phase of ["products", "costs"] as const) {
        let page = 1;
        for (;;) {
          const body = await post({ phase, runId, page });
          calls += Number((body.omieCalls as { calls?: number })?.calls ?? 0);
          rateLimited += Number((body.omieCalls as { rateLimited?: number })?.rateLimited ?? 0);
          for (const entry of (body.changed as Array<{ omieCode: string; fields: string[]; before: Record<string, number | null>; after: Record<string, number | null> }>) ?? []) {
            const existing = changed.get(entry.omieCode);
            changed.set(entry.omieCode, existing
              ? { fields: [...new Set([...existing.fields, ...entry.fields])], before: { ...entry.before, ...existing.before }, after: { ...existing.after, ...entry.after } }
              : entry);
          }
          for (const code of (body.newCodes as string[]) ?? []) newCodes.add(code);
          if (phase === "products") seenProductCodes.push(...((body.seenCodes as string[]) ?? []));
          setDryDiffMessage(`Teste seco: ${phase === "products" ? "produtos" : "custo"} página ${String(body.page)} de ${String(body.totalPages)} · ${changed.size} alterado(s) até aqui…`);
          if (Number(body.page) >= Number(body.totalPages)) break;
          page = Number(body.page) + 1;
        }
      }
      const finish = await post({
        phase: "finish", runId, seenProductCodes,
        summary: { complete: true, changed_count: changed.size, new_count: newCodes.size, omie_calls_total: calls, rate_limited: rateLimited, filter_verdict: probeInfo.filterVerdict ?? null },
      });
      const fieldLabel: Record<string, string> = { unit_price_minor: "preço", cost_cmc_minor: "custo CMC", last_purchase_minor: "últ. compra" };
      const examples = [...changed.entries()].slice(0, 10).map(([code, entry]) =>
        `${code}: ${entry.fields.map((field) => `${fieldLabel[field] ?? field} ${entry.before[field] != null ? brl(Number(entry.before[field])) : "—"} → ${entry.after[field] != null ? brl(Number(entry.after[field])) : "—"}`).join(" · ")}`);
      setDryDiffReport([
        `${changed.size} alterado(s) · ${newCodes.size} novo(s) · ${Number(finish.removedCount ?? 0)} removido(s) de ${Number(finish.localTotal ?? 0)} no registro local.`,
        `Consumo: ${calls} chamada(s) ao Omie${rateLimited ? ` · ${rateLimited} limite(s) de consumo` : ""}. Filtro por data de alteração: ${probeInfo.filterVerdict === "proven" ? "provado" : probeInfo.filterVerdict === "rejected" ? "recusado pelo Omie" : "inconclusivo (varredura completa)"}.`,
        ...examples,
      ]);
      setDryDiffMessage("Teste seco concluído: nada foi alertado nem alterado. Relatório abaixo.");
    } catch (error) {
      setDryDiffMessage(error instanceof Error ? error.message : "Não foi possível concluir o teste seco.");
    } finally { setDryDiffing(false); }
  }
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
      let costPage = 1; let withCost = 0;
      for (;;) {
        const response: Response = await fetch("/api/omie/sync-titles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationId, mode: "products-costs", page: costPage, snapshotId }) });
        const data: { detail?: string; error?: string; page: number; totalPages: number; withCost: number; done: boolean } | null = await response.json().catch(() => null);
        if (!response.ok || !data) throw new Error(data?.detail || data?.error || `Produtos sincronizados, mas o custo falhou (HTTP ${response.status}, página ${costPage}).`);
        withCost += data.withCost;
        setSyncMessage(`Sincronizando custo do Omie (CMC): página ${data.page} de ${data.totalPages} · ${withCost} com custo…`);
        if (data.done) break;
        costPage = data.page + 1;
      }
      const tablesResponse: Response = await fetch("/api/omie/sync-titles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationId, mode: "products-price-tables" }) });
      const tablesData: { detail?: string; error?: string; tables: Array<{ code: string; name: string; active: boolean }> } | null = await tablesResponse.json().catch(() => null);
      if (!tablesResponse.ok || !tablesData) throw new Error(tablesData?.detail || tablesData?.error || `Produtos e custo sincronizados, mas as tabelas de preço falharam (HTTP ${tablesResponse.status}).`);
      let priced = 0;
      for (const table of tablesData.tables.filter((t) => t.active)) {
        let pricePage = 1;
        for (;;) {
          const response: Response = await fetch("/api/omie/sync-titles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationId, mode: "products-prices", page: pricePage, snapshotId, tableCode: table.code, tableName: table.name, tableActive: table.active }) });
          const data: { detail?: string; error?: string; page: number; totalPages: number; count: number; done: boolean } | null = await response.json().catch(() => null);
          if (!response.ok || !data) throw new Error(data?.detail || data?.error || `Tabela ${table.name} falhou (HTTP ${response.status}, página ${pricePage}).`);
          priced += data.count;
          setSyncMessage(`Sincronizando tabela ${table.name}: página ${data.page} de ${data.totalPages} · ${priced} preço(s)…`);
          if (data.done) break;
          pricePage = data.page + 1;
        }
      }
      setSyncMessage(`Produtos, custo e tabelas de preço sincronizados: ${synced} produto(s), ${withCost} com custo CMC, ${tablesData.tables.filter((t) => t.active).length} tabela(s) ativa(s), somente leitura.`);
      setPage(1); await load(1, debouncedQuery, family, priceTable);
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
            Preço contra custo, com sinal claro: produtos e preços vêm do Omie para o registro
            local, somente leitura. Divergência preço × custo/margem é sinalizada aqui — preço
            só muda com aprovação registrada, e nada escreve no Omie.
          </p>
          <a href="#precificacao-como-funciona" style={{ justifySelf: "start", minHeight: 44, display: "inline-flex", alignItems: "center", padding: "0 12px", borderRadius: 10, border: "1px solid var(--line)", color: "var(--muted)", fontSize: 13, textDecoration: "none" }}>
            Como funciona ↓
          </a>
        </div>
        <div style={{ display: "grid", gap: 8, justifyItems: "end" }}>
          <span className="status-pill" style={{ fontSize: 12, whiteSpace: "nowrap" }}>{data?.snapshot ? "REGISTRO LOCAL" : "SEM REGISTRO"}</span>
          <button type="button" className="primary-action sync-liquid-btn" data-sync-state={syncing ? "syncing" : "idle"} aria-busy={syncing} disabled={!organizationId || syncing || Object.values(itemSync).some((item) => item.status === "syncing")} onClick={syncProducts} style={{ minHeight: 44 }}>
            <span className="sync-liquid-fill" aria-hidden="true" />
            <span>{syncing ? "Sincronizando produtos…" : "Sincronizar produtos do Omie"}</span>
          </button>
          {syncMessage && <p role="status" style={{ margin: 0, fontSize: 13, color: "var(--muted)", maxWidth: 360, textAlign: "right" }}>{syncMessage}</p>}
          <button type="button" className="sync-liquid-btn" data-sync-state={dryDiffing ? "syncing" : "idle"} aria-busy={dryDiffing} disabled={!organizationId || dryDiffing || syncing} onClick={() => void dryDiff()} style={{ minHeight: 44, padding: "0 14px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 13, cursor: "pointer" }}>
            <span className="sync-liquid-fill" aria-hidden="true" />
            <span>{dryDiffing ? "Conferindo alterações…" : "Conferir alterações (teste seco)"}</span>
          </button>
          {dryDiffMessage && <p role="status" style={{ margin: 0, fontSize: 13, color: "var(--muted)", maxWidth: 360, textAlign: "right" }}>{dryDiffMessage}</p>}
          {dryDiffReport && (
            <div role="status" style={{ display: "grid", gap: 4, maxWidth: 420, textAlign: "right" }}>
              {dryDiffReport.map((line) => <p key={line} style={{ margin: 0, fontSize: 12.5, color: "var(--muted)", lineHeight: 1.5 }}>{line}</p>)}
            </div>
          )}
        </div>
      </header>

      <section aria-label="Produtos do registro local" className="panel" style={{ display: "grid", gap: 12 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "end", justifyContent: "space-between" }}>
          <div style={{ display: "grid", gap: 4 }}>
            <h2 style={{ margin: 0, color: "var(--ink)", fontSize: 18 }}>Produtos Omie</h2>
            <p role="status" style={{ margin: 0, color: "var(--muted)", fontSize: 13 }}>
              {!organizationId ? "Selecione uma organização para ver os produtos."
                : loading && !data ? "Lendo o registro local…"
                : data?.snapshot ? `${data.snapshotTotal.toLocaleString("pt-BR")} produto(s) no snapshot mais recente (${fmtDate(data.snapshot.createdAt)}) · ${data.registry.snapshotCount} snapshot(s), ${data.registry.totalRows.toLocaleString("pt-BR")} linha(s) no registro · ${data.withCost ?? 0} com custo CMC · ${(data.families?.length ?? 0)} família(s), ${data.withFamily ?? 0} produto(s) com família · ${(data.priceTables?.length ?? 0)} tabela(s) de preço`
                : data ? "Nenhum produto no registro local desta organização (0). Sincronize os produtos do Omie para preencher."
                : "—"}
            </p>
            {data?.snapshot && data.snapshot.recordCount > 0 && data.snapshotTotal < data.snapshot.recordCount && (
              <p role="alert" style={{ margin: 0, color: "var(--muted)", fontSize: 13 }}>
                Snapshot parcial: {data.snapshotTotal.toLocaleString("pt-BR")} de {data.snapshot.recordCount.toLocaleString("pt-BR")} produto(s) esperados — sincronize de novo para completar.
              </p>
            )}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          <label style={{ display: "grid", gap: 4, fontSize: 13, color: "var(--muted)" }}>
            Tabela de preço
            <select value={priceTable} onChange={(e) => { setPriceTable(e.target.value); setPage(1); }} aria-label="Filtrar por tabela de preço"
              style={{ minHeight: 44, minWidth: 220, padding: "0 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 16 }}>
              <option value="">Preço de cadastro</option>
              {(data?.priceTables ?? []).map((t) => <option key={t.code} value={t.code}>{t.name} ({t.count.toLocaleString("pt-BR")} de {(data?.snapshotTotal ?? t.count).toLocaleString("pt-BR")} produtos){t.active ? "" : " · inativa"}</option>)}
            </select>
          </label>
          <label style={{ display: "grid", gap: 4, fontSize: 13, color: "var(--muted)" }}>
            Família
            <select value={family} onChange={(e) => { setFamily(e.target.value); setPage(1); }} aria-label="Filtrar por família"
              style={{ minHeight: 44, minWidth: 220, padding: "0 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 16 }}>
              <option value="">Todas as famílias</option>
              {(data?.families ?? []).map((f) => <option key={f.name} value={f.name}>{f.name} ({f.count.toLocaleString("pt-BR")})</option>)}
              {(data?.withoutFamily ?? 0) > 0 && <option value="__sem_familia__">Sem família ({(data?.withoutFamily ?? 0).toLocaleString("pt-BR")})</option>}
            </select>
          </label>
          <label style={{ display: "grid", gap: 4, fontSize: 13, color: "var(--muted)" }}>
            Buscar produto
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Descrição, código, EAN ou NCM" aria-label="Buscar produto"
              style={{ minHeight: 44, minWidth: 260, padding: "0 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 16 }} />
          </label>
          <div style={{ display: "grid", gap: 4, fontSize: 13, color: "var(--muted)" }}>
            <span>Exportar recorte</span>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="primary-action" style={{ minHeight: 44 }} disabled={!organizationId || !data?.snapshot || data.total === 0 || exporting != null}
                onClick={() => void exportProducts("xlsx")} aria-label="Exportar recorte atual em XLSX">
                {exporting === "xlsx" ? "Exportando…" : "Exportar XLSX"}
              </button>
              <button type="button" className="primary-action" style={{ minHeight: 44 }} disabled={!organizationId || !data?.snapshot || data.total === 0 || exporting != null}
                onClick={() => void exportProducts("csv")} aria-label="Exportar recorte atual em CSV">
                {exporting === "csv" ? "Exportando…" : "Exportar CSV"}
              </button>
            </div>
          </div>
          </div>
        </div>
        {exportMessage && <p role="status" style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>{exportMessage}</p>}

        {loadError ? (
          <div role="alert" style={{ display: "grid", gap: 8, justifyItems: "start" }}>
            <p style={{ margin: 0, fontSize: 14 }}>{loadError}</p>
            <button type="button" className="primary-action" style={{ minHeight: 44 }} onClick={() => void load(page, debouncedQuery, family, priceTable)}>Tentar de novo</button>
          </div>
        ) : loading && !data ? (
          <p role="status" style={{ margin: 0, color: "var(--muted)", fontSize: 14 }}>Carregando produtos…</p>
        ) : data && data.total === 0 ? (
          <p style={{ margin: 0, color: "var(--muted)", fontSize: 14 }}>
            {debouncedQuery || family || priceTable ? `Nenhum produto encontrado${family ? ` na família “${family === "__sem_familia__" ? "Sem família" : family}”` : ""}${debouncedQuery ? ` para “${debouncedQuery}”` : ""} no snapshot mais recente.` : "Registro vazio: nenhum produto sincronizado ainda. Use “Sincronizar produtos do Omie” acima."}
          </p>
        ) : data ? (
          <>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead><tr>{["Código", "Descrição", "Família", "Un.", "NCM", "EAN", priceTable ? "Preço da tabela" : "Preço Omie", "Custo CMC", "Últ. compra", "Margem", "Sinal", "Ação"].map((h) => (
                  <th key={h} scope="col" style={{ textAlign: ["Preço Omie","Preço da tabela","Custo CMC","Últ. compra","Margem"].includes(h) ? "right" : "left", padding: "8px 10px", borderBottom: "1px solid var(--line)", color: "var(--muted)", whiteSpace: "nowrap" }}>{h}</th>))}
                </tr></thead>
                <tbody>
                  {data.products.map((p) => { const effectivePrice = p.tablePriceMinor ?? p.unitPriceMinor; return (
                    <tr key={p.omieCode}>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--line)", whiteSpace: "nowrap" }}>{p.omieCode}</td>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--line)" }}>{p.description}</td>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--line)" }}>{p.familyName ?? "sem família"}</td>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--line)" }}>{p.unit ?? "—"}</td>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--line)", whiteSpace: "nowrap" }}>{p.ncm ?? "—"}</td>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--line)", whiteSpace: "nowrap" }}>{p.ean ?? "—"}</td>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--line)", textAlign: "right", whiteSpace: "nowrap" }}>{brl(effectivePrice)}</td>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--line)", textAlign: "right", whiteSpace: "nowrap" }}>{p.costCmcMinor != null ? brl(p.costCmcMinor) : "sem custo"}</td>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--line)", textAlign: "right", whiteSpace: "nowrap" }}>{p.lastPurchaseMinor != null ? brl(p.lastPurchaseMinor) : "—"}</td>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--line)", textAlign: "right", whiteSpace: "nowrap" }}>{p.costCmcMinor != null && effectivePrice > 0 ? `${(((effectivePrice - p.costCmcMinor) / effectivePrice) * 100).toFixed(1).replace(".", ",")}%` : "—"}</td>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--line)", whiteSpace: "nowrap" }}>{p.costCmcMinor == null ? "sem custo" : effectivePrice <= p.costCmcMinor ? "abaixo do custo" : ((effectivePrice - p.costCmcMinor) / effectivePrice) * 100 < 20 ? "margem baixa" : "ok"}</td>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--line)", whiteSpace: "nowrap" }}>
                        <button type="button" className="sync-liquid-btn" data-sync-state={itemSync[p.omieCode]?.status ?? "idle"} aria-busy={itemSync[p.omieCode]?.status === "syncing"} style={{ minHeight: 44, minWidth: 44, display: "inline-flex", alignItems: "center", gap: 6, padding: "0 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 13, cursor: "pointer" }}
                          disabled={!organizationId || syncing || itemSync[p.omieCode]?.status === "syncing"}
                          onClick={() => void syncItem(p)}
                          aria-label={`Sincronizar item ${p.description} (${p.omieCode}) com o Omie, somente leitura`}>
                          <span className="sync-liquid-fill" aria-hidden="true" />
                          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" /></svg>
                          <span>{itemSync[p.omieCode]?.status === "syncing" ? "Sincronizando…" : "Sincronizar"}</span>
                        </button>
                        {itemSync[p.omieCode] && itemSync[p.omieCode].status !== "syncing" && (
                          <p role={itemSync[p.omieCode].status === "error" ? "alert" : "status"} style={{ margin: "4px 0 0", fontSize: 12.5, color: "var(--muted)", whiteSpace: "normal", maxWidth: 260 }}>{itemSync[p.omieCode].message}</p>
                        )}
                      </td>
                    </tr>
                  ); })}
                </tbody>
              </table>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between" }}>
              <span role="status" style={{ fontSize: 13, color: "var(--muted)" }}>
                {data.total.toLocaleString("pt-BR")} produto(s){priceTable ? ` na tabela ${(data.priceTables ?? []).find((t) => t.code === priceTable)?.name ?? priceTable} · ${Math.max(0, data.snapshotTotal - ((data.priceTables ?? []).find((t) => t.code === priceTable)?.count ?? data.total)).toLocaleString("pt-BR")} sem preço nesta tabela (de ${data.snapshotTotal.toLocaleString("pt-BR")} no registro)` : ""}{family ? ` · família ${family === "__sem_familia__" ? "Sem família" : family}` : ""}{debouncedQuery ? ` para “${debouncedQuery}”` : ""} · página {data.page} de {data.totalPages} · 50 por página{loading ? " · atualizando…" : ""}
              </span>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="primary-action" style={{ minHeight: 44 }} disabled={loading || page <= 1} onClick={() => setPage((v) => Math.max(1, v - 1))}>Anterior</button>
                <button type="button" className="primary-action" style={{ minHeight: 44 }} disabled={loading || page >= data.totalPages} onClick={() => setPage((v) => v + 1)}>Próxima</button>
              </div>
            </div>
          </>
        ) : null}
      </section>

      <section id="precificacao-como-funciona" aria-label="Como o módulo funciona" style={{ display: "grid", gap: 12, scrollMarginTop: 24 }}>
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
          Fica em Finanças porque preço decide margem e caixa. A Governança entra quando a
          aprovação registrada existir, sem virar o lugar do trabalho diário.
        </p>
      </section>
    </div>
  );
}
