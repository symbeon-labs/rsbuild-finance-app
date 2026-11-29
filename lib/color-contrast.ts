/** Contraste WCAG e derivação de acento acessível por tenant. */

export type Rgb = { r: number; g: number; b: number };

export function parseHex(hex: string): Rgb | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const value = match[1];
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16)
  };
}

export function toHex(color: Rgb): string {
  const channel = (value: number) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
  return `#${channel(color.r)}${channel(color.g)}${channel(color.b)}`.toUpperCase();
}

function linearize(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(color: Rgb): number {
  return 0.2126 * linearize(color.r) + 0.7152 * linearize(color.g) + 0.0722 * linearize(color.b);
}

/** Razão de contraste WCAG entre duas cores #RRGGBB. */
export function contrastRatio(foreground: string, background: string): number {
  const fg = parseHex(foreground);
  const bg = parseHex(background);
  if (!fg || !bg) return 1;
  const lighter = Math.max(luminance(fg), luminance(bg));
  const darker = Math.min(luminance(fg), luminance(bg));
  return (lighter + 0.05) / (darker + 0.05);
}

function scale(color: Rgb, factor: number): Rgb {
  return { r: color.r * factor, g: color.g * factor, b: color.b * factor };
}

function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  return {
    r: from.r * (1 - amount) + to.r * amount,
    g: from.g * (1 - amount) + to.g * amount,
    b: from.b * (1 - amount) + to.b * amount
  };
}

export function darkenUntil(hex: string, against: string, minimum: number): string {
  const start = parseHex(hex);
  if (!start) return hex;
  let current = start;
  for (let step = 0; step < 28; step += 1) {
    const next = toHex(current);
    if (contrastRatio(next, against) >= minimum) return next;
    current = scale(current, 0.92);
  }
  return toHex(current);
}

export function lightenUntil(hex: string, against: string, minimum: number): string {
  const start = parseHex(hex);
  if (!start) return hex;
  const white = { r: 255, g: 255, b: 255 };
  let current = start;
  for (let step = 0; step < 28; step += 1) {
    const next = toHex(current);
    if (contrastRatio(next, against) >= minimum) return next;
    current = mix(current, white, 0.14);
  }
  return toHex(current);
}

export type AccentTokens = {
  brand: string;
  action: string;
  actionHover: string;
  text: string;
  soft: string;
};

const WHITE = "#FFFFFF";
const DARK_SURFACE = "#1E2024";

/**
 * A cor de marca entra como `brand` (logo, filete, gráfico).
 * `action` escurece até 4,5:1 com texto branco.
 * `text` garante 4,5:1 sobre o soft do tema ativo.
 */
export function deriveAccessibleAccent(hex: string, theme: "sand" | "dark" = "sand"): AccentTokens {
  const parsed = parseHex(hex);
  const brand = parsed ? toHex(parsed) : "#B5583C";
  const action = contrastRatio(brand, WHITE) >= 4.5 ? brand : darkenUntil(brand, WHITE, 4.5);
  const actionHover = darkenUntil(action, WHITE, 5.2);
  const softBase = theme === "dark" ? DARK_SURFACE : WHITE;
  const brandRgb = parseHex(brand) ?? { r: 181, g: 88, b: 60 };
  const baseRgb = parseHex(softBase) ?? { r: 255, g: 255, b: 255 };
  const soft = toHex(mix(baseRgb, brandRgb, theme === "dark" ? 0.24 : 0.1));
  const textSource = theme === "dark" ? brand : action;
  const textSurface = theme === "dark" ? DARK_SURFACE : soft;
  const text = contrastRatio(textSource, textSurface) >= 4.5
    ? textSource
    : theme === "dark"
      ? lightenUntil(textSource, textSurface, 4.5)
      : darkenUntil(textSource, textSurface, 4.5);
  return { brand, action, actionHover, text, soft };
}
