import type { MemberRole } from "../permissions";
import type { ObjectSchema } from "./schema";
import { CAPABILITY_REGISTRY } from "./capability-registry";

export type RubiToolRisk = "read" | "write";

export interface RubiToolDefinition {
  name: string;
  skillId: string;
  capability: string;
  risk: RubiToolRisk;
  description: string;
  schema: ObjectSchema;
  approvalRoles: MemberRole[];
  /** Conciliação/baixa em lote fica com owner e admin. Operator não confirma. */
  blocksOperator: boolean;
  status: "implementada" | "pendente";
}

export const RUBI_AGENT_SLUG = "rubi";
export const RUBI_CAPABILITIES = CAPABILITY_REGISTRY.map((capability) => capability.key) as readonly string[];





export const RUBI_SKILL_GAPS = [
  { skillId: "skill-jev-holding", note: "O motor JEV (TypeSafe, jev-1.14.0, contrato state+questions) fica como extensão, sem chamada." },
  { skillId: "skill-holding-portfolio", note: "Skill de holding permanece só conversacional. Não há ferramenta executável neste handoff." }
] as const;

