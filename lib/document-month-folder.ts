// Pasta do mês é derivada da competência dos documentos arquivados:
// extrato de mês ainda sem pasta cria a pasta ao arquivar (mês › banco),
// sem cadastro prévio. Mês apagado manualmente volta a aparecer quando um
// extrato novo dele é arquivado — apagar esconde, não bloqueia o arquivo.
export type MonthFolderState = { extraFolders: string[]; deletedFolders: string[] };

export function ensureMonthFolder(state: MonthFolderState, month: string): MonthFolderState & { created: boolean } {
  const created = !state.extraFolders.includes(month);
  return {
    extraFolders: created ? [...state.extraFolders, month] : state.extraFolders,
    deletedFolders: state.deletedFolders.filter(m => m !== month),
    created
  };
}

export function visibleDocumentMonths(
  competences: Array<string | null | undefined>,
  state: MonthFolderState
): string[] {
  const months = competences
    .map(c => c?.slice(0, 7))
    .filter((m): m is string => Boolean(m && /^\d{4}-\d{2}$/.test(m)));
  return Array.from(new Set([...state.extraFolders, ...months]))
    .filter(m => !state.deletedFolders.includes(m))
    .sort()
    .reverse();
}

// Competência do extrato é o mês com mais movimentos (empate: o mais
// recente), não o primeiro lançamento: extrato de dezembro com um lançamento
// de 30/11 arquiva em dezembro, não em novembro.
export function statementCompetence(dates: string[]): string | undefined {
  const counts = new Map<string, number>();
  for (const date of dates) {
    const month = date.slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(month)) counts.set(month, (counts.get(month) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]?.[0];
}
