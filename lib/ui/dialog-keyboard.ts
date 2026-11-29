export type DialogKeyAction = "close" | "focus-first" | "focus-last" | "none";

/**
 * Decide o que um diálogo modal faz com Tab e Escape.
 * O foco preso e o retorno ao gatilho ficam no componente; esta função é a regra testável.
 */
export function dialogKeyAction(key: string, shiftKey: boolean, atFirst: boolean, atLast: boolean): DialogKeyAction {
  if (key === "Escape") return "close";
  if (key !== "Tab") return "none";
  if (shiftKey && atFirst) return "focus-last";
  if (!shiftKey && atLast) return "focus-first";
  return "none";
}
