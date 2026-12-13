import { createHash } from "node:crypto";

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function fingerprintParts(parts: string[]): string {
  return sha256([...parts].sort().join("\n"));
}

export const MONTH_PATTERN = "^\\d{4}-(0[1-9]|1[0-2])$";
export const UUID_PATTERN = "^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$";

export function monthBounds(month: string): { start: string; end: string } {
  const [yearText, monthText] = month.split("-");
  const year = Number(yearText);
  const monthIndex = Number(monthText);
  const endMonth = monthIndex === 12 ? 1 : monthIndex + 1;
  const endYear = monthIndex === 12 ? year + 1 : year;
  const pad = (value: number) => String(value).padStart(2, "0");
  return {
    start: `${yearText}-${monthText}-01`,
    end: `${endYear}-${pad(endMonth)}-01`
  };
}
