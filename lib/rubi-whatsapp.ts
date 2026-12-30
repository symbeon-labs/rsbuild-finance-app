import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { canonicalKnownBankFolder } from "./document-bank-folder";
import { statementCompetence } from "./document-month-folder";
import { decodeImportText, parseOfx } from "./finance";

/**
 * Rubi no WhatsApp — núcleo puro da porta de leitura autorizada.
 * WhatsApp lê, responde e propõe; a plataforma confirma. Nada executa
 * baixa/conciliação pela conversa e nenhum provedor/modelo aparece no texto.
 */

export type WhatsAppScope = "estado_dia" | "titulo" | "documento" | "propostas" | "entrada_documento" | "auditoria_diaria";
export type WhatsAppIdentityStatus = "pending_optin" | "active" | "suspended" | "revoked";
export type WhatsAppIntent = "estado_dia" | "titulo" | "propostas" | "ajuda" | "optin" | "desconhecida";
export type WhatsAppMessageKind = "text" | "document" | "image" | "audio" | "other";

export interface WhatsAppConfig {
  verifyToken: string;
  appSecret: string;
  accessToken: string;
  phoneNumberId: string;
}

/** Fail-closed: sem as quatro peças, o canal não existe. */
export function whatsappConfigFromEnv(env: Record<string, string | undefined>): WhatsAppConfig | null {
  const verifyToken = env.WHATSAPP_VERIFY_TOKEN?.trim();
  const appSecret = env.WHATSAPP_APP_SECRET?.trim();
  const accessToken = env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!verifyToken || !appSecret || !accessToken || !phoneNumberId) return null;
  return { verifyToken, appSecret, accessToken, phoneNumberId };
}

export function verifyWebhookChallenge(
  params: { mode: string | null; token: string | null; challenge: string | null },
  config: WhatsAppConfig | null
): string | null {
  if (!config || params.mode !== "subscribe" || !params.challenge) return null;
  const expected = Buffer.from(config.verifyToken);
  const received = Buffer.from(params.token ?? "");
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
  return params.challenge;
}

/** Assinatura oficial Meta: X-Hub-Signature-256 = sha256=HMAC(appSecret, corpo cru). */
export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  config: WhatsAppConfig | null
): boolean {
  if (!config || !signatureHeader?.startsWith("sha256=")) return false;
  const digest = createHmac("sha256", config.appSecret).update(rawBody, "utf8").digest("hex");
  const expected = Buffer.from(`sha256=${digest}`);
  const received = Buffer.from(signatureHeader);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export function normalizePhoneE164(raw: string): string | null {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) return null;
  const withCountry = digits.startsWith("55") || digits.length > 11 ? digits : `55${digits}`;
  const e164 = `+${withCountry}`;
  return /^\+[1-9][0-9]{7,14}$/.test(e164) ? e164 : null;
}

export function hashOptinCode(code: string): string {
  return createHash("sha256").update(code.trim().toUpperCase()).digest("hex");
}

export interface InboundWhatsAppMessage {
  waMessageId: string;
  fromPhoneE164: string;
  kind: WhatsAppMessageKind;
  text: string;
  mediaId: string | null;
  filename: string | null;
  mimeType: string | null;
}

/** Extrai mensagens do payload oficial; statuses/eco são ignorados. */
export function parseWebhookPayload(payload: unknown): InboundWhatsAppMessage[] {
  const out: InboundWhatsAppMessage[] = [];
  const entries = isRecord(payload) && Array.isArray(payload.entry) ? payload.entry : [];
  for (const entry of entries) {
    const changes = isRecord(entry) && Array.isArray(entry.changes) ? entry.changes : [];
    for (const change of changes) {
      const value = isRecord(change) && isRecord(change.value) ? change.value : null;
      const messages = value && Array.isArray(value.messages) ? value.messages : [];
      for (const message of messages) {
        if (!isRecord(message)) continue;
        const id = str(message.id);
        const from = normalizePhoneE164(str(message.from));
        if (!id || !from) continue;
        const type = str(message.type);
        const kind: WhatsAppMessageKind =
          type === "text" ? "text" : type === "document" ? "document" :
          type === "image" ? "image" : type === "audio" ? "audio" : "other";
        const media = kind !== "text" && isRecord(message[kind]) ? (message[kind] as Record<string, unknown>) : null;
        out.push({
          waMessageId: id,
          fromPhoneE164: from,
          kind,
          text: kind === "text" && isRecord(message.text) ? str(message.text.body) : str(media?.caption),
          mediaId: media ? str(media.id) || null : null,
          filename: media ? str(media.filename) || null : null,
          mimeType: media ? str(media.mime_type) || null : null
        });
      }
    }
  }
  return out;
}

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function classifyIntent(text: string): { intent: WhatsAppIntent; documentNumber: string | null } {
  const t = norm(text ?? "").trim();
  const optin = t.match(/\b(?:confirmar|codigo|opt-?in)\s*:?\s*([a-z0-9]{6})\b/);
  if (optin) return { intent: "optin", documentNumber: optin[1].toUpperCase() };
  const title = t.match(/(?:titulo|documento|boleto|nota)\s*(?:n[ºo.]?\s*)?([0-9][0-9.\-/]{2,})/);
  if (title || /\b(ja baixou|baixou|foi pago|foi recebido)\b/.test(t)) {
    return { intent: "titulo", documentNumber: title ? title[1].replace(/\D/g, "") : null };
  }
  if (/\b(proposta|propostas|aguardando|pendente de aprovacao)\b/.test(t)) {
    return { intent: "propostas", documentNumber: null };
  }
  if (/\b(estado|resumo|como esta|pendentes|exatos|sugestoes|divergencias|conciliacao|hoje)\b/.test(t)) {
    return { intent: "estado_dia", documentNumber: null };
  }
  if (/\b(ajuda|oi|ola|menu|o que voce faz)\b/.test(t) || t.length === 0) {
    return { intent: "ajuda", documentNumber: null };
  }
  return { intent: "desconhecida", documentNumber: null };
}

