import { accountCompatibility, isAggregateMovement, isPendingMovement } from "./reconciliation-rule";
import { classifyMovementNature } from "./movement-nature";
import { isExactMatch, titleComparisonAmount } from "./match-memory";
import type { FinancialRecord } from "./finance";
import type { ReceivableTitle } from "./reconciliation";

/**
 * Lote de matches da mesa: selecionar por tipo, prévia com totais e
 * exceções, confirmação única governada. Conferência de título já
 * liquidado nunca vira baixa; sugestão parcial é divergente e exige
 * alçada executiva na confirmação. Nada aqui executa — só planeja.
 */
export type BatchMatchKind = "conferir" | "baixar" | "sugestao";

export const BATCH_MATCH_KIND_LABELS: Record<BatchMatchKind, string> = {
  conferir: "Exato · conferir",
  baixar: "Pronto · baixar",
  sugestao: "Sugestão · parcial"
};

export type BatchMatchCandidate = {
  title: ReceivableTitle;
  confidence: string;
  amountDifference: number;
  notes?: string[];
};

export type BatchMatchItem = {
  record: FinancialRecord;
  title: ReceivableTitle;
  kind: BatchMatchKind;
  amount: number;
  amountDifference: number;
};

export type BatchMatchException = {
  recordId: string;
  reason: string;
};

export type BatchMatchPlan = {
  kind: BatchMatchKind;
  items: BatchMatchItem[];
  exceptions: BatchMatchException[];
  totalAmount: number;
};

function classify(record: FinancialRecord, candidates: BatchMatchCandidate[]): BatchMatchKind | null {
  if (!isPendingMovement(record)) return null;
  if (candidates.length !== 1) return null;
  const [candidate] = candidates;
  if (candidate.title.status === "cancelado") return null;
  // Conta divergente real nunca é pronto no lote (mesma trava da fachada).
  if (accountCompatibility(candidate.title.bankAccount, record) === "divergente") return null;
  const exact = candidate.confidence === "exato"
    && isExactMatch(record.amount, titleComparisonAmount(candidate.title));
  if (exact) return candidate.title.status === "baixado" ? "conferir" : "baixar";
  // Sugestão: candidato único aproximado contra título em aberto.
  // Liquidado divergente não é sugestão de baixa nem conferência.
  if (candidate.title.status === "baixado") return null;
  return "sugestao";
}

export function buildBatchMatchPlan(
  kind: BatchMatchKind,
  records: readonly FinancialRecord[],
  candidatesByBankId: Map<string, readonly BatchMatchCandidate[]>
): BatchMatchPlan {
  const items: BatchMatchItem[] = [];
  const exceptions: BatchMatchException[] = [];
  const usedTitleIds = new Set<string>();

  for (const record of records) {
    if (isAggregateMovement(record.description)) continue;
    const candidates = [...(candidatesByBankId.get(record.id) ?? [])];
    if (!candidates.length) continue;
    const recordKind = classify(record, candidates);
    if (recordKind !== kind) {
      if (candidates.length > 1 && candidates.some((c) => classify(record, [c]) === kind)) {
        exceptions.push({ recordId: record.id, reason: "Mais de um título candidato — revise individualmente." });
      }
      continue;
    }
    const title = candidates[0].title;
    if (usedTitleIds.has(title.id)) {
      exceptions.push({ recordId: record.id, reason: `Título ${title.documentNumber || title.customerName} já está no lote por outro movimento.` });
      continue;
    }
    usedTitleIds.add(title.id);
    items.push({
      record,
      title,
      kind,
      amount: Math.abs(record.amount),
      amountDifference: candidates[0].amountDifference
    });
  }

  return {
    kind,
    items,
    exceptions,
    totalAmount: items.reduce((sum, item) => sum + item.amount, 0)
  };
}

/**
 * Disposição exata de cada linha da lista — fonte única do título
 * "Exatos primeiro", da dica e do selo de cada linha. Deriva dos mesmos
 * planos do lote (confiança exata, título único sem duplicar entre
 * movimentos, agregado fora), então a contagem do título é exatamente o
 * número de linhas seladas "Exato · conferir" / "Pronto · baixar".
 * Linha com valor exato fora daqui (duplicado, confiança não exata,
 * agregado) é revisão, não conferência pronta.
 */
