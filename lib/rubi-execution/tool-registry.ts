import { RUBI_TOOLS, findRubiTool, type RubiToolDefinition } from "./catalog";

/** Executable interfaces are registered independently from skills and capabilities. */
export const RUBI_TOOL_REGISTRY: readonly RubiToolDefinition[] = RUBI_TOOLS;
export { findRubiTool };
export type { RubiToolDefinition };
