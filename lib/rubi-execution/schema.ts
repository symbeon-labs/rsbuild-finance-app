export type FieldSchema =
  | { type: "string"; minLength?: number; maxLength?: number; pattern?: string; enum?: readonly string[] }
  | { type: "integer"; minimum?: number; maximum?: number };

export type ObjectSchema = {
  type: "object";
  properties: Record<string, FieldSchema>;
  required?: readonly string[];
  additionalProperties?: false;
};

export type ParseResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

export function parseToolInput(schema: ObjectSchema, value: unknown): ParseResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: "entrada_nao_e_objeto" };
  }
  const source = value as Record<string, unknown>;
  const required = new Set(schema.required ?? []);
  for (const key of required) {
    if (source[key] === undefined || source[key] === null || source[key] === "") {
      return { ok: false, error: `campo_obrigatorio:${key}` };
    }
  }
  if (schema.additionalProperties === false) {
    for (const key of Object.keys(source)) {
      if (!schema.properties[key]) return { ok: false, error: `campo_nao_permitido:${key}` };
    }
  }
  const data: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(schema.properties)) {
    if (source[key] === undefined) continue;
    const parsed = parseField(key, field, source[key]);
    if (!parsed.ok) return parsed;
    data[key] = parsed.value;
  }
  return { ok: true, data };
}

function parseField(
  key: string,
  field: FieldSchema,
  value: unknown
): { ok: true; value: unknown } | { ok: false; error: string } {
  if (field.type === "string") {
    if (typeof value !== "string") return { ok: false, error: `tipo_invalido:${key}` };
    const text = value.trim();
    if (field.minLength !== undefined && text.length < field.minLength) return { ok: false, error: `curto:${key}` };
    if (field.maxLength !== undefined && text.length > field.maxLength) return { ok: false, error: `longo:${key}` };
    if (field.enum && !field.enum.includes(text)) return { ok: false, error: `enum:${key}` };
    if (field.pattern && !new RegExp(field.pattern).test(text)) return { ok: false, error: `formato:${key}` };
    return { ok: true, value: text };
  }
  if (typeof value !== "number" || !Number.isInteger(value)) return { ok: false, error: `tipo_invalido:${key}` };
  if (field.minimum !== undefined && value < field.minimum) return { ok: false, error: `minimo:${key}` };
  if (field.maximum !== undefined && value > field.maximum) return { ok: false, error: `maximo:${key}` };
  return { ok: true, value };
}

export function toGeminiParameters(schema: ObjectSchema): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(schema.properties)) {
    if (field.type === "string") {
      properties[key] = {
        type: "string",
        ...(field.enum ? { enum: [...field.enum] } : {}),
        ...(field.pattern ? { pattern: field.pattern } : {})
      };
    } else {
      properties[key] = { type: "integer", minimum: field.minimum, maximum: field.maximum };
    }
  }
  return {
    type: "object",
    properties,
    required: [...(schema.required ?? [])]
  };
}

export function toJsonSchemaParameters(schema: ObjectSchema): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(schema.properties)) {
    if (field.type === "string") {
      properties[key] = {
        type: "string",
        ...(field.enum ? { enum: [...field.enum] } : {}),
        ...(field.pattern ? { pattern: field.pattern } : {}),
        ...(field.minLength !== undefined ? { minLength: field.minLength } : {}),
        ...(field.maxLength !== undefined ? { maxLength: field.maxLength } : {})
      };
    } else {
      properties[key] = {
        type: "integer",
        ...(field.minimum !== undefined ? { minimum: field.minimum } : {}),
        ...(field.maximum !== undefined ? { maximum: field.maximum } : {})
      };
    }
  }
  return {
    type: "object",
    properties,
    required: [...(schema.required ?? [])],
    additionalProperties: false
  };
}
