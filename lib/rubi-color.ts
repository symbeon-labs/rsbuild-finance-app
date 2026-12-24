/** Cor livre da Rubi por workspace: qualquer cor, brilho com luminância
 *  ajustada para nunca apagar olhos/texto (identidade intacta). */
export const RUBI_COLOR_PRESETS = ["#c2694a", "#d9a441", "#6fb3a6", "#7fa3c0", "#a58ac2", "#d97a7a"] as const;
export const RUBI_DEFAULT_COLOR = "#c2694a";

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

export function applyRubiColor(workspaceKey: string, color: string) {
  const normalized = normalizeRubiColor(color);
  try { localStorage.setItem(rubiColorStorageKey(workspaceKey), normalized); } catch {}
  document.documentElement.style.setProperty("--rubi-accent", normalized);
  window.dispatchEvent(new CustomEvent("rsbuild-rubi-color", { detail: normalized }));
  return normalized;
}

export function readRubiColor(workspaceKey: string): string {
  try { return normalizeRubiColor(localStorage.getItem(rubiColorStorageKey(workspaceKey))); }
  catch { return RUBI_DEFAULT_COLOR; }
}
