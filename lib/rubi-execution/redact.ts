const SENSITIVE_KEY = /description|document|customer|supplier|email|name|cnpj|cpf|amount|payload|raw|memo|account|chave|texto|counterparty|justification/i;

export function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[omitido]";
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === "string") {
    if (value.length > 80) return `[texto:${value.length}]`;
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return { count: value.length };
  if (typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY.test(key)) {
        output[key] = Array.isArray(entry) ? { count: entry.length } : "[redigido]";
        continue;
      }
      output[key] = redactValue(entry, depth + 1);
    }
    return output;
  }
  return "[omitido]";
}
