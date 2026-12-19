import { SKILL_CATALOG, type RubiSkill } from "../rubi-context";

/** Read-only registry of contextual skills. Skills describe expertise, not authorization. */
export const RUBI_SKILL_REGISTRY: readonly RubiSkill[] = SKILL_CATALOG;

export function findRubiSkill(id: string): RubiSkill | undefined {
  return RUBI_SKILL_REGISTRY.find((skill) => skill.id === id);
}
