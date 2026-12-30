const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const ACTOR_ROLE_LABELS: Record<string, string> = {
  owner: "proprietário",
  admin: "administrador",
  operator: "operador",
  viewer: "visualizador",
};

export function isActorUuid(value: string | null | undefined): boolean {
  return Boolean(value && UUID_PATTERN.test(value.trim()));
}

/** Nome real do ator; UUID cru nunca vira rótulo visível. */
export function formatActorLabel(input: {
  name?: string | null;
  email?: string | null;
  role?: string | null;
  customTitle?: string | null;
}): string {
  const name = input.name?.trim();
  const email = input.email?.trim();
  const base = name && !isActorUuid(name) ? name : email && !isActorUuid(email) ? email : null;
  if (!base) return "ator não identificado";
  const role = input.customTitle?.trim() || (input.role ? ACTOR_ROLE_LABELS[input.role] ?? input.role : null);
  return role ? `${base} · ${role}` : base;
}

export function actorLabelFromRaw(raw: string | null | undefined): string {
  if (!raw?.trim()) return "ator não identificado";
  if (isActorUuid(raw)) return "ator não identificado";
  if (raw.trim().toLowerCase() === "sistema") return "Sistema";
  return raw.trim();
}
