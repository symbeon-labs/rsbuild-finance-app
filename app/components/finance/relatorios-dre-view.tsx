"use client";
import { useMemo, useState } from "react";
import { FinancialRecord, formatCurrency } from "@/lib/finance";
import { DreDataStudioImport } from "@/app/components/finance/dre-data-studio-import";
import { partitionDreRecords, runDreEngine } from "@/lib/dre-engine";
import { generateDreExcel, downloadExcelFile } from "@/lib/export";
import { ExportMenu, type ExportFormat } from "@/app/components/finance/export-menu";
import { generateDreErpCsv, type ErpFormat } from "@/lib/erp-export";
import { CashFlowChart } from "@/app/components/ui/charts";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";

interface Props { records: FinancialRecord[]; organizationId: string; isLoading?: boolean; periodLabel?: string }
type Totals = { incoming: number; outgoing: number; result: number; count: number };
const monthName = (key: string) => { const [y,m] = key.split("-"); return new Date(Number(y), Number(m)-1, 1).toLocaleDateString("pt-BR", {month:"long",year:"numeric"}); };

export function RelatoriosDreView({records,organizationId,isLoading=false,periodLabel="Período selecionado"}:Props) {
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
 const categories=useMemo(()=>{const map=new Map<string,{direction:string;category:string;amount:number;count:number}>();rows.forEach(r=>{const category=r.category?.trim()||"Não classificado";const key=r.direction+"|"+category;const v=map.get(key)||{direction:r.direction,category,amount:0,count:0};v.amount+=Math.abs(r.amount);v.count++;map.set(key,v)});return [...map.values()].sort((a,b)=>b.amount-a.amount)},[rows]);
 const months=useMemo(()=>{const map=new Map<string,{incoming:number;outgoing:number;count:number}>();rows.forEach(r=>{const k=r.date.slice(0,7);const v=map.get(k)||{incoming:0,outgoing:0,count:0};if(r.direction==="entrada")v.incoming+=Math.abs(r.amount);else v.outgoing+=Math.abs(r.amount);v.count++;map.set(k,v)});return [...map.entries()].sort(([a],[b])=>a.localeCompare(b))},[rows]);
 const onExportFormat=(format:ExportFormat,erpFormat?:ErpFormat)=>{
  if(!dreEngine.classifications.length)return;
  if(format==="excel"){
   const data=generateDreExcel(dreEngine.classifications,"Resultado de Caixa",periodLabel);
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
 <div className="page-heading dre-page-heading"><div><div className="eyebrow">DESEMPENHO FINANCEIRO</div><h1>Resultado de Caixa</h1><p>Entradas, saídas e evolução líquida do período.</p></div><ExportMenu target="dre" onExport={onExportFormat} disabled={!dreEngine.classifications.length} organizationId={organizationId}/></div>
 {recordPartition.invalidCount>0&&<div className="quality-footnote" role="alert" style={{marginBottom:14}}>Atenção: {recordPartition.invalidCount} registro(s) com dados inválidos foram isolados dos cálculos.</div>}
 <section className="panel dre-criteria"><div className="panel-heading"><div><span className="dre-section-kicker">ESCOPO DO RELATÓRIO</span><p style={{margin:"4px 0 0",display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}><span>Base de caixa <span className="dre-dot"/> {periodLabel}</span><button type="button" className="text-button" onClick={()=>setShowCriteria(v=>!v)} aria-expanded={showCriteria} style={{fontSize:12}}>{showCriteria?"Ocultar critérios":"? Critérios"}</button></p></div><label className="dre-period-control">Exercício<select className="filter-select" value={year} onChange={e=>setYear(e.target.value)}><option value="all">Todo o período</option>{years.map(y=><option key={y} value={y}>{y}</option>)}</select></label></div>{showCriteria&&<p className="dre-method-note">Este demonstrativo consolida movimentações pela data bancária. Não substitui a DRE contábil por competência nem a apuração fiscal. Transferências, empréstimos, aportes e estornos exigem identificação própria antes de serem considerados receita ou despesa.</p>}</section>
 {isLoading?<section className="panel"><div className="table-empty">Carregando movimentações financeiras…</div></section>:!rows.length?<section className="panel"><div className="table-empty"><strong>Sem movimentações financeiras para consolidar.</strong><p>Importe extratos no módulo Finanças para visualizar os resultados.</p></div></section>:<>
 <section className="dre-kpi-grid" aria-label="Indicadores financeiros">
  <article className="dre-kpi dre-kpi--income"><span className="dre-kpi-label">Entradas</span><strong>{formatCurrency(totals.incoming)}</strong><small>{rows.filter(r=>r.direction==="entrada").length} lançamentos</small></article>
  <article className="dre-kpi dre-kpi--expense"><span className="dre-kpi-label">Saídas</span><strong>{formatCurrency(totals.outgoing)}</strong><small>{rows.filter(r=>r.direction==="saída").length} lançamentos</small></article>
  <article className={`dre-kpi ${totals.result>=0?"dre-kpi--result-positive":"dre-kpi--result-negative"}`}><span className="dre-kpi-label">Resultado líquido</span><strong>{formatCurrency(totals.result)}</strong><small>Entradas menos saídas</small></article>
  <article className="dre-kpi dre-kpi--volume"><span className="dre-kpi-label">Movimentações</span><strong>{totals.count.toLocaleString("pt-BR")}</strong><small>{rows.filter(r=>!r.category?.trim()).length} sem categoria de origem</small></article>
 </section>
 <section className="panel" style={{marginTop:18}}><div className="panel-heading"><div><h2>Composição por categoria</h2></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Natureza</th><th>Categoria</th><th>Registros</th><th style={{textAlign:"right"}}>Total</th></tr></thead><tbody>{categories.map(c=><tr key={c.direction+c.category}><td>{c.direction==="entrada"?"Entrada":"Saída"}</td><td>{c.category}</td><td>{c.count}</td><td style={{textAlign:"right"}}>{formatCurrency(c.amount)}</td></tr>)}</tbody></table></div></section>
 <section className="panel dre-panel" style={{marginTop:18}}><div className="panel-heading"><div><span className="dre-section-kicker">TENDÊNCIA</span><h2>Evolução mensal</h2></div><span className="dre-legend"><i className="dre-legend-income"/> Entradas <i className="dre-legend-expense"/> Saídas</span></div>
  <CashFlowChart label="Comparação mensal entre entradas e saídas" points={months.map(([m,v])=>({label:m,incoming:v.incoming,outgoing:v.outgoing}))} />
  <div className="table-wrap dre-month-table"><table className="data-table"><thead><tr><th>Mês</th><th style={{textAlign:"right"}}>Entradas</th><th style={{textAlign:"right"}}>Saídas</th><th style={{textAlign:"right"}}>Resultado</th><th>Registros</th></tr></thead><tbody>{months.map(([m,v])=><tr key={m}><td style={{textTransform:"capitalize"}}>{monthName(m)}</td><td style={{textAlign:"right"}}>{formatCurrency(v.incoming)}</td><td style={{textAlign:"right"}}>{formatCurrency(v.outgoing)}</td><td className={v.incoming-v.outgoing>=0?"positive":"negative"} style={{textAlign:"right"}}>{formatCurrency(v.incoming-v.outgoing)}</td><td>{v.count}</td></tr>)}</tbody></table></div></section></>}
 <DreDataStudioImport />
 <ConfirmDialog open={Boolean(exportNotice)} title="Exportação indisponível" description={exportNotice} confirmLabel="Entendi" cancelLabel="" destructive={false} onConfirm={() => undefined} onClose={() => setExportNotice("")} />
 </>;
}
