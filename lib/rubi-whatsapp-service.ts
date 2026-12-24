import "server-only";
import { randomUUID } from "node:crypto";
import { getAdminClient } from "./supabase/admin";
import { canonicalBankFolder } from "./document-bank-folder";
import type { WhatsAppConfig, WhatsAppIdentityStatus, WhatsAppScope } from "./rubi-whatsapp";
import type { WhatsAppPorts } from "./rubi-whatsapp-core";
import { ACKNOWLEDGED_AGGREGATE_CATEGORY_LIKE } from "./reconciled-counter";

export { processWhatsAppMessage } from "./rubi-whatsapp-core";
export type { WhatsAppIdentity, WhatsAppPorts, ArchiveOutcome, ProcessOutcome } from "./rubi-whatsapp-core";

/** Adaptador real: Supabase service_role + Graph API oficial. */
export function createWhatsAppPorts(config: WhatsAppConfig): WhatsAppPorts | null {
  const admin = getAdminClient();
  if (!admin) return null;
  const graph = "https://graph.facebook.com/v21.0";
  const authHeaders = { Authorization: `Bearer ${config.accessToken}` };

  return {
    async claimMessage(msg) {
      const { error } = await admin.from("rubi_whatsapp_messages").insert({
        wa_message_id: msg.waMessageId, kind: msg.kind, status: "received"
      });
      return !error;
    },
    async findIdentity(phoneE164) {
      const { data } = await admin.from("rubi_whatsapp_identities")
        .select("id, organization_id, display_name, role, scopes, status, optin_code_hash, optin_expires_at, organizations!inner(slug, execution_environment)")
        .eq("phone_e164", phoneE164).neq("status", "revoked").maybeSingle();
      if (!data) return null;
      const org = Array.isArray(data.organizations) ? data.organizations[0] : data.organizations;
      return {
        id: data.id, organizationId: data.organization_id,
        organizationSlug: org?.slug ?? "", organizationEnvironment: org?.execution_environment ?? null,
        displayName: data.display_name, role: data.role,
        scopes: (data.scopes ?? []) as WhatsAppScope[],
        status: data.status as WhatsAppIdentityStatus,
        optinCodeHash: data.optin_code_hash, optinExpiresAt: data.optin_expires_at
      };
    },
    async activateIdentity(identityId) {
      await admin.from("rubi_whatsapp_identities")
        .update({ status: "active", opt_in_at: new Date().toISOString(), optin_code_hash: null, updated_at: new Date().toISOString() })
        .eq("id", identityId).eq("status", "pending_optin");
    },
    async dayState(organizationId) {
      const count = async (table: string, column: string, value: string) => {
        const { count: total } = await admin.from(table)
          .select("id", { count: "exact", head: true })
          .eq("organization_id", organizationId).eq(column, value);
        return total ?? 0;
      };
      const aggregateCount = async () => {
        const { count: total } = await admin.from("financial_records")
          .select("id", { count: "exact", head: true })
          .eq("organization_id", organizationId).eq("status", "ignorado")
          .like("category", ACKNOWLEDGED_AGGREGATE_CATEGORY_LIKE);
        return total ?? 0;
      };
      const [pendingMovements, reconciledStatus, aggregates, pendingProposals] = await Promise.all([
        count("financial_records", "status", "pendente"),
        count("financial_records", "status", "conciliado"),
        aggregateCount(),
        count("agent_action_proposals", "status", "pending")
      ]);
      // Fonte única: agregado reconhecido conta como conciliado.
      return { pendingMovements, reconciledMovements: reconciledStatus + aggregates, pendingProposals };
    },
    async lookupTitle(organizationId, documentNumber) {
      const digits = documentNumber.replace(/\D/g, "");
      for (const table of ["receivable_titles", "payable_titles"] as const) {
        const { data } = await admin.from(table)
          .select("document_number, amount_minor, due_date, status")
          .eq("organization_id", organizationId).eq("document_number", digits).limit(1).maybeSingle();
        if (data) {
          return {
            found: true, documentNumber: digits,
            statusLabel: titleStatusLabel(String(data.status ?? "")),
            amountMinor: data.amount_minor == null ? null : Number(data.amount_minor),
            dueDate: data.due_date ?? null
          };
        }
      }
      return { found: false, documentNumber: digits, statusLabel: null, amountMinor: null, dueDate: null };
    },
    async downloadMedia(mediaId) {
      try {
        const meta = await fetch(`${graph}/${mediaId}`, { headers: authHeaders });
        if (!meta.ok) return null;
        const body = await meta.json() as { url?: string; mime_type?: string };
        if (!body.url) return null;
        const file = await fetch(body.url, { headers: authHeaders });
        if (!file.ok) return null;
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (bytes.length === 0 || bytes.length > 25 * 1024 * 1024) return null;
        return { bytes, mimeType: body.mime_type ?? "application/octet-stream" };
      } catch { return null; }
    },
    async mappedBanks(organizationId) {
      const { data } = await admin.from("financial_accounts")
        .select("institution, bank_code, is_active")
        .eq("organization_id", organizationId).eq("is_active", true).limit(200);
      const folders = new Set<string>();
      for (const row of data ?? []) {
        const folder = canonicalBankFolder(`${row.institution ?? ""} ${row.bank_code ?? ""}`.trim());
        if (folder) folders.add(folder);
      }
      return [...folders];
    },
    async archiveDocument(input) {
      const { data: existing } = await admin.from("organization_documents")
        .select("id").eq("organization_id", input.organizationId)
        .eq("file_sha256", input.sha256).maybeSingle();
      if (existing) return { archived: false, duplicate: true, folderLabel: null, reason: "duplicate_hash" };
      const docPath = `${input.organizationId}/documents/${randomUUID()}/${input.filename}`;
      const { error: uploadError } = await admin.storage.from("rsbuild-data-intake")
        .upload(docPath, new Blob([input.bytes as BlobPart], { type: input.mimeType }),
          { contentType: input.mimeType, upsert: false });
      if (uploadError) return { archived: false, duplicate: false, folderLabel: null, reason: "upload_failed" };
      const { error: insertError } = await admin.from("organization_documents").insert({
        organization_id: input.organizationId, origin_module: "finance",
        document_type: "financial_support", original_filename: input.filename,
        storage_bucket: "rsbuild-data-intake", storage_path: docPath,
        media_type: input.mimeType, file_size_bytes: input.bytes.length,
        file_sha256: input.sha256, financial_competence: input.competence,
        financial_document_role: input.role, uploaded_by: null
      });
      if (insertError) {
        await admin.storage.from("rsbuild-data-intake").remove([docPath]);
        return { archived: false, duplicate: false, folderLabel: null, reason: "insert_failed" };
      }
      const month = input.competence?.slice(0, 7);
      return { archived: true, duplicate: false, folderLabel: month ? `Documentos ${month}` : "Documentos", reason: null };
    },
    async audit(organizationId, eventType, metadata) {
      if (!organizationId) return;
      await admin.from("audit_events").insert({
        organization_id: organizationId, actor_id: null, event_type: eventType,
        entity_type: "rubi_whatsapp", entity_id: "canal_whatsapp", metadata, actor_kind: "agent"
      });
    },
    async finishMessage(waMessageId, status, intent, organizationId, identityId) {
      await admin.from("rubi_whatsapp_messages")
        .update({ status, intent, organization_id: organizationId, identity_id: identityId })
        .eq("wa_message_id", waMessageId);
    },
    async sendText(toPhoneE164, text) {
      try {
        const response = await fetch(`${graph}/${config.phoneNumberId}/messages`, {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            messaging_product: "whatsapp", to: toPhoneE164.replace("+", ""),
            type: "text", text: { body: text.slice(0, 4000) }
          })
        });
        return response.ok;
      } catch { return false; }
    }
  };
}

function titleStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    pendente: "em aberto", open: "em aberto", parcial: "parcialmente baixado",
    partially_paid: "parcialmente baixado", baixado: "baixado", paid: "baixado",
    recebido: "recebido", cancelado: "cancelado", cancelled: "cancelado"
  };
  return labels[status] ?? status;
}
