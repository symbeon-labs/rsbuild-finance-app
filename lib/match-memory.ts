export function matchMemory(record:{amount:number;date:string;direction?:string}, title:{amount?:number;balance?:number;dueDate:string;customerName?:string;documentNumber?:string}): string {
  const days = Math.abs(Math.round((new Date(record.date).getTime()-new Date(title.dueDate).getTime())/86400000));
  const parts = ["valor exato", record.direction ? `direção ${record.direction}` : "mesma direção", `janela de ${days} dia(s)`];
  if (title.customerName) parts.push(`contraparte ${title.customerName}`);
  if (title.documentNumber) parts.push(`documento ${title.documentNumber}`);
  return `Por que o motor relacionou: ${parts.join(" · ")}`;
}
export function readyFirst<T extends {id:string}>(items:T[], readyIds:Set<string>): T[] {
  return [...items].sort((a,b)=>Number(readyIds.has(b.id))-Number(readyIds.has(a.id)));
}