export type ExactReadyDisposition = "conferir" | "baixar";

export function exactReadyDispositions(
  records: readonly FinancialRecord[],
  candidatesByBankId: Map<string, readonly BatchMatchCandidate[]>
): Map<string, ExactReadyDisposition> {
  const dispositions = new Map<string, ExactReadyDisposition>();
  for (const item of buildBatchMatchPlan("conferir", records, candidatesByBankId).items) {
    dispositions.set(item.record.id, "conferir");
  }
  for (const item of buildBatchMatchPlan("baixar", records, candidatesByBankId).items) {
    dispositions.set(item.record.id, "baixar");
  }
  return dispositions;
}

export function exactReadyCounts(dispositions: ReadonlyMap<string, ExactReadyDisposition>) {
  let conferir = 0;
  let baixar = 0;
  for (const disposition of dispositions.values()) {
    if (disposition === "conferir") conferir += 1;
    else baixar += 1;
  }
  return { conferir, baixar, total: conferir + baixar };
}

export type BatchMatchResult = {
  recordId: string;
  titleId: string;
  ok: boolean;
  error?: string;
};

/** Executa item a item: um erro não trava o lote inteiro. */
export async function runBatchMatchPlan(
  plan: BatchMatchPlan,
  executor: (item: BatchMatchItem) => Promise<void>,
  onProgress?: (done: number, total: number) => void
): Promise<BatchMatchResult[]> {
  const results: BatchMatchResult[] = [];
  for (const item of plan.items) {
    try {
      await executor(item);
      results.push({ recordId: item.record.id, titleId: item.title.id, ok: true });
    } catch (error) {
      results.push({
        recordId: item.record.id,
        titleId: item.title.id,
        ok: false,
        error: error instanceof Error ? error.message : "Falha ao confirmar o item."
      });
    }
    onProgress?.(results.length, plan.items.length);
  }
  return results;
}

/**
 * Executa em blocos no servidor: uma chamada por bloco em vez de uma por
 * item. Se um bloco falhar (ex.: item já decidido numa retomada), cai para
 * item a item só naquele bloco — o que já entrou não duplica porque a RPC
 * recusa associação ativa repetida e o erro fica isolado no item.
 */
export async function runBatchMatchPlanChunked(
  plan: BatchMatchPlan,
  chunkExecutor: (items: BatchMatchItem[]) => Promise<void>,
  itemExecutor: (item: BatchMatchItem) => Promise<void>,
  onProgress?: (done: number, total: number) => void,
  chunkSize = 100,
  waitIfPaused?: () => Promise<void>
): Promise<BatchMatchResult[]> {
  const results: BatchMatchResult[] = [];
  for (let i = 0; i < plan.items.length; i += chunkSize) {
    await waitIfPaused?.();
    const chunk = plan.items.slice(i, i + chunkSize);
    try {
      await chunkExecutor(chunk);
      for (const item of chunk) results.push({ recordId: item.record.id, titleId: item.title.id, ok: true });
      onProgress?.(results.length, plan.items.length);
    } catch {
      const fallback = await runBatchMatchPlan(
        { ...plan, items: chunk }, itemExecutor,
        (done) => onProgress?.(results.length + done, plan.items.length)
      );
      results.push(...fallback);
    }
  }
  return results;
}

export function batchMatchSummary(plan: BatchMatchPlan, results: BatchMatchResult[]): string {
  const ok = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok);
  const verb = plan.kind === "conferir" ? "conferência(s) registrada(s), sem nova baixa" : "baixa(s) confirmada(s)";
  const base = `${ok} de ${results.length} ${verb}.`;
  if (!failed.length) return base;
  return `${base} ${failed.length} falha(s): ${failed.slice(0, 3).map((f) => f.error).join("; ")}`;
}

