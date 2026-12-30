"use client";
import { useMemo, useState } from "react";
import { FinancialRecord, formatCurrency } from "@/lib/finance";
import { DreDataStudioImport } from "@/app/components/finance/dre-data-studio-import";
import { partitionDreRecords, runDreEngine } from "@/lib/dre-engine";
import { generateDreExcel, downloadExcelFile } from "@/lib/export";
import { ExportMenu, type ExportFormat } from "@/app/components/finance/export-menu";
import { generateDreErpCsv, type ErpFormat } from "@/lib/erp-export";
import { CashFlowChart } from "@/app/components/ui/charts";
import { categoryLabel, countUncategorized } from "@/lib/category-label";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { RsbuildIcon } from "@/app/components/rsbuild-icons";

interface Props { records: FinancialRecord[]; organizationId: string; isLoading?: boolean; periodLabel?: string; embedded?: boolean }
type Totals = { incoming: number; outgoing: number; result: number; count: number };
const monthName = (key: string) => { const [y,m] = key.split("-"); return new Date(Number(y), Number(m)-1, 1).toLocaleDateString("pt-BR", {month:"long",year:"numeric"}); };

export function RelatoriosDreView({records,organizationId,isLoading=false,periodLabel="Período selecionado",embedded=false}:Props) {
 const [year,setYear]=useState("all");
 const [showCriteria,setShowCriteria]=useState(false);
 const [exportNotice,setExportNotice]=useState("");
 // OFX saldo snapshots are informational balances, not financial movements.
 const recordPartition=useMemo(()=>partitionDreRecords(records),[records]);
 const movementRecords=useMemo(()=>recordPartition.valid.filter(record=>{
  const description=record.description.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleUpperCase("pt-BR").replace(/\s+/g," ").trim();
  return !/\bSALDO (?:TOTAL )?DISPONIVEL DIA\b|\bSALDO (?:ANTERIOR|INICIAL|DE ABERTURA)\b/.test(description);
 }),[recordPartition]);
 const years=useMemo(()=>[...new Set(movementRecords.map(r=>r.date.slice(0,4)))].sort().reverse(),[movementRecords]);
 const rows=useMemo(()=>movementRecords.filter(r=>year==="all"||r.date.startsWith(year)),[movementRecords,year]);
 const dreEngine=useMemo(()=>runDreEngine(rows),[rows]);
 const totals=useMemo<Totals>(()=>rows.reduce((a,r)=>{if(r.direction==="entrada")a.incoming+=Math.abs(r.amount);else a.outgoing+=Math.abs(r.amount);a.count++;a.result=a.incoming-a.outgoing;return a;},{incoming:0,outgoing:0,result:0,count:0}),[rows]);
 const categories=useMemo(()=>{const map=new Map<string,{direction:string;category:string;amount:number;count:number}>();rows.forEach(r=>{const category=categoryLabel(r.category);const key=r.direction+"|"+category;const v=map.get(key)||{direction:r.direction,category,amount:0,count:0};v.amount+=Math.abs(r.amount);v.count++;map.set(key,v)});return [...map.values()].sort((a,b)=>b.amount-a.amount)},[rows]);
 const months=useMemo(()=>{const map=new Map<string,{incoming:number;outgoing:number;count:number}>();rows.forEach(r=>{const k=r.date.slice(0,7);const v=map.get(k)||{incoming:0,outgoing:0,count:0};if(r.direction==="entrada")v.incoming+=Math.abs(r.amount);else v.outgoing+=Math.abs(r.amount);v.count++;map.set(k,v)});return [...map.entries()].sort(([a],[b])=>a.localeCompare(b))},[rows]);
 const onExportFormat=async(format:ExportFormat,erpFormat?:ErpFormat)=>{
  if(!dreEngine.classifications.length)return;
  if(format==="excel"){
   const data=await generateDreExcel(dreEngine.classifications,"Resultado de Caixa",periodLabel);
   downloadExcelFile(data,`resultado-caixa-${periodLabel.replace(/\s+/g,"-")}.xlsx`);
  } else if(format==="csv"&&erpFormat){
   const csv=generateDreErpCsv(dreEngine.classifications,{format:erpFormat,organizationId,organizationName:"Resultado de Caixa",periodLabel});
   const blob=new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"});
   const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`resultado-${erpFormat}-${periodLabel.replace(/\s+/g,"-")}.csv`;a.click();URL.revokeObjectURL(url);
  } else if(format==="ofx"){
   setExportNotice("Exportação OFX está disponível apenas para movimentações financeiras.");
  }
 };
 return <>
 {!embedded&&<div className="page-heading dre-page-heading"><div><div className="eyebrow">DESEMPENHO FINANCEIRO</div><h1>Resultado de Caixa</h1><p>Entradas, saídas e evolução líquida do período.</p></div><ExportMenu target="dre" onExport={onExportFormat} disabled={!dreEngine.classifications.length} organizationId={organizationId}/></div>}
 {recordPartition.invalidCount>0&&<div className="quality-footnote dre-quality-note" role="alert"><RsbuildIcon name="alert" size={16} aria-hidden="true"/> {recordPartition.invalidCount} registro(s) inválido(s) fora dos cálculos.</div>}
 <div className="dre-toolbar">
  <span className="dre-scope-chip"><RsbuildIcon name="finance" size={15} aria-hidden="true"/> Base de caixa <span className="dre-dot" aria-hidden="true"/> {periodLabel}</span>
  <button type="button" className="text-button dre-criteria-toggle" onClick={()=>setShowCriteria(v=>!v)} aria-expanded={showCriteria} aria-controls="dre-criteria-note">{showCriteria?"Ocultar critérios":"? Critérios"}</button>
  {embedded&&<ExportMenu target="dre" onExport={onExportFormat} disabled={!dreEngine.classifications.length} organizationId={organizationId}/>}<label className="dre-period-control">Exercício<select className="filter-select" value={year} onChange={e=>setYear(e.target.value)} aria-label="Exercício do relatório"><option value="all">Todo o período</option>{years.map(y=><option key={y} value={y}>{y}</option>)}</select></label>
 </div>
 {showCriteria&&<p id="dre-criteria-note" className="dre-method-note">Consolida pela data bancária — não substitui a DRE contábil por competência nem a apuração fiscal. Transferências, empréstimos, aportes e estornos exigem identificação própria.</p>}
 {isLoading?<section className="panel"><div className="table-empty" role="status">Carregando movimentações…</div></section>:!rows.length?<section className="panel"><div className="table-empty"><strong>Sem movimentações no período.</strong><p>Importe extratos em Finanças para ver o resultado.</p></div></section>:<>
 {!embedded&&<section className="dre-kpi-grid" aria-label="Indicadores financeiros">
  <article className="dre-kpi dre-kpi--income"><span className="dre-kpi-label"><RsbuildIcon name="analytics" size={15} aria-hidden="true"/> Entradas</span><strong>{formatCurrency(totals.incoming)}</strong><small>{rows.filter(r=>r.direction==="entrada").length} lançamentos</small></article>
  <article className="dre-kpi dre-kpi--expense"><span className="dre-kpi-label"><RsbuildIcon name="finance" size={15} aria-hidden="true"/> Saídas</span><strong>{formatCurrency(totals.outgoing)}</strong><small>{rows.filter(r=>r.direction==="saída").length} lançamentos</small></article>
  <article className={`dre-kpi ${totals.result>=0?"dre-kpi--result-positive":"dre-kpi--result-negative"}`}><span className="dre-kpi-label"><RsbuildIcon name="reconciliation" size={15} aria-hidden="true"/> Resultado líquido</span><strong>{formatCurrency(totals.result)}</strong><small>Entradas menos saídas</small></article>
  <article className="dre-kpi dre-kpi--volume"><span className="dre-kpi-label"><RsbuildIcon name="document" size={15} aria-hidden="true"/> Movimentações</span><strong>{totals.count.toLocaleString("pt-BR")}</strong><small>{countUncategorized(rows)} não classificado(s)</small></article>
 </section>}
 <section className="panel dre-panel"><div className="panel-heading"><div><h2>Composição por categoria</h2></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th scope="col">Natureza</th><th scope="col">Categoria</th><th scope="col" className="dre-num">Registros</th><th scope="col" className="dre-num">Total</th></tr></thead><tbody>{categories.map(c=><tr key={c.direction+c.category}><td><span className={`dre-nature dre-nature--${c.direction==="entrada"?"income":"expense"}`}>{c.direction==="entrada"?"Entrada":"Saída"}</span></td><td>{c.category}</td><td className="dre-num">{c.count}</td><td className="dre-num">{formatCurrency(c.amount)}</td></tr>)}</tbody></table></div></section>
 <section className="panel dre-panel"><div className="panel-heading"><div><h2>Evolução mensal</h2></div><span className="dre-legend"><i className="dre-legend-income" aria-hidden="true"/> Entradas <i className="dre-legend-expense" aria-hidden="true"/> Saídas</span></div>
  <CashFlowChart label="Comparação mensal entre entradas e saídas" points={months.map(([m,v])=>({label:m,incoming:v.incoming,outgoing:v.outgoing}))} />
  <div className="table-wrap dre-month-table"><table className="data-table"><thead><tr><th scope="col">Mês</th><th scope="col" className="dre-num">Entradas</th><th scope="col" className="dre-num">Saídas</th><th scope="col" className="dre-num">Resultado</th><th scope="col" className="dre-num">Registros</th></tr></thead><tbody>{months.map(([m,v])=><tr key={m}><td className="dre-month-name">{monthName(m)}</td><td className="dre-num">{formatCurrency(v.incoming)}</td><td className="dre-num">{formatCurrency(v.outgoing)}</td><td className={`dre-num ${v.incoming-v.outgoing>=0?"positive":"negative"}`}>{formatCurrency(v.incoming-v.outgoing)}</td><td className="dre-num">{v.count}</td></tr>)}</tbody></table></div></section></>}
 <DreDataStudioImport />
 <ConfirmDialog open={Boolean(exportNotice)} title="Exportação indisponível" description={exportNotice} confirmLabel="Entendi" cancelLabel="" destructive={false} onConfirm={() => undefined} onClose={() => setExportNotice("")} />
 </>;
}
