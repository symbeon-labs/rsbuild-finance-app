import { isExactAmount } from "./reconciliation-rule";
import { compositionLabel, compositionTotalMinor, explainInterest, hasSettlementComponents } from "./settlement-composition";
export type TitleAmountLike = {amount?:number;balance?:number;paidAmount?:number;status?:string;interest?:number;fine?:number;discount?:number};
/** Valor de comparação: título liquidado tem saldo 0 — compara pelo pago/original, nunca por 0. */
export function titleComparisonAmount(title: TitleAmountLike): number {
  if (title.status === "baixado") {
    // Composição da baixa (principal + juros + multa − desconto) é o valor
    // que o banco recebeu; sem componentes, o pago registrado.
    if (hasSettlementComponents(title)) {
      return compositionTotalMinor({
        principal: title.amount ?? 0, interest: title.interest ?? 0,
        fine: title.fine ?? 0, discount: title.discount ?? 0,
      }) / 100;
    }
    return (title.paidAmount && title.paidAmount > 0) ? title.paidAmount : (title.amount ?? 0);
  }
  return title.balance ?? title.amount ?? 0;
}
export function matchMemory(record:{amount:number;date:string;direction?:string}, title:TitleAmountLike & {dueDate:string;customerName?:string;documentNumber?:string}): string {
  const days = Math.abs(Math.round((new Date(record.date).getTime()-new Date(title.dueDate).getTime())/86400000));
  const titleAmount = titleComparisonAmount(title);
  const exact = isExactAmount(record.amount, titleAmount);
  const diff = Math.abs(Math.abs(record.amount) - Math.abs(titleAmount));
  const explanation = explainInterest({
    bankAmount: record.amount,
    principal: title.status === "baixado" ? (title.amount ?? titleAmount) : titleAmount,
    settled: title.status === "baixado",
    dueDate: title.dueDate, recordDate: record.date,
    interest: title.interest, fine: title.fine, discount: title.discount,
  });
  const valuePart = explanation.kind === "omie"
    ? `exato com juros: ${compositionLabel({ principal: title.amount ?? 0, interest: explanation.interest, fine: explanation.fine, discount: explanation.discount, source: "omie" })}`
    : explanation.kind === "presumed" && exact === false
      ? `diferença explicada como ${compositionLabel({ principal: titleAmount, interest: explanation.interest, source: "presumed" })}`
      : exact ? "valor exato" : `valor divergente (diferença de R$ ${diff.toFixed(2).replace(".", ",")}) — parcial/aproximado, requer conferência`;
  const parts = [valuePart, record.direction ? `direção ${record.direction}` : "mesma direção", `janela de ${days} dia(s)`];
  if (title.customerName) parts.push(`contraparte ${title.customerName}`);
  if (title.documentNumber) parts.push(`documento ${title.documentNumber}`);
  return `Por que o motor relacionou: ${parts.join(" · ")}`;
}
export function readyFirst<T extends {id:string}>(items:T[], readyIds:Set<string>): T[] {
  return [...items].sort((a,b)=>Number(readyIds.has(b.id))-Number(readyIds.has(a.id)));
}

export function isExactMatch(recordAmount:number, titleAmount:number): boolean {
  return isExactAmount(recordAmount, titleAmount);
}
