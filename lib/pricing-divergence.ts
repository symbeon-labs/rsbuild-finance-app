/** Divergência preço x custo/margem: só sinaliza com dado real, nunca inventa. */
export type PricingSignal = "sem_custo" | "abaixo_do_custo" | "margem_baixa" | "ok";
export function pricingSignal(priceMinor: number, costMinor: number | null, targetMarginPct = 20): PricingSignal {
  if (costMinor === null || costMinor <= 0) return "sem_custo";
  if (priceMinor <= costMinor) return "abaixo_do_custo";
  const margin = ((priceMinor - costMinor) / priceMinor) * 100;
  return margin < targetMarginPct ? "margem_baixa" : "ok";
}