export interface DayStateSummary {
  pendingMovements: number;
  reconciledMovements: number;
  pendingProposals: number;
}

export function formatDayState(summary: DayStateSummary): string {
  return [
    "Estado da conciliação agora:",
    `• ${summary.pendingMovements} movimento(s) pendente(s)`,
    `• ${summary.reconciledMovements} conciliado(s)`,
    `• ${summary.pendingProposals} proposta(s) aguardando decisão na plataforma`,
    "Nada é baixado por aqui — confirmação só logado na plataforma."
  ].join("\n");
}

export interface TitleLookupResult {
  found: boolean;
  documentNumber: string;
  statusLabel: string | null;
  amountMinor: number | null;
  dueDate: string | null;
}

export function formatTitleLookup(result: TitleLookupResult): string {
  if (!result.found) {
    return `Não encontrei o título/documento ${result.documentNumber} neste workspace. Confira o número ou veja na plataforma.`;
  }
  const amount = result.amountMinor == null ? "" :
    ` de ${(result.amountMinor / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}`;
  const due = result.dueDate ? `, vencimento ${result.dueDate}` : "";
  return `Título ${result.documentNumber}${amount}${due}: ${result.statusLabel ?? "sem status"}.`;
}

export const WHATSAPP_HELP = [
  "Sou a Rubi. Por aqui eu leio e respondo — nada é baixado pela conversa.",
  "Pergunte: “estado do dia”, “título 00054917 já baixou?” ou “propostas aguardando”.",
  "Também pode enviar OFX, foto ou PDF: arquivo na pasta certa e te digo o que entendi."
].join("\n");

export const WHATSAPP_UNKNOWN_PHONE =
  "Este número ainda não está autorizado neste workspace. Peça ao responsável da empresa para cadastrar seu celular na plataforma, na área da Rubi, e confirme com o código que ele te passar.";

export interface OfxInspection {
  isOfx: boolean;
  movementCount: number;
  competence: string | null;
  bankFolder: string | null;
  bankMapped: boolean;
}

/** Lê o OFX sem importar: competência, banco e contagem para arquivar/responder. */
export function inspectOfx(bytes: Uint8Array, filename: string, mappedBanks: string[]): OfxInspection {
  let text = "";
  try { text = decodeImportText(bytes); } catch { return { isOfx: false, movementCount: 0, competence: null, bankFolder: null, bankMapped: false }; }
  const parsed = parseOfx(text, filename);
  const isOfx = /<OFX[\s>]/i.test(text);
  const bankName = parsed.metadata?.bankName ?? "";
  const bankCode = parsed.metadata?.bankId ?? "";
  // Banco só do conteúdo do OFX — nome do arquivo nunca decide pasta.
  const folder = canonicalKnownBankFolder(`${bankName} ${bankCode}`.trim());
  const mapped = folder !== null && mappedBanks.includes(folder);
  return {
    isOfx,
    movementCount: parsed.records.length,
    competence: statementCompetence(parsed.records.map((r) => r.date)) ?? null,
    bankFolder: mapped ? folder : null,
    bankMapped: mapped
  };
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export interface DailyAuditFacts {
  dateLabel: string;
  whatsappQuestions: number;
  whatsappRefusals: number;
  filesArchived: number;
  filesDuplicated: number;
  proposalsPending: number;
  proposalsOlderThan7Days: number;
  operatorDecisions: number;
  pendingMovements: number;
  reconciledMovements: number;
}

export function dailyAuditAnomalies(facts: DailyAuditFacts): string[] {
  const anomalies: string[] = [];
  if (facts.whatsappRefusals > 0) anomalies.push(`${facts.whatsappRefusals} recusa(s) de acesso no WhatsApp`);
  if (facts.proposalsOlderThan7Days > 0) anomalies.push(`${facts.proposalsOlderThan7Days} proposta(s) aguardando há mais de 7 dias`);
  if (facts.filesDuplicated > 0) anomalies.push(`${facts.filesDuplicated} arquivo(s) duplicado(s) recebido(s)`);
  return anomalies;
}

export function formatDailyAuditSummary(facts: DailyAuditFacts): string {
  const anomalies = dailyAuditAnomalies(facts);
  return [
    `Auditoria diária da Rubi · ${facts.dateLabel}`,
    `Conciliação: ${facts.pendingMovements} pendente(s), ${facts.reconciledMovements} conciliado(s).`,
    `WhatsApp: ${facts.whatsappQuestions} pergunta(s), ${facts.whatsappRefusals} recusa(s), ${facts.filesArchived} arquivo(s) arquivado(s), ${facts.filesDuplicated} duplicado(s).`,
    `Propostas: ${facts.proposalsPending} aguardando (${facts.proposalsOlderThan7Days} há mais de 7 dias). Decisões do operador no período: ${facts.operatorDecisions}.`,
    anomalies.length ? `Atenção: ${anomalies.join("; ")}.` : "Sem anomalia nova.",
    "Nada foi executado — achado vira revisão na plataforma."
  ].join("\n");
}

/** Horário local já chegou? Configurável por workspace, padrão 09:30 Bahia. */
export function isDailyAuditDue(now: Date, localTime: string, timezone: string): boolean {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone, hour: "2-digit", minute: "2-digit", hour12: false
    }).format(now);
    return parts >= localTime.slice(0, 5);
  } catch {
    return false;
  }
}

