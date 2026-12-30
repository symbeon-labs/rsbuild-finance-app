import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { suggestBankTitleMatches, type BankMovement, type FinancialTitle } from "@/lib/bank-title-reconciliation";
import { availableMinorFor, buildUsedMinorByMovement } from "@/lib/available-minor";
import { readAllRows } from "@/lib/api/read-all";
export const dynamic = "force-dynamic";
async function readAll(queryFactory:(from:number,to:number)=>any){try{const result=await readAllRows((from,to)=>queryFactory(from,to));return{data:result.rows as any[],error:null};}catch(error){return{data:null as any[]|null,error:error as any};}}
export async function GET(request:Request){
 const organizationId=new URL(request.url).searchParams.get("organizationId")??"";
 const guard=await requireOrgContext(request,organizationId,["owner","admin","operator","viewer"],["finance","reconciliation"]);if(!guard.ok)return guard.response;
 const {supabase}=guard.ctx;
 // Razão social entra no casamento quando a migration já foi aplicada;
 // sem a coluna, relê só com o nome fantasia de exibição.
 const readTitles=async(table:string,nameColumn:string,statuses:string[])=>{
  const build=(legal:boolean)=>readAll((from,to)=>{let q=supabase.from(table).select(`id,${nameColumn},${legal?"counterparty_legal_name,":""}document_number,due_date,amount_minor,paid_amount_minor,balance_minor,status${table==="receivable_titles"?",category":""}`).eq("organization_id",organizationId);if(table==="receivable_titles")q=q.is("legacy_migrated_at",null).neq("category","payable");return q.in("status",statuses).order("due_date",{ascending:true}).order("id",{ascending:true}).range(from,to);});
  const first=await build(true);
  return first.error&&/counterparty_legal_name/.test(first.error.message??"")?build(false):first;
 };
 const [mr,pr,rr,ar,sr]=await Promise.all([
  readAll((from,to)=>supabase.from("financial_records").select("id,transaction_date,description,amount_minor,direction,source_record_id,status").eq("organization_id",organizationId).eq("status","pendente").order("transaction_date",{ascending:true}).order("id",{ascending:true}).range(from,to)),
  readTitles("payable_titles","supplier_name",["open","partially_paid"]),
  readTitles("receivable_titles","customer_name",["pendente","parcial"]),
  readAll((from,to)=>supabase.from("payable_payment_allocations").select("id,financial_record_id,amount_minor,status").eq("organization_id",organizationId).eq("status","confirmed").order("id",{ascending:true}).range(from,to)),
  readAll((from,to)=>supabase.from("settlements").select("id,financial_record_id,source_record_id,amount_minor,status").eq("organization_id",organizationId).in("status",["confirmada","exportada"]).order("id",{ascending:true}).range(from,to))
 ]);
 const failed=[mr,pr,rr,ar,sr].find(x=>x.error);if(failed){console.error(JSON.stringify({event:"bank_title_suggestions_read_failed",organizationId,code:failed.error?.code??"unknown"}));return NextResponse.json({error:"reconciliation_unavailable"},{status:502});}
 const used=buildUsedMinorByMovement((ar.data??[]).map((a:any)=>({financialRecordId:a.financial_record_id,amountMinor:Number(a.amount_minor)})),(sr.data??[]).map((s:any)=>({financialRecordId:s.financial_record_id,sourceRecordId:s.source_record_id,amountMinor:Number(s.amount_minor)})));
 const movements:BankMovement[]=(mr.data??[]).map((r:any)=>({id:r.id,transactionDate:r.transaction_date,description:r.description,amountMinor:Number(r.amount_minor),direction:r.direction as BankMovement["direction"],sourceRecordId:r.source_record_id,availableMinor:availableMinorFor(Number(r.amount_minor),r.id,used)})).filter(x=>x.availableMinor>0);
 const titles:FinancialTitle[]=[
  ...(pr.data??[]).map((r:any)=>({id:r.id,direction:"payable" as const,counterparty:r.supplier_name,counterpartyLegalName:r.counterparty_legal_name??null,documentNumber:r.document_number,dueDate:r.due_date,amountMinor:Number(r.amount_minor),remainingMinor:Math.max(0,Number(r.balance_minor??(r.amount_minor-r.paid_amount_minor)))})),
  ...(rr.data??[]).map((r:any)=>({id:r.id,direction:"receivable" as const,counterparty:r.customer_name,counterpartyLegalName:r.counterparty_legal_name??null,documentNumber:r.document_number,dueDate:r.due_date,amountMinor:Number(r.amount_minor),remainingMinor:Math.max(0,Number(r.balance_minor??(r.amount_minor-r.paid_amount_minor)))}))
 ];
 const suggestions=suggestBankTitleMatches(titles,movements);
 return NextResponse.json({suggestions,summary:{titlesConsidered:titles.length,movementsAvailable:movements.length,exact:suggestions.filter(x=>x.status==="exact").length,probable:suggestions.filter(x=>x.status==="probable").length,partial:suggestions.filter(x=>x.status==="partial").length,grouped:suggestions.filter(x=>x.status==="grouped").length,ambiguous:suggestions.filter(x=>x.status==="ambiguous").length},confirmationRequired:true,automaticSettlement:false},{headers:{"Cache-Control":"private, no-store"}});
}