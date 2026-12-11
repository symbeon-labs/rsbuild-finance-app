import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { requireOrgContext } from "@/lib/api/org-guard";
import { recordAuditEvent } from "@/lib/api/audit";
import { createAdminClient } from "@/lib/supabase/admin";
export const dynamic="force-dynamic";
export async function POST(request:Request){
 const organizationId=new URL(request.url).searchParams.get("organizationId")??"";
 const guard=await requireOrgContext(request,organizationId,["owner","admin","operator"],["finance","reconciliation"]);if(!guard.ok)return guard.response;
 const {userId,userEmail}=guard.ctx;
 // RPC trusted boundary: só service_role executa; a rota injeta o ator.
 const admin=createAdminClient();
 let body:any;try{body=await request.json();}catch{return NextResponse.json({error:"invalid_json"},{status:400});}
 const titleId=typeof body.titleId==="string"?body.titleId:"";
 const direction=body.direction==="payable"||body.direction==="receivable"?body.direction:null;
 const movementIds=Array.isArray(body.movementIds)&&body.movementIds.every((x:any)=>typeof x==="string")?body.movementIds as string[]:[];
 const idempotencyKey=typeof body.idempotencyKey==="string"&&body.idempotencyKey.length>=12?body.idempotencyKey:randomUUID();
 if(!titleId||!direction||!["exact","partial","grouped"].includes(String(body.status))||movementIds.length<1||movementIds.length>10||new Set(movementIds).size!==movementIds.length)return NextResponse.json({error:"invalid_confirmation_payload"},{status:422});
 const {data,error}=await admin.rpc("confirm_bank_title_allocation",{p_actor_id:userId,p_organization_id:organizationId,p_title_id:titleId,p_direction:direction,p_movement_ids:movementIds,p_idempotency_key:idempotencyKey,p_observation:typeof body.observation==="string"?body.observation.slice(0,1000):null});
 if(error){const status=["23514","23505","P0002"].includes(error.code??"")?409:error.code==="42501"?403:502;return NextResponse.json({error:"allocation_confirmation_failed",code:error.code},{status});}
 await recordAuditEvent({organizationId,actorId:userId,actorEmail:userEmail,eventType:"bank_title_allocation.confirmed",entityType:"financial_title",metadata:{titleId,direction,movementIds,idempotencyKey,result:data}});
 return NextResponse.json({ok:true,result:data},{headers:{"Cache-Control":"private, no-store"}});
}