/**
 * Preparador de lotes: separa o recorte filtrado em grupos por decisão
 * humana necessária. Dentro dos padrões já definidos (exato liquidado,
 * pronto a baixar, agregado reconhecível), uma confirmação executa as
 * operações simultâneas; revisão nunca executa no lote e exceção nunca
 * fica em silêncio — cada grupo carrega contagem, total e motivo.
 */
export type BatchGroupId = "prontos" | "revisao";

export type BatchReviewItem = { record: FinancialRecord; reason: string };

export type BatchPreparer = {
  /** Exato já liquidado: registra conferência, nunca nova baixa. */
  conferir: BatchMatchPlan;
  /** Agregado reconhecível: reconhecimento na trilha, sem baixa. */
  agregados: FinancialRecord[];
  agregadosTotal: number;
  /** Pronto a baixar: executa registro, exige aprovação humana na confirmação. */
  baixar: BatchMatchPlan;
  /** Parcial, divergência, duplicado, ambíguo ou sem título: humano decide item a item. */
  revisao: BatchReviewItem[];
  revisaoTotal: number;
};

export function buildBatchPreparer(
  records: readonly FinancialRecord[],
  candidatesByBankId: Map<string, readonly BatchMatchCandidate[]>
): BatchPreparer {
  const conferir = buildBatchMatchPlan("conferir", records, candidatesByBankId);
  const baixar = buildBatchMatchPlan("baixar", records, candidatesByBankId);
  const inBatch = new Set([...conferir.items, ...baixar.items].map((i) => i.record.id));
  const agregados: FinancialRecord[] = [];
  const revisao: BatchReviewItem[] = [];

  for (const record of records) {
    if (isAggregateMovement(record.description)) {
      // Transferência interna é agregado, mas se decide na aba de
      // transferências (par saída/entrada) — a rota da trilha a recusa.
      // Nos prontos ela só faria o lote falhar; vai para revisão nomeada.
      if (classifyMovementNature(record.description) === "transferencia_interna") {
        revisao.push({ record, reason: "Transferência interna — decidir o par na aba de transferências." });
      } else agregados.push(record);
      continue;
    }
    if (inBatch.has(record.id)) continue;
    const candidates = [...(candidatesByBankId.get(record.id) ?? [])];
    let reason: string;
    if (!candidates.length) reason = "Sem título candidato — buscar manualmente.";
    else if (candidates.length > 1) reason = "Mais de um título candidato — escolher o vínculo.";
    else if (candidates[0].title.status === "cancelado") reason = "Título cancelado no Omie — não baixar.";
    else if ([...conferir.exceptions, ...baixar.exceptions].some((e) => e.recordId === record.id))
      reason = "Título já está no lote por outro movimento — possível duplicado.";
    else if (accountCompatibility(candidates[0].title.bankAccount, record) === "divergente")
      reason = `Conta divergente: título prevê ${candidates[0].title.bankAccount}, movimento em outra conta — revisar.`;
    else if (candidates[0].notes?.some((n) => n.includes("já está pronto por outro movimento")))
      reason = "Título já está no lote por outro movimento — possível duplicado.";
    else if (candidates[0].title.status === "baixado") reason = "Título liquidado com valor divergente — conferir a diferença.";
    else reason = "Parcial/divergência de valor ou contraparte — decidir item a item.";
    revisao.push({ record, reason });
  }

  return {
    conferir,
    agregados,
    agregadosTotal: agregados.reduce((s, r) => s + Math.abs(r.amount), 0),
    baixar,
    revisao,
    revisaoTotal: revisao.reduce((s, i) => s + Math.abs(i.record.amount), 0)
  };
}

export type BatchGroupSummary = { id: BatchGroupId; label: string; count: number; total: number; reason: string };

