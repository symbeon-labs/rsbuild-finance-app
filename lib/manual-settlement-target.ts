const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type ManualSettlementDirection = "payable" | "receivable";

export function resolveManualSettlementTarget(input: {
  direction?: unknown;
  titleId?: unknown;
  payableTitleId?: unknown;
  receivableTitleId?: unknown;
}): { direction: ManualSettlementDirection; titleId: string } | null {
  const directionProvided = input.direction !== undefined && input.direction !== null && input.direction !== "";
  if (directionProvided && input.direction !== "payable" && input.direction !== "receivable") return null;

  const generic = typeof input.titleId === "string" && input.titleId.trim() ? input.titleId.trim() : null;
  const payable = typeof input.payableTitleId === "string" && input.payableTitleId.trim() ? input.payableTitleId.trim() : null;
  const receivable = typeof input.receivableTitleId === "string" && input.receivableTitleId.trim() ? input.receivableTitleId.trim() : null;

  if (payable && receivable) return null;

  let direction: ManualSettlementDirection;
  let titleId: string | null;
  if (directionProvided) {
    direction = input.direction as ManualSettlementDirection;
    const expected = direction === "payable" ? payable : receivable;
    const opposite = direction === "payable" ? receivable : payable;
    if (opposite || (expected && generic && expected !== generic)) return null;
    titleId = expected ?? generic;
  } else if (payable) {
    direction = "payable";
    if (generic && generic !== payable) return null;
    titleId = payable;
  } else if (receivable) {
    direction = "receivable";
    if (generic && generic !== receivable) return null;
    titleId = receivable;
  } else {
    direction = "receivable";
    titleId = generic;
  }

  if (!titleId || !UUID.test(titleId)) return null;
  return { direction, titleId };
}
