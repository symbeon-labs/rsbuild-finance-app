"use client";
import { useEffect, useMemo, useState } from "react";
import { FinancialRecord, formatCurrency } from "@/lib/finance";
import { DreSourceStructure } from "@/app/components/finance/dre-source-structure";
import { DreDataStudioImport } from "@/app/components/finance/dre-data-studio-import";
import { DRE_ACCOUNTS, partitionDreRecords, runDreEngine, type DreOverride, type DreUnit } from "@/lib/dre-engine";
import { generateDreExcel, downloadExcelFile } from "@/lib/export";
import { ExportMenu, type ExportFormat } from "@/app/components/finance/export-menu";
import { generateDreErpCsv, type ErpFormat } from "@/lib/erp-export";
import { GuideBalloon } from "@/app/components/guide/guide-balloon";
import { getGuide } from "@/lib/guides";
import { CashFlowChart } from "@/app/components/ui/charts";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { formatDatePtBr } from "@/lib/date-format";

interface Props { records: FinancialRecord[]; organizationId: string; isLoading?: boolean; periodLabel?: string }
type Totals = { incoming: number; outgoing: number; result: number; count: number };
const money = (n: number) => n.toFixed(2).replace(".", ",");
const monthName = (key: string) => { const [y,m] = key.split("-"); return new Date(Number(y), Number(m)-1, 1).toLocaleDateString("pt-BR", {month:"long",year:"numeric"}); };
function exportCsv(rows: string[][]) {
 const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g,'""')}"`).join(";")).join("\r\n");
 const blob = new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"});
 const url=URL.createObjectURL(blob); const a=document.createElement("a"); a.href=url; a.download="dre-gerencial-base-caixa.csv"; a.click(); URL.revokeObjectURL(url);
}
type SavedClassification = { financial_record_id: string; account_code: string; allocations: Array<{unit:DreUnit;amountMinor:number}>; reason: string; status: string; source: string };
type ReviewDraft = { accountCode: string; unit: string; reason: string };
export function RelatoriosDreView({records,organizationId,isLoading=false,periodLabel="Período selecionado"}:Props) {
 const [saved,setSaved]=useState<Record<string,SavedClassification>>({});
 const [drafts,setDrafts]=useState<Record<string,ReviewDraft>>({});
 const [saving,setSaving]=useState<string|null>(null);
 const [saveError,setSaveError]=useState<string|null>(null);
 const [saveSuccess,setSaveSuccess]=useState<string|null>(null);
 const [selectedReview,setSelectedReview]=useState<string[]>([]);
 useEffect(()=>{
  let active=true;
  fetch("/api/dre-classifications?organizationId="+encodeURIComponent(organizationId),{cache:"no-store"})
   .then(async response=>{if(!response.ok)throw new Error("Não foi possível carregar as classificações salvas.");return response.json();})
   .then(payload=>{if(!active)return;const next:Record<string,SavedClassification>={};for(const item of payload.classifications??[])next[item.financial_record_id]=item;setSaved(next);})
   .catch(()=>{if(active)setSaveError("Não foi possível carregar o histórico de classificações.");});
  return ()=>{active=false;};
 },[organizationId]);
 const overrides=useMemo(()=>{
  const result:Record<string,DreOverride>={};
  for(const [recordId,item] of Object.entries(saved)){
   if(item.source!=="manual"||!["overridden","excluded"].includes(item.status))continue;
   result[recordId]={accountCode:item.account_code,unit:item.allocations?.length===1?item.allocations[0].unit:undefined,reason:item.reason};
  }
  return result;
 },[saved]);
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
 const dreEngine=useMemo(()=>runDreEngine(rows,overrides),[rows,overrides]);
 const reviewItems=useMemo(()=>dreEngine.classifications.filter(item=>item.status==="review").slice(0,30),[dreEngine]);
 const selectedVisibleCount=reviewItems.filter(item=>selectedReview.includes(item.recordId)).length;
 const allVisibleSelected=reviewItems.length>0&&selectedVisibleCount===reviewItems.length;
 const totals=useMemo<Totals>(()=>rows.reduce((a,r)=>{if(r.direction==="entrada")a.incoming+=Math.abs(r.amount);else a.outgoing+=Math.abs(r.amount);a.count++;a.result=a.incoming-a.outgoing;return a;},{incoming:0,outgoing:0,result:0,count:0}),[rows]);
 const categories=useMemo(()=>{const map=new Map<string,{direction:string;category:string;amount:number;count:number}>();rows.forEach(r=>{const category=r.category?.trim()||"Não classificado";const key=r.direction+"|"+category;const v=map.get(key)||{direction:r.direction,category,amount:0,count:0};v.amount+=Math.abs(r.amount);v.count++;map.set(key,v)});return [...map.values()].sort((a,b)=>b.amount-a.amount)},[rows]);
 const months=useMemo(()=>{const map=new Map<string,{incoming:number;outgoing:number;count:number}>();rows.forEach(r=>{const k=r.date.slice(0,7);const v=map.get(k)||{incoming:0,outgoing:0,count:0};if(r.direction==="entrada")v.incoming+=Math.abs(r.amount);else v.outgoing+=Math.abs(r.amount);v.count++;map.set(k,v)});return [...map.entries()].sort(([a],[b])=>a.localeCompare(b))},[rows]);
 const onExport=()=>exportCsv([["Natureza","Categoria","Registros","Valor BRL"],...categories.map(c=>[c.direction==="entrada"?"Entrada":"Saída",c.category,String(c.count),money(c.amount)]),[],["Resumo","Valor BRL"],["Entradas",money(totals.incoming)],["Saídas",money(totals.outgoing)],["Resultado líquido de caixa",money(totals.result)],[],["Mês","Entradas","Saídas","Resultado","Registros"],...months.map(([m,v])=>[m,money(v.incoming),money(v.outgoing),money(v.incoming-v.outgoing),String(v.count)])]);
 const onExportFormat=(format:ExportFormat,erpFormat?:ErpFormat)=>{
  if(!dreEngine.classifications.length)return;
  
  if(format==="excel"){
   const data=generateDreExcel(dreEngine.classifications,"DRE Gerencial",periodLabel);
   downloadExcelFile(data,`dre-gerencial-${periodLabel.replace(/\s+/g,'-')}.xlsx`);
  } else if(format==="csv"&&erpFormat){
   const csv=generateDreErpCsv(dreEngine.classifications,{format:erpFormat,organizationId,organizationName:"DRE Gerencial",periodLabel});
   const blob=new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"});
   const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`dre-${erpFormat}-${periodLabel.replace(/\s+/g,'-')}.csv`;a.click();URL.revokeObjectURL(url);
  } else if(format==="ofx"){
   // OFX não se aplica para DRE, apenas para movimentações
   setExportNotice("Exportação OFX está disponível apenas para movimentações financeiras.");
  }
 };
 return <>
 <div className="page-heading dre-page-heading"><div><div className="eyebrow">DESEMPENHO FINANCEIRO</div><h1>DRE gerencial</h1><p>Resultado de caixa e qualidade da classificação.</p></div><ExportMenu target="dre" onExport={onExportFormat} disabled={!dreEngine.classifications.length} organizationId={organizationId}/></div>
 {recordPartition.invalidCount>0&&<div className="quality-footnote" role="alert" style={{marginBottom:14}}>Atenção: {recordPartition.invalidCount} registro(s) com data, valor, natureza ou identificador inválido foram isolados e não entraram nos cálculos da DRE. Revise a origem desses lançamentos antes de utilizá-los no fechamento.</div>}
 <section className="panel dre-criteria"><div className="panel-heading"><div><span className="dre-section-kicker">ESCOPO DO RELATÓRIO</span><p style={{margin:"4px 0 0",display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}><span>Base de caixa <span className="dre-dot"/> {periodLabel}</span><button type="button" className="text-button" onClick={()=>setShowCriteria(v=>!v)} aria-expanded={showCriteria} style={{fontSize:12}}>{showCriteria?"Ocultar critérios":"? Critérios"}</button></p></div><label className="dre-period-control">Exercício<select className="filter-select" value={year} onChange={e=>setYear(e.target.value)}><option value="all">Todo o período</option>{years.map(y=><option key={y} value={y}>{y}</option>)}</select></label></div>{showCriteria&&<p className="dre-method-note">Este demonstrativo consolida movimentações pela data bancária. Não substitui a DRE contábil por competência nem a apuração fiscal. Transferências, empréstimos, aportes e estornos exigem identificação e tratamento próprio antes de serem considerados receita ou despesa.</p>}</section>
 <DreDataStudioImport />
 {isLoading?<section className="panel"><div className="table-empty">Carregando movimentações financeiras…</div></section>:!rows.length?<section className="panel"><div className="table-empty"><strong>Sem movimentações financeiras para consolidar.</strong><p>Importe e valide extratos neste ambiente QA. Nenhum valor será inventado ou preenchido por dados sintéticos.</p></div></section>:<>
 <section className="dre-kpi-grid" aria-label="Indicadores financeiros">
  <article className="dre-kpi dre-kpi--income"><span className="dre-kpi-label">Entradas financeiras</span><strong>{formatCurrency(totals.incoming)}</strong><small>{rows.filter(r=>r.direction==="entrada").length} lançamentos no período</small></article>
  <article className="dre-kpi dre-kpi--expense"><span className="dre-kpi-label">Saídas financeiras</span><strong>{formatCurrency(totals.outgoing)}</strong><small>{rows.filter(r=>r.direction==="saída").length} lançamentos no período</small></article>
  <article className={`dre-kpi ${totals.result>=0?"dre-kpi--result-positive":"dre-kpi--result-negative"}`}><span className="dre-kpi-label">Resultado líquido de caixa</span><strong>{formatCurrency(totals.result)}</strong><small>Entradas menos saídas</small></article>
  <article className="dre-kpi dre-kpi--volume"><span className="dre-kpi-label">Movimentações consideradas</span><strong>{totals.count.toLocaleString("pt-BR")}</strong><small>{rows.filter(r=>!r.category?.trim()).length} sem categoria de origem</small></article>
 </section>
 <section className="panel" style={{marginTop:18}}><div className="panel-heading"><div><h2>Composição por classificação</h2><p>Categoria recebida na origem; sem reclassificação automática</p></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Natureza</th><th>Categoria</th><th>Registros</th><th style={{textAlign:"right"}}>Total</th></tr></thead><tbody>{categories.map(c=><tr key={c.direction+c.category}><td>{c.direction==="entrada"?"Entrada":"Saída"}</td><td>{c.category}</td><td>{c.count}</td><td style={{textAlign:"right"}}>{formatCurrency(c.amount)}</td></tr>)}</tbody></table></div></section>
 <section className="panel dre-panel" style={{marginTop:18}}><div className="panel-heading"><div><span className="dre-section-kicker">TENDÊNCIA</span><h2>Evolução mensal</h2><p>Entradas e saídas pela data de movimentação</p></div><span className="dre-legend"><i className="dre-legend-income"/> Entradas <i className="dre-legend-expense"/> Saídas</span></div>
  <CashFlowChart label="Comparação mensal entre entradas e saídas" points={months.map(([m,v])=>({label:m,incoming:v.incoming,outgoing:v.outgoing}))} />
  <div className="table-wrap dre-month-table"><table className="data-table"><thead><tr><th>Mês</th><th style={{textAlign:"right"}}>Entradas</th><th style={{textAlign:"right"}}>Saídas</th><th style={{textAlign:"right"}}>Resultado</th><th>Registros</th></tr></thead><tbody>{months.map(([m,v])=><tr key={m}><td style={{textTransform:"capitalize"}}>{monthName(m)}</td><td style={{textAlign:"right"}}>{formatCurrency(v.incoming)}</td><td style={{textAlign:"right"}}>{formatCurrency(v.outgoing)}</td><td className={v.incoming-v.outgoing>=0?"positive":"negative"} style={{textAlign:"right"}}>{formatCurrency(v.incoming-v.outgoing)}</td><td>{v.count}</td></tr>)}</tbody></table></div></section></>}
 <section className="panel" style={{marginTop:18}}>
  <div className="panel-heading dre-governance-heading"><div><span className="dre-section-kicker">GOVERNANÇA DOS LANÇAMENTOS</span><h2>Classificação gerencial</h2><p>Estados do motor de classificação — independentes da categoria recebida na origem.</p></div><span className="status-badge dre-governance-pending">{dreEngine.summary.review.toLocaleString("pt-BR")} pendentes</span></div>
  <div className="metric-grid dre-governance-grid">
   <div className="metric-card dre-governance-card"><span>Classificações aprováveis</span><strong>{dreEngine.summary.classified}</strong><small>Com unidade/rateio definido</small></div>
   <div className="metric-card dre-governance-card"><span>Em revisão humana</span><strong>{dreEngine.summary.review}</strong><small>Não entram na DRE</small></div>
   <div className="metric-card dre-governance-card"><span>Fora da DRE</span><strong>{dreEngine.summary.excluded}</strong><small>Transferências e estornos</small></div>
   <div className="metric-card dre-governance-card"><span>Tratamentos especiais</span><strong>{dreEngine.summary.financing+dreEngine.summary.balanceSheet+dreEngine.summary.equity+dreEngine.summary.receivable}</strong><small>Financiamento, ativo, sócios e recebíveis</small></div>
  </div>
  <div className="quality-footnote" style={{marginTop:12}}>A sugestão automática não equivale a lançamento contábil aprovado. Só entram na prévia da DRE as classificações com regra e alocação de unidade documentadas. Categorias sem rateio de origem permanecem pendentes; o motor não inventa percentuais.</div>
  {dreEngine.pnl.length>0&&<><h3 style={{marginTop:18}}>Prévia por rubrica e unidade</h3><div className="table-wrap dre-breakdown-wrap"><table className="data-table dre-breakdown-table"><thead><tr><th>Unidade</th><th>Grupo</th><th>Rubrica</th><th>Registros</th><th style={{textAlign:"right"}}>Valor</th></tr></thead><tbody>
   {dreEngine.pnl.map((item)=><tr key={item.account.code+item.unit}><td>{item.unit}</td><td>{item.account.group}</td><td>{item.account.label}</td><td>{item.count}</td><td style={{textAlign:"right"}}>{formatCurrency(item.amountMinor/100)}</td></tr>)}
  </tbody></table></div></>}
  {saveError&&<div className="quality-footnote dre-feedback dre-feedback--error" role="alert">{saveError}</div>}
  {saveSuccess&&<div className="quality-footnote dre-feedback dre-feedback--success" role="status">{saveSuccess}</div>}
  <div className="quality-footnote" style={{marginTop:10}}>Classificações manuais ficam vinculadas ao lançamento, ao usuário autenticado e à versão da regra. Cada alteração gera um evento histórico; o histórico não é editável pela interface.</div>
  {dreEngine.summary.review>0&&<><div className="dre-review-heading"><div><h3>Fila de revisão</h3><p>Primeiros 30 registros pendentes · revise rubrica, unidade e justificativa antes de aprovar</p></div><span>{dreEngine.summary.review.toLocaleString("pt-BR")} pendentes</span></div><div className="dre-review-toolbar"><label className="dre-select-visible"><input type="checkbox" checked={allVisibleSelected} onChange={e=>setSelectedReview(e.target.checked?reviewItems.map(i=>i.recordId):selectedReview.filter(id=>!reviewItems.some(i=>i.recordId===id)))} aria-label="Selecionar todos os registros visíveis"/> Selecionar os {reviewItems.length} exibidos</label><div className="dre-review-selection"><strong aria-live="polite">{selectedVisibleCount} de {reviewItems.length}</strong><span>visíveis selecionados</span>{selectedReview.length>0&&<button type="button" className="text-button" onClick={()=>setSelectedReview([])}>Limpar seleção</button>}</div></div><div className="table-wrap dre-review-table-wrap"><table className="data-table"><thead><tr><th></th><th>Data</th><th>Descrição</th><th>Natureza</th><th style={{textAlign:"right"}}>Valor</th><th>Origem</th><th>Rubrica</th><th>Unidade</th><th>Justificativa</th><th>Ação</th></tr></thead><tbody>
   {reviewItems.map(item=>{const record=rows.find(r=>r.id===item.recordId);const draft=drafts[item.recordId]??{accountCode:item.account?.code??"",unit:"",reason:"Classificação revisada por responsável financeiro."};return <tr key={item.recordId}>
    <td><input type="checkbox" aria-label={`Selecionar ${record?.description??item.recordId}`} checked={selectedReview.includes(item.recordId)} onChange={e=>setSelectedReview(v=>e.target.checked?[...v,item.recordId]:v.filter(id=>id!==item.recordId))}/></td><td>{formatDatePtBr(record?.date)}</td><td>{record?.description??item.recordId}<small style={{display:"block"}}>{item.reason}</small></td><td><span className={`dre-review-direction ${record?.direction==="entrada"?"dre-review-direction--incoming":"dre-review-direction--outgoing"}`}>{record?.direction==="entrada"?"Entrada":"Saída"}</span></td><td style={{textAlign:"right",fontWeight:750,fontVariantNumeric:"tabular-nums"}}>{record?formatCurrency(Math.abs(record.amount)):"—"}</td><td>{record?.bankName??record?.source??"—"}</td>
    <td><select className="filter-select" value={draft.accountCode} onChange={e=>setDrafts(v=>({...v,[item.recordId]:{...draft,accountCode:e.target.value}}))}><option value="">Selecione</option>{DRE_ACCOUNTS.map(account=><option key={account.code} value={account.code}>{account.label}</option>)}</select></td>
    <td><select className="filter-select" value={draft.unit} onChange={e=>setDrafts(v=>({...v,[item.recordId]:{...draft,unit:e.target.value}}))}><option value="">Rateio documentado</option><option value="ALS/CSN">ALS/CSN</option><option value="P&L">P&L</option><option value="RRT">RRT</option></select></td>
    <td><input className="filter-select" style={{minWidth:190}} value={draft.reason} maxLength={2000} onChange={e=>setDrafts(v=>({...v,[item.recordId]:{...draft,reason:e.target.value}}))} aria-label="Justificativa da classificação"/></td>
    <td><button className="secondary-button" disabled={saving===item.recordId||!draft.accountCode||!draft.reason.trim()} aria-busy={saving===item.recordId} onClick={async()=>{setSaving(item.recordId);setSaveError(null);setSaveSuccess(null);try{const response=await fetch("/api/dre-classifications",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({organizationId,recordId:item.recordId,accountCode:draft.accountCode,unit:draft.unit||undefined,reason:draft.reason})});const payload=await response.json();if(!response.ok)throw new Error(payload.error??"Falha ao salvar.");setSaved(v=>({...v,[item.recordId]:{financial_record_id:item.recordId,account_code:payload.classification.accountCode,allocations:payload.classification.allocations,reason:draft.reason,status:payload.classification.status,source:"manual"}}));setSelectedReview(v=>v.filter(id=>id!==item.recordId));setSaveSuccess("Classificação salva e registrada no histórico.");}catch(error){setSaveError(error instanceof Error?error.message:"Falha ao salvar classificação.");}finally{setSaving(null);}}}>{saving===item.recordId?"Salvando…":"Aprovar classificação"}</button></td>
   </tr>})}
  </tbody></table></div></>}
  {dreEngine.summary.review===0&&<div className="table-empty" style={{marginTop:18}}>Nenhuma classificação pendente de revisão neste período.</div>}
 </section>
 <DreSourceStructure />
 
 {/* Guide Balloon */}
 {getGuide("dre") && (
  <GuideBalloon
   guideId="dre"
   steps={getGuide("dre")!.steps}
  />
 )}
 <ConfirmDialog open={Boolean(exportNotice)} title="Exportação indisponível" description={exportNotice} confirmLabel="Entendi" cancelLabel="" destructive={false} onConfirm={() => undefined} onClose={() => setExportNotice("")} />
 </>;
}