export function batchPreparerGroups(p: BatchPreparer): BatchGroupSummary[] {
  // Um card só: pronto nos padrões é o mesmo conjunto que aguarda a
  // confirmação humana — dois cards com o mesmo número confundiam a mesa.
  return [
    {
      id: "prontos", label: "Prontos · aguardando confirmação",
      count: p.conferir.items.length + p.agregados.length + p.baixar.items.length,
      total: p.conferir.totalAmount + p.agregadosTotal + p.baixar.totalAmount,
      reason: `${p.conferir.items.length} conferência(s) de liquidado · ${p.agregados.length} agregado(s) reconhecível(is) · ${p.baixar.items.length} baixa(s)`
    },
    {
      id: "revisao", label: "Revisão humana",
      count: p.revisao.length, total: p.revisaoTotal,
      reason: "Fora do lote: parcial, divergência, duplicado, ambíguo ou sem título"
    }
  ];
}

export type BatchPreparerExecutors = {
  conferir: (plan: BatchMatchPlan) => Promise<BatchMatchResult[]>;
  baixar: (items: BatchMatchItem[]) => Promise<BatchMatchResult[]>;
  reconhecerAgregados: (records: FinancialRecord[]) => Promise<{ okIds: string[]; errors: string[] }>;
};

export type BatchPreparerHooks = {
  onStep?: (step: "conferencias" | "reconhecimentos" | "baixas", phase: "inicio" | "fim", errors: string[]) => void;
  waitIfPaused?: () => Promise<void>;
};

/** Uma confirmação, múltiplas operações; cada decisão grava individualmente. */
export async function runBatchPreparer(p: BatchPreparer, exec: BatchPreparerExecutors, hooks: BatchPreparerHooks = {}) {
  hooks.onStep?.("conferencias", "inicio", []);
  const conferir = await exec.conferir(p.conferir);
  hooks.onStep?.("conferencias", "fim", conferir.filter((r) => !r.ok).map((r) => r.error ?? "Falha na conferência."));
  let agregadosOk = 0; let agregadosErrors: string[] = [];
  if (p.agregados.length) {
    await hooks.waitIfPaused?.();
    hooks.onStep?.("reconhecimentos", "inicio", []);
    try {
      const recognized = await exec.reconhecerAgregados(p.agregados);
      agregadosOk = recognized.okIds.length;
      agregadosErrors = recognized.errors;
    } catch (error) {
      agregadosErrors = [error instanceof Error ? error.message : "Falha ao reconhecer agregados."];
    }
    hooks.onStep?.("reconhecimentos", "fim", agregadosErrors);
  }
  let baixar: BatchMatchResult[] = [];
  if (p.baixar.items.length) {
    await hooks.waitIfPaused?.();
    hooks.onStep?.("baixas", "inicio", []);
    try { baixar = await exec.baixar(p.baixar.items); }
    catch (error) {
      baixar = p.baixar.items.map((i) => ({ recordId: i.record.id, titleId: i.title.id, ok: false, error: error instanceof Error ? error.message : "Falha na baixa em lote." }));
    }
    hooks.onStep?.("baixas", "fim", baixar.filter((r) => !r.ok).map((r) => r.error ?? "Falha na baixa."));
  }
  return { conferir, baixar, agregadosOk, agregadosErrors };
}

export function batchPreparerSummary(p: BatchPreparer, r: Awaited<ReturnType<typeof runBatchPreparer>>): string {
  const parts: string[] = [];
  if (p.conferir.items.length) parts.push(`${r.conferir.filter((x) => x.ok).length}/${p.conferir.items.length} conferência(s) sem nova baixa`);
  if (p.baixar.items.length) parts.push(`${r.baixar.filter((x) => x.ok).length}/${p.baixar.items.length} baixa(s)`);
  if (p.agregados.length) parts.push(`${r.agregadosOk}/${p.agregados.length} agregado(s) reconhecido(s)${r.agregadosErrors.length ? ` — ${r.agregadosErrors.length} falha(s): ${r.agregadosErrors.slice(0, 3).join("; ")}` : ""}`);
  const failed = [...r.conferir, ...r.baixar].filter((x) => !x.ok);
  if (failed.length) parts.push(`${failed.length} falha(s): ${failed.slice(0, 3).map((f) => f.error).join("; ")}`);
  if (p.revisao.length) parts.push(`${p.revisao.length} em revisão humana, fora do lote`);
  return parts.join(" · ") + ".";
}
