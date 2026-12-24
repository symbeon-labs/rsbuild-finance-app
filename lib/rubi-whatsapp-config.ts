import { normalizePhoneE164 } from "./rubi-whatsapp";

/**
 * WhatsApp da Rubi em desenvolvimento: cadeado para o cliente,
 * configuração só no bastidor RSBUILD. Status nunca carrega segredo —
 * só presença/ausência de cada peça e o número oficial de exibição.
 */
export const WHATSAPP_WEBHOOK_PATH = "/api/rubi/whatsapp/webhook";

export interface WhatsAppConfigStatus {
  state: "em_desenvolvimento";
  locked: boolean;
  connected: boolean;
  officialNumber: string | null;
  webhookPath: string;
  pieces: { label: string; present: boolean }[];
  missing: string[];
}

const PIECES = [
  ["WHATSAPP_VERIFY_TOKEN", "Token de verificação do webhook"],
  ["WHATSAPP_APP_SECRET", "Segredo do aplicativo"],
  ["WHATSAPP_ACCESS_TOKEN", "Token de acesso"],
  ["WHATSAPP_PHONE_NUMBER_ID", "Identificação do número oficial"]
] as const;

export function whatsappConfigStatus(
  env: Record<string, string | undefined>,
  locked: boolean
): WhatsAppConfigStatus {
  const pieces = PIECES.map(([key, label]) => ({ label, present: Boolean(env[key]?.trim()) }));
  const missing = pieces.filter((p) => !p.present).map((p) => p.label);
  return {
    state: "em_desenvolvimento",
    locked,
    connected: missing.length === 0,
    officialNumber: normalizePhoneE164(env.WHATSAPP_DISPLAY_PHONE_NUMBER ?? ""),
    webhookPath: WHATSAPP_WEBHOOK_PATH,
    pieces,
    missing
  };
}

/** O que o cliente vê: cadeado e estado, nenhum detalhe de bastidor. */
export function whatsappLockedView() {
  return { state: "em_desenvolvimento" as const, locked: true as const };
}
