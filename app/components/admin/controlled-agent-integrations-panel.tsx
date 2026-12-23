"use client";
import { useCallback, useEffect, useState } from "react";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { CATALOG_STATUS_LABEL, deriveCatalogStatus } from "@/lib/agent-layer";
type Item={id:string;name:string;description:string|null;intelligence_type:"agent"|"llm"|"decision_engine";provider:string;model:string|null;runtime:string|null;credential_hint:string|null;status:string};
type Assignment={intelligence_id:string;organization_id:string;status:string};
type Credential={organizationId:string;provider:string;status:string};
const labels={agent:"Agente treinado",llm:"Modelo LLM",decision_engine:"Motor de decisão"};
const providers=[["jev","JEV / TypeSafe"],["groq","Groq"],["openai","OpenAI"],["anthropic","Anthropic"],["google","Google Gemini"],["xai","xAI"],["local","Modelo local"],["custom","Endpoint próprio"],["internal","Componente interno"],["mcp","Servidor MCP"]];
const providerDefaults:Record<string,{model:string;sourceUri:string;runtime:string}>={jev:{model:"jev-1.14.0",sourceUri:"https://api.typesafe.ai/v1/systemone",runtime:"decision-engine"},groq:{model:"openai/gpt-oss-120b",sourceUri:"https://api.groq.com/openai/v1",runtime:"api"}};
const knownModels=["jev-1.14.0","openai/gpt-oss-120b"];
const knownEndpoints=["https://api.typesafe.ai/v1/systemone","https://api.groq.com/openai/v1"];
const knownRuntimes=["decision-engine","api"];
export function ControlledAgentIntegrationsPanel(){
 const [items,setItems]=useState<Item[]>([]),[assignments,setAssignments]=useState<Assignment[]>([]),[credentials,setCredentials]=useState<Credential[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[pendingDisable,setPendingDisable]=useState<string|null>(null);
 const [type,setType]=useState<"agent"|"llm"|"decision_engine">("agent"),[name,setName]=useState(""),[description,setDescription]=useState(""),[provider,setProvider]=useState("custom"),[model,setModel]=useState(""),[sourceUri,setSourceUri]=useState(""),[runtime,setRuntime]=useState(""),[contract,setContract]=useState('{"input":{},"output":{}}');
 const refresh=useCallback(async()=>{setLoading(true);try{const r=await fetch("/api/intelligence-registry",{cache:"no-store"}),j=await r.json();if(!r.ok)throw Error(j.error||"Falha ao carregar catálogo");setItems(j.items||[]);
  // Status derivado honesto: atribuição ativa + credencial verificada mudam o
  // rótulo; sem leitura complementar, o catálogo não afirma execução.
  const [ar,cr]=await Promise.allSettled([fetch("/api/intelligence-assignments",{cache:"no-store"}),fetch("/api/agents/api-credentials",{cache:"no-store"})]);
  if(ar.status==="fulfilled"&&ar.value.ok){const aj=await ar.value.json().catch(()=>({}));setAssignments(aj.assignments||[])}
  if(cr.status==="fulfilled"&&cr.value.ok){const cj=await cr.value.json().catch(()=>({}));setCredentials(cj.credentials||[])}
 }catch(e){setMessage(e instanceof Error?e.message:"Falha ao carregar")}finally{setLoading(false)}},[]);
 function catalogStatusLabel(item:Item){
  const active=assignments.filter(a=>a.intelligence_id===item.id&&a.status==="active");
  const verified=credentials.some(c=>c.status==="verified"&&c.provider===item.provider&&active.some(a=>a.organization_id===c.organizationId));
  return CATALOG_STATUS_LABEL[deriveCatalogStatus({status:item.status,hasActiveAssignment:active.length>0,hasVerifiedCredential:verified})];
 }
 useEffect(()=>{void refresh()},[refresh]);
 function applyProviderDefaults(nextProvider:string){
  const defaults=providerDefaults[nextProvider];
  if(!defaults) return;
  setModel(current=>!current||knownModels.includes(current)?defaults.model:current);
  setSourceUri(current=>!current||knownEndpoints.includes(current)?defaults.sourceUri:current);
  setRuntime(current=>!current||knownRuntimes.includes(current)?defaults.runtime:current);
 }
 function chooseProvider(nextProvider:string){setProvider(nextProvider);applyProviderDefaults(nextProvider)}
 function choose(t:"agent"|"llm"|"decision_engine"){
  setType(t);
  if(t==="decision_engine"){
    setName(current=>current||"JEV");
    chooseProvider("jev");
  }else if(t==="llm"){
    chooseProvider("groq");
  }else{
    setProvider("custom");
  }
 }
 async function save(){setBusy(true);setMessage("");try{let config;try{config=JSON.parse(contract)}catch{throw Error("Contrato precisa ser um JSON válido.")}const r=await fetch("/api/intelligence-registry",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({type,name,description,provider,model,sourceUri,runtime,config})}),j=await r.json();if(!r.ok)throw Error(j.error||"Falha ao registrar");setName("");setDescription("");setModel("");setSourceUri("");setRuntime("");setMessage("Registro criado. Ainda não concede acesso nem executa o componente.");await refresh()}catch(e){setMessage(e instanceof Error?e.message:"Falha ao registrar")}finally{setBusy(false)}}
 async function disable(id:string){setBusy(true);try{const r=await fetch("/api/intelligence-registry?id="+encodeURIComponent(id),{method:"DELETE"}),j=await r.json();if(!r.ok)throw Error(j.error||"Falha ao desativar");setMessage("Registro desativado.");await refresh()}catch(e){setMessage(e instanceof Error?e.message:"Falha ao desativar")}finally{setBusy(false)}}
 const field={display:"grid",gap:5,color:"var(--muted)",fontSize: 12.5} as const;
 return <><section style={{display:"grid",gap:16}}>
 <header className="card cockpit-card" style={{padding:20,borderLeft:"4px solid #7C3AED"}}><div className="eyebrow">SYMBEON · INTELLIGENCE REGISTRY</div><h2 style={{margin:"5px 0",color:"var(--ink)",fontSize:20}}>Catálogo de inteligências</h2><p style={{margin:0,color:"var(--muted)",fontSize:12,lineHeight:1.65}}>Cadastre agentes, modelos LLM e motores de decisão no catálogo. A autorização e as credenciais são etapas posteriores.</p></header>
 {message&&<div className="notice" role="status">{message}</div>}
 <div className="card cockpit-card" style={{padding:20,display:"grid",gap:13}}><h3 style={{margin:0,color:"var(--ink)",fontSize:15}}>Adicionar inteligência</h3>
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:8}}>{(["agent","llm","decision_engine"] as const).map(t=><button key={t} type="button" className={type===t?"primary-button":"secondary-button"} onClick={()=>choose(t)}>{labels[t]}</button>)}</div>
 {type==="decision_engine"&&<div className="notice" role="note">Comece pelo JEV: motor de decisão próprio, não LLM. O padrão é JEV / TypeSafe; você pode trocar o provedor. O contrato descreve entradas e saídas.</div>}
 {type==="llm"&&<div className="notice" role="note">Depois do JEV, cadastre o LLM selecionado. O padrão atual é Groq; você pode trocar o provedor.</div>}
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",gap:10}}>
 <label style={field}>NOME<input value={name} onChange={e=>setName(e.target.value)} maxLength={120} placeholder={type==="decision_engine"?"Ex.: JEV":"Nome do agente ou modelo"}/></label>
 <label style={field}>ORIGEM / PROVEDOR<select value={provider} onChange={e=>chooseProvider(e.target.value)}>{providers.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
 <label style={field}>MODELO / IDENTIFICADOR<input value={model} onChange={e=>setModel(e.target.value)} maxLength={160} placeholder="Modelo e versão"/></label>
 <label style={field}>REPOSITÓRIO OU ENDPOINT HTTPS<input value={sourceUri} onChange={e=>setSourceUri(e.target.value)} maxLength={2048} placeholder="https://..."/></label>
 <label style={field}>RUNTIME / EXECUTOR<input value={runtime} onChange={e=>setRuntime(e.target.value)} maxLength={120} placeholder="Ex.: python, api, decision-engine"/></label>
 <label style={{...field,gridColumn:"1 / -1"}}>DESCRIÇÃO<textarea value={description} onChange={e=>setDescription(e.target.value)} maxLength={1000} rows={2} placeholder="Finalidade e responsabilidade"/></label>
 <label style={{...field,gridColumn:"1 / -1"}}>CONTRATO DE ENTRADA / SAÍDA (JSON)<textarea value={contract} onChange={e=>setContract(e.target.value)} rows={4} spellCheck={false} style={{fontFamily:"monospace"}}/></label>
</div>
 <div><button className="primary-button" type="button" disabled={busy||name.trim().length<2} onClick={()=>void save()}>{busy?"Salvando…":"Registrar inteligência"}</button></div></div>
 <div className="card cockpit-card" style={{padding:20,display:"grid",gap:12}}><h3 style={{margin:0,color:"var(--ink)",fontSize:15}}>Inteligências registradas</h3>
 {loading?<p style={{color:"var(--muted)",fontSize:12}}>Carregando catálogo…</p>:items.length?items.map(i=><article key={i.id} style={{border:"1px solid var(--line)",borderRadius:8,padding:14,display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}><div><strong style={{color:"var(--ink)",fontSize:13}}>{i.name}</strong><div style={{color:"var(--muted)",fontSize: 12.5,marginTop:4}}>{labels[i.intelligence_type]} · {i.provider.toUpperCase()}{i.model?" · "+i.model:""}</div>{i.description&&<p style={{color:"var(--muted)",fontSize: 12.5,margin:"5px 0"}}>{i.description}</p>}<div style={{color:"var(--muted)",fontSize: 12}}>{i.runtime||"Runtime não definido"}{i.credential_hint?" · "+i.credential_hint:""} · {catalogStatusLabel(i)}</div></div>{i.status!=="disabled"&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>setPendingDisable(i.id)} style={{minHeight:44,alignSelf:"center",flex:"0 0 auto",padding:"8px 16px",fontSize:12.5}}>Desativar</button>}</article>):<p style={{margin:0,color:"var(--muted)",fontSize:12}}>Nenhuma inteligência registrada.</p>}</div>
 </section>
 <ConfirmDialog open={pendingDisable!==null} title="Desativar este registro?" description="O registro deixa de aparecer como ativo no catálogo." confirmLabel="Desativar" onConfirm={()=>{if(pendingDisable)void disable(pendingDisable)}} onClose={()=>setPendingDisable(null)} />
 </>
}