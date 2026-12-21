export function matchMemory(record:{amount:number;date:string;direction?:string}, title:{amount?:number;balance?:number;dueDate:string;customerName?:string;documentNumber?:string}): string {
  const days = Math.abs(Math.round((new Date(record.date).getTime()-new Date(title.dueDate).getTime())/86400000));
  const titleAmount = title.balance ?? title.amount ?? 0;
  const exact = Math.abs(Math.abs(record.amount) - Math.abs(titleAmount)) < 0.005;
  const diff = Math.abs(Math.abs(record.amount) - Math.abs(titleAmount));
  const parts = [exact ? "valor exato" : `valor divergente (diferença de R$ ${diff.toFixed(2).replace(".", ",")}) — parcial/aproximado, requer conferência`, record.direction ? `direção ${record.direction}` : "mesma direção", `janela de ${days} dia(s)`];
  if (title.customerName) parts.push(`contraparte ${title.customerName}`);
  if (title.documentNumber) parts.push(`documento ${title.documentNumber}`);
  return `Por que o motor relacionou: ${parts.join(" · ")}`;
}
export function readyFirst<T extends {id:string}>(items:T[], readyIds:Set<string>): T[] {
  return [...items].sort((a,b)=>Number(readyIds.has(b.id))-Number(readyIds.has(a.id)));
}

export function isExactMatch(recordAmount:number, titleAmount:number): boolean {
  return Math.abs(Math.abs(recordAmount)-Math.abs(titleAmount)) < 0.005;
}
