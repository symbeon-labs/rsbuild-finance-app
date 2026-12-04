"use server";

import { createClient } from "@/lib/supabase/server";
import {
  detectPendingCounterparties,
  type CounterpartySource,
  type PendingCounterparty
} from "@/lib/counterparty-detection";
import { isValidBrazilianDocument } from "@/lib/brazilian-documents";

const MAX_TITLES_PER_SIDE = 5000;

async function authorize(organizationId: string) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { error: "Sessão inválida. Entre novamente." } as const;

  const { data: membership, error } = await supabase
    .from("organization_memberships")
    .select("role")
    .eq("organization_id", organizationId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error || !membership) return { error: "Você não possui acesso a esta organização." } as const;
  return { supabase } as const;
}

/**
 * Cruza clientes/fornecedores observados em títulos financeiros com o
 * cadastro de relacionamentos e retorna os que ainda não foram registrados.
 */
export async function listPendingCounterparties(organizationId: string) {
  const auth = await authorize(organizationId);
  if ("error" in auth) return { ok: false as const, error: auth.error, counterparties: [] as PendingCounterparty[] };

  const [receivableResult, payableResult, relationshipsResult] = await Promise.all([
    auth.supabase
      .from("receivable_titles")
      .select("customer_name, customer_doc")
      .eq("organization_id", organizationId)
      .limit(MAX_TITLES_PER_SIDE),
    auth.supabase
      .from("payable_titles")
      .select("supplier_name, supplier_document")
      .eq("organization_id", organizationId)
      .limit(MAX_TITLES_PER_SIDE),
    auth.supabase
      .from("organization_relationships")
      .select("legal_name, trade_name, document")
      .eq("organization_id", organizationId)
      .limit(2000)
  ]);

  if (receivableResult.error || payableResult.error || relationshipsResult.error) {
    return { ok: false as const, error: "Não foi possível analisar os dados financeiros para detecção de cadastros.", counterparties: [] as PendingCounterparty[] };
  }

  const sources: CounterpartySource[] = [
    ...(receivableResult.data ?? [])
      .filter((row: any) => row.customer_name)
      .map((row: any) => ({ name: String(row.customer_name), document: row.customer_doc ?? null, direction: "receivable" as const })),
    ...(payableResult.data ?? [])
      .filter((row: any) => row.supplier_name)
      .map((row: any) => ({ name: String(row.supplier_name), document: row.supplier_document ?? null, direction: "payable" as const }))
  ];

  const counterparties = detectPendingCounterparties(
    sources,
    (relationshipsResult.data ?? []) as Array<{ legal_name: string | null; trade_name: string | null; document: string | null }>
  );

  return { ok: true as const, counterparties };
}

/**
 * Cadastro rápido de uma contraparte detectada. Documento só é gravado
 * quando passa na validação oficial de CPF/CNPJ — caso contrário o registro
 * é criado sem documento para não bloquear o fluxo.
 */
export async function quickRegisterCounterparty(
  organizationId: string,
  input: { name: string; document?: string | null; suggestedType?: string; occurrences?: number }
) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { ok: false as const, error: "Sessão inválida. Entre novamente." };

  const { data: membership, error: memberError } = await supabase
    .from("organization_memberships")
    .select("role")
    .eq("organization_id", organizationId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (memberError || !membership || !["owner", "admin", "operator"].includes(membership.role)) {
    return { ok: false as const, error: "Seu perfil não possui permissão para cadastrar relacionamentos." };
  }

  const legalName = (input.name ?? "").trim().slice(0, 180);
  if (legalName.length < 2) return { ok: false as const, error: "Nome inválido para cadastro." };

  const rawDoc = (input.document ?? "").trim();
  const document = rawDoc && isValidBrazilianDocument(rawDoc)
    ? rawDoc.replace(/[^0-9A-Za-z]/g, "").toUpperCase()
    : null;

  const suggested = input.suggestedType === "cliente" || input.suggestedType === "fornecedor" ? input.suggestedType : "outros";
  const relationshipTypes = [suggested];

  const { error } = await supabase.from("organization_relationships").insert({
    organization_id: organizationId,
    legal_name: legalName,
    document,
    relationship_types: relationshipTypes,
    status: "active",
    source: "financial_detection",
    notes: `Cadastro rápido a partir de títulos financeiros (${input.occurrences ?? 0} ocorrência(s) observada(s)).`,
    created_by: user.id,
    updated_by: user.id
  });

  if (error) {
    return {
      ok: false as const,
      error: error.code === "23505"
        ? "Já existe um cadastro com este CPF/CNPJ nesta organização."
        : "Não foi possível concluir o cadastro rápido."
    };
  }

  return { ok: true as const };
}
