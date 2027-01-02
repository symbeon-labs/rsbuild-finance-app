/**
 * Tokens de cor de marca por workspace.
 * A cor do tenant vira accent-brand. Botões usam accent-action (4,5:1 com branco)
 * e textos usam accent-text, recalculado para o tema ativo.
 */
import { deriveAccessibleAccent } from "@/lib/color-contrast";

export function deriveBrandTokens(hex: string): { main: string; hover: string; soft: string } {
  const tokens = deriveAccessibleAccent(hex, "sand");
  return { main: tokens.action, hover: tokens.actionHover, soft: tokens.soft };
}

export function applyBrandColor(hex: string): void {
  if (typeof document === "undefined") return;
  const theme = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "sand";
  const tokens = deriveAccessibleAccent(hex, theme);
  // A sidebar é sempre escura (mesa sóbria), qualquer que seja o tema:
  // o acento dela é a cor do tenant clareada até 4,5:1 sobre o fundo escuro.
  const onDark = deriveAccessibleAccent(hex, "dark");
  const style = document.documentElement.style;
  style.setProperty("--accent-brand", tokens.brand);
  style.setProperty("--accent-action", tokens.action);
  style.setProperty("--accent-action-hover", tokens.actionHover);
  style.setProperty("--accent-text", tokens.text);
  style.setProperty("--accent-soft", tokens.soft);
  style.setProperty("--rsbuild-terracotta-soft", tokens.soft);
  style.setProperty("--rsbuild-terracotta-hover", tokens.actionHover);
  style.setProperty("--accent-on-dark", onDark.text);
  style.setProperty("--sidebar-accent", onDark.text);
}
