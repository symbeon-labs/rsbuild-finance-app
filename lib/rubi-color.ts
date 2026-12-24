/** Cor livre da Rubi por workspace: qualquer cor, brilho com luminância
 *  ajustada para nunca apagar olhos/texto (identidade intacta).
 *  A cor escolhida tinge a Rubi em si (corpo/casca e brilho no sprite,
 *  via --rubi-accent + --rubi-tint-strength), na Central e no botão.
 *  Sem cor escolhida, a força do tingimento é 0% e ela fica a original. */
export const RUBI_COLOR_PRESETS = ["#b5583c", "#b98a3e", "#4f8a7d", "#5f7f9e", "#7d6a9e", "#a85d5d"] as const;
export const RUBI_DEFAULT_COLOR = "#c2694a";
/** Quanto da cor escolhida entra no corpo escuro dela. Teto pensado para
 *  os olhos brancos sólidos manterem contraste AA sobre qualquer cor. */
export const RUBI_TINT_STRENGTH = "30%";

export function rubiColorStorageKey(workspaceKey: string) {
  return `rsbuild-rubi-color:${workspaceKey || "default"}`;
}

export function normalizeRubiColor(value: string | null | undefined): string {
  if (!value || !/^#[0-9a-f]{6}$/i.test(value)) return RUBI_DEFAULT_COLOR;
  const n = parseInt(value.slice(1), 16);
  let [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  // Brilho legível sobre grafite: clareia cor escura, escurece cor clara.
  if (luminance < 0.32) { const f = 0.32 / Math.max(luminance, 0.01); r = Math.min(255, r * f); g = Math.min(255, g * f); b = Math.min(255, b * f); }
  if (luminance > 0.85) { const f = 0.85 / luminance; r *= f; g *= f; b *= f; }
  const hex = (v: number) => Math.round(v).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function paintRubiColor(color: string, chosen: boolean) {
  document.documentElement.style.setProperty("--rubi-accent", color);
  document.documentElement.style.setProperty("--rubi-tint-strength", chosen ? RUBI_TINT_STRENGTH : "0%");
  window.dispatchEvent(new CustomEvent("rsbuild-rubi-color", { detail: color }));
}

/** Escolha explícita do usuário: persiste por workspace e tinge a Rubi. */
export function applyRubiColor(workspaceKey: string, color: string) {
  const normalized = normalizeRubiColor(color);
  try { localStorage.setItem(rubiColorStorageKey(workspaceKey), normalized); } catch {}
  paintRubiColor(normalized, true);
  return normalized;
}

/** Ao abrir/trocar de workspace: aplica a cor salva daquele workspace;
 *  sem escolha salva, volta à Rubi original (sem tingimento) e não
 *  grava o padrão como se fosse escolha. */
export function syncRubiColor(workspaceKey: string): string {
  let stored: string | null = null;
  try { stored = localStorage.getItem(rubiColorStorageKey(workspaceKey)); } catch {}
  const chosen = Boolean(stored && /^#[0-9a-f]{6}$/i.test(stored));
  const color = normalizeRubiColor(stored);
  paintRubiColor(color, chosen);
  return color;
}

/** Opção "Original": remove a escolha salva deste workspace e volta
 *  corpo/casca/halo/botão ao original intacto (tingimento 0%). */
export function resetRubiColor(workspaceKey: string): string {
  try { localStorage.removeItem(rubiColorStorageKey(workspaceKey)); } catch {}
  paintRubiColor(RUBI_DEFAULT_COLOR, false);
  return RUBI_DEFAULT_COLOR;
}

/** Há cor escolhida salva neste workspace? Sem escolha = original ativo. */
export function hasRubiColorChoice(workspaceKey: string): boolean {
  try { const stored = localStorage.getItem(rubiColorStorageKey(workspaceKey)); return Boolean(stored && /^#[0-9a-f]{6}$/i.test(stored)); }
  catch { return false; }
}

export function readRubiColor(workspaceKey: string): string {
  try { return normalizeRubiColor(localStorage.getItem(rubiColorStorageKey(workspaceKey))); }
  catch { return RUBI_DEFAULT_COLOR; }
}
