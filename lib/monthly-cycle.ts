import type { PeriodFilterState } from "./finance";

/**
 * Ciclo Mensal como dimensão transversal (PR #266): o período escolhido no
 * topo atravessa Entradas → Conciliar → Fechamento. Ele recorta consultas
 * (Caixa, Lançamentos, lote, documentos do Fechamento), mas nunca limita a
 * ingestão nem esconde pendentes da mesa de conciliação — importar e
 * conciliar continuam vendo o histórico inteiro.
 *
 * Esta função traduz o período do shell para a competência mensal
 * (`YYYY-MM`) quando o recorte é exatamente um mês. Períodos mais largos
 * (todo o histórico, 30/90/365 dias, ano, personalizado multi-mês) não têm
 * uma competência única e devolvem `null` — o Fechamento mostra todos os
 * documentos em vez de fingir um mês.
 */
export function competenceFromPeriod(
  filter: PeriodFilterState,
  referenceDate: Date = new Date()
): string | null {
  const competence = (year: number, monthIndex: number) =>
    `${year}-${String(monthIndex + 1).padStart(2, "0")}`;

  if (filter.option === "current_month") {
    return competence(referenceDate.getFullYear(), referenceDate.getMonth());
  }
  if (filter.option === "last_month") {
    const last = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - 1, 1);
    return competence(last.getFullYear(), last.getMonth());
  }
  if (filter.option === "custom") {
    const start = filter.startDate?.trim() ?? "";
    const end = filter.endDate?.trim() ?? "";
    const monthOf = (iso: string) => (/^20\d{2}-(0[1-9]|1[0-2])-\d{2}$/.test(iso) ? iso.slice(0, 7) : null);
    const startMonth = monthOf(start);
    const endMonth = monthOf(end);
    if (startMonth && endMonth && startMonth === endMonth) return startMonth;
    // Só uma ponta preenchida e dentro de um mês: a competência é esse mês.
    if (startMonth && !end) return startMonth;
    if (endMonth && !start) return endMonth;
    return null;
  }
  return null;
}
