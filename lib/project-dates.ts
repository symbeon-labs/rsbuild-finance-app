/**
 * Datas de projeto/sprint: validação pura compartilhada entre API e testes.
 * Janela válida = datas ISO reais (calendário) e fim >= início quando ambos
 * presentes. Null limpa a data; ausência do campo não altera nada.
 */
export type DateFieldParse =
  | { present: false }
  | { present: true; valid: true; value: string | null }
  | { present: true; valid: false };

export function isIsoCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function parseDateField(value: unknown): DateFieldParse {
  if (typeof value === "undefined") return { present: false };
  if (value === null || value === "") return { present: true, valid: true, value: null };
  if (isIsoCalendarDate(value)) return { present: true, valid: true, value };
  return { present: true, valid: false };
}

export function isValidDateWindow(start: string | null, end: string | null): boolean {
  if (start !== null && !isIsoCalendarDate(start)) return false;
  if (end !== null && !isIsoCalendarDate(end)) return false;
  return !(start && end && end < start);
}

/** Motivo do replanejamento: obrigatório, curto e legível na auditoria. */
export function parseReplanReason(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const reason = value.trim();
  return reason.length >= 3 && reason.length <= 500 ? reason : null;
}
