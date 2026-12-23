import {
  classifyIntent, formatDayState, formatTitleLookup, hashOptinCode, inspectOfx,
  sha256Hex, WHATSAPP_HELP, WHATSAPP_UNKNOWN_PHONE,
  type DayStateSummary, type InboundWhatsAppMessage, type TitleLookupResult,
  type WhatsAppConfig, type WhatsAppIdentityStatus, type WhatsAppScope
} from "./rubi-whatsapp";

export interface WhatsAppIdentity {
  id: string;
  organizationId: string;
  organizationSlug: string;
  organizationEnvironment: string | null;
  displayName: string;
  role: string;
  scopes: WhatsAppScope[];
  status: WhatsAppIdentityStatus;
  optinCodeHash: string | null;
  optinExpiresAt: string | null;
}

export interface ArchiveOutcome {
  archived: boolean;
  duplicate: boolean;
  folderLabel: string | null;
  reason: string | null;
}

/** Portas injetáveis: o núcleo governado é testável sem rede nem banco. */
export interface WhatsAppPorts {
  claimMessage(msg: InboundWhatsAppMessage): Promise<boolean>;
  findIdentity(phoneE164: string): Promise<WhatsAppIdentity | null>;
  activateIdentity(identityId: string): Promise<void>;
  dayState(organizationId: string): Promise<DayStateSummary>;
  lookupTitle(organizationId: string, documentNumber: string): Promise<TitleLookupResult>;
  downloadMedia(mediaId: string): Promise<{ bytes: Uint8Array; mimeType: string } | null>;
  mappedBanks(organizationId: string): Promise<string[]>;
  archiveDocument(input: {
    organizationId: string; filename: string; bytes: Uint8Array; mimeType: string;
    sha256: string; competence: string | null; role: "bank_statement" | "supporting_document";
  }): Promise<ArchiveOutcome>;
  audit(organizationId: string | null, eventType: string, metadata: Record<string, unknown>): Promise<void>;
  finishMessage(waMessageId: string, status: string, intent: string | null,
    organizationId: string | null, identityId: string | null): Promise<void>;
  sendText(toPhoneE164: string, text: string): Promise<boolean>;
}

export interface ProcessOutcome { status: string; replied: boolean }

const isQaOrg = (identity: WhatsAppIdentity) =>
  identity.organizationSlug.endsWith("_qa") ||
  identity.organizationSlug.startsWith("rsbuild_qa_") ||
  identity.organizationEnvironment === "qa";

/**
 * Núcleo governado: idempotência → identidade → opt-in → gate QA → escopo →
 * leitura determinística ou arquivamento. Desconhecido/revogado/suspenso
 * recebe só orientação, zero dado. Nada executa baixa/conciliação.
 */
