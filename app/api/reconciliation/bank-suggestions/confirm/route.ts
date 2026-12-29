import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { requireOrgContext } from "@/lib/api/org-guard";
import { recordAuditEvent } from "@/lib/api/audit";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAggregateMovement, resolveAllocationObservation } from "@/lib/reconciliation-rule";
export const dynamic="force-dynamic";
export async function POST(request:Request){
 const organizationId=new URL(request.url).searchParams.get("organizationId")??"";
 const guard=await requireOrgContext(request,organizationId,["owner","admin","operator"],["finance","reconciliation"]);if(!guard.ok)return guard.response;
 const {userId,userEmail,supabase,role}=guard.ctx;
 // RPC trusted boundary: só service_role executa; a rota injeta o ator.
 const admin=createAdminClient();
 let body:any;try{body=await request.json();}catch{return NextResponse.json({error:"invalid_json"},{status:400});}
 const titleId=typeof body.titleId==="string"?body.titleId:"";
 const direction=body.direction==="payable"||body.direction==="receivable"?body.direction:null;
 const movementIds=Array.isArray(body.movementIds)&&body.movementIds.every((x:any)=>typeof x==="string")?body.movementIds as string[]:[];
 const idempotencyKey=typeof body.idempotencyKey==="string"&&body.idempotencyKey.length>=12?body.idempotencyKey:randomUUID();
 // Alçada no servidor, mesma régua da mesa: parcial/divergente só executivo.
 if(body.status==="partial"&&role!=="owner"&&role!=="admin")return NextResponse.json({error:"insufficient_role",detail:"Baixa parcial/divergente exige Owner ou Admin."},{status:403});
 if(!titleId||!direction||!["exact","partial","grouped"].includes(String(body.status))||movementIds.length<1||movementIds.length>10||new Set(movementIds).size!==movementIds.length)return NextResponse.json({error:"invalid_confirmation_payload"},{status:422});
 // Memória do motor é obrigatória e persiste na baixa (p_observation do RPC).
 const justification=typeof body.justification==="string"?body.justification.trim():"";
 if(justification.length<10)return NextResponse.json({error:"justification_required"},{status:422});
 const observation=resolveAllocationObservation(body);
 const minor=(v:any)=>Number.isInteger(v)&&v>=0&&v<=100000000000?v:0;
 const interestMinor=minor(body.interestMinor),fineMinor=minor(body.fineMinor),discountMinor=minor(body.discountMinor);
 // P0 no servidor: agregado nunca baixa título a título, nem via API direta.
 const {data:movements,error:movementsError}=await supabase.from("financial_records").select("id,description").eq("organization_id",organizationId).in("id",movementIds);
 if(movementsError)return NextResponse.json({error:"allocation_confirmation_failed"},{status:502});
 if(!movements||movements.length!==movementIds.length)return NextResponse.json({error:"movement_not_found"},{status:422});
 if(movements.some((m:any)=>isAggregateMovement(m.description??"")))return NextResponse.json({error:"aggregate_movement_not_settleable"},{status:422});
 const {data,error}=await admin.rpc("confirm_bank_title_allocation",{p_actor_id:userId,p_organization_id:organizationId,p_title_id:titleId,p_direction:direction,p_movement_ids:movementIds,p_idempotency_key:idempotencyKey,p_observation:observation,p_interest_minor:interestMinor,p_fine_minor:fineMinor,p_discount_minor:discountMinor});
 if(error){const status=["23514","23505","P0002"].includes(error.code??"")?409:error.code==="42501"?403:502;return NextResponse.json({error:"allocation_confirmation_failed",code:error.code},{status});}
 await recordAuditEvent({organizationId,actorId:userId,actorEmail:userEmail,eventType:"bank_title_allocation.confirmed",entityType:"financial_title",metadata:{titleId,direction,movementIds,idempotencyKey,hasJustification:true,interestMinor,fineMinor,discountMinor,result:data}});
 return NextResponse.json({ok:true,result:data},{headers:{"Cache-Control":"private, no-store"}});
}