export async function processWhatsAppMessage(
  ports: WhatsAppPorts,
  msg: InboundWhatsAppMessage,
  now: Date = new Date()
): Promise<ProcessOutcome> {
  const claimed = await ports.claimMessage(msg);
  if (!claimed) return { status: "duplicate", replied: false };

  const finish = async (status: string, intent: string | null, identity: WhatsAppIdentity | null, reply: string | null) => {
    let replied = false;
    if (reply) replied = await ports.sendText(msg.fromPhoneE164, reply);
    await ports.finishMessage(msg.waMessageId, status, intent, identity?.organizationId ?? null, identity?.id ?? null);
    await ports.audit(identity?.organizationId ?? null, `rubi.whatsapp.${status}`, {
      kind: msg.kind, intent, executes: false
    });
    return { status, replied };
  };

  const identity = await ports.findIdentity(msg.fromPhoneE164);
  if (!identity || identity.status === "revoked" || identity.status === "suspended") {
    return finish(identity ? "refused_revoked" : "refused_unknown", null, identity, WHATSAPP_UNKNOWN_PHONE);
  }
  if (!isQaOrg(identity)) {
    return finish("refused_environment", null, identity,
      "Este canal ainda está em homologação no ambiente de teste. Nenhum dado foi liberado.");
  }

  const { intent, documentNumber } = classifyIntent(msg.text);

  if (identity.status === "pending_optin") {
    const codeOk = intent === "optin" && documentNumber != null &&
      identity.optinCodeHash === hashOptinCode(documentNumber) &&
      identity.optinExpiresAt != null && new Date(identity.optinExpiresAt) > now;
    if (!codeOk) {
      return finish("refused_optin", intent, identity,
        `Olá, ${identity.displayName}. Para liberar seu acesso, envie: confirmar CÓDIGO — o código que o responsável da empresa te passou.`);
    }
    await ports.activateIdentity(identity.id);
    return finish("answered", "optin", identity,
      `Pronto, ${identity.displayName}: número confirmado. ${WHATSAPP_HELP}`);
  }

  if (msg.kind !== "text") {
    if (!identity.scopes.includes("entrada_documento")) {
      return finish("answered", "documento", identity,
        "Seu acesso por aqui é só de leitura. Para enviar arquivo, peça ao responsável da empresa para liberar a entrada de documentos no seu cadastro.");
    }
    if (!msg.mediaId) return finish("failed", "documento", identity, "Não consegui baixar esse arquivo. Tente enviar de novo.");
    const media = await ports.downloadMedia(msg.mediaId);
    if (!media) return finish("failed", "documento", identity, "Não consegui baixar esse arquivo agora. Tente de novo em instantes.");
    const filename = (msg.filename ?? `whatsapp-${msg.kind}`).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
    const sha256 = sha256Hex(media.bytes);
    const mapped = await ports.mappedBanks(identity.organizationId);
    const ofx = inspectOfx(media.bytes, filename, mapped);
    if (ofx.isOfx && !ofx.bankMapped) {
      return finish("answered", "documento", identity,
        "Recebi o extrato, mas o banco dele ainda não está mapeado neste workspace — não arquivei em pasta inventada. Peça para mapear o banco na plataforma e reenvie.");
    }
    const outcome = await ports.archiveDocument({
      organizationId: identity.organizationId,
      filename,
      bytes: media.bytes,
      mimeType: media.mimeType || msg.mimeType || "application/octet-stream",
      sha256,
      competence: ofx.competence ? `${ofx.competence}-01` : null,
      role: ofx.isOfx ? "bank_statement" : "supporting_document"
    });
    if (outcome.duplicate) {
      return finish("duplicate", "documento", identity,
        "Esse arquivo já estava arquivado neste workspace — nada duplicado.");
    }
    if (!outcome.archived) {
      return finish("failed", "documento", identity, "Recebi o arquivo, mas o arquivamento falhou. Nada foi importado; tente de novo.");
    }
    const understood = ofx.isOfx
      ? `Extrato arquivado em ${outcome.folderLabel ?? "Documentos"}: ${ofx.movementCount} movimento(s) lido(s), competência ${ofx.competence ?? "não identificada"}.`
      : `Arquivo arquivado em ${outcome.folderLabel ?? "Documentos"}.`;
    return finish("archived", "documento", identity,
      `${understood} Arquivar não importa nem baixa nada — a importação e a confirmação acontecem logado na plataforma.`);
  }

  switch (intent) {
    case "ajuda":
      return finish("answered", intent, identity, WHATSAPP_HELP);
    case "estado_dia": {
      if (!identity.scopes.includes("estado_dia")) return finish("answered", intent, identity, "Seu cadastro não inclui o estado do dia. Peça ajuste ao responsável da empresa.");
      return finish("answered", intent, identity, formatDayState(await ports.dayState(identity.organizationId)));
    }
    case "propostas": {
      if (!identity.scopes.includes("propostas") && !identity.scopes.includes("estado_dia")) {
        return finish("answered", intent, identity, "Seu cadastro não inclui propostas. Peça ajuste ao responsável da empresa.");
      }
      const state = await ports.dayState(identity.organizationId);
      return finish("answered", intent, identity,
        `${state.pendingProposals} proposta(s) aguardando decisão na plataforma. Aprovar é só logado — por aqui eu só informo.`);
    }
    case "titulo": {
      if (!identity.scopes.includes("titulo")) return finish("answered", intent, identity, "Seu cadastro não inclui consulta de título. Peça ajuste ao responsável da empresa.");
      if (!documentNumber) return finish("answered", intent, identity, "Me diga o número: por exemplo, “título 00054917 já baixou?”.");
      return finish("answered", intent, identity,
        formatTitleLookup(await ports.lookupTitle(identity.organizationId, documentNumber)));
    }
    default:
      return finish("answered", intent, identity,
        `Não entendi como leitura segura. ${WHATSAPP_HELP}`);
  }
}

