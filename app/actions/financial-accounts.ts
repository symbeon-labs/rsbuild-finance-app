"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { recordAuditEvent } from "@/lib/api/audit";

const ACCOUNT_TYPES = ["checking", "savings", "payment", "investment", "other"] as const;

export type FinancialAccountInput = {
  id?: string;
  name: string;
  institution?: string;
  accountType?: string;
  currency?: string;
  /** Número da conta exatamente como consta no extrato OFX/CSV (ACCTID). */
  externalReference?: string;
  /** Código do banco conforme BANKID do OFX (ex.: "0341" Itaú, "422" Safra). */
  bankCode?: string;
  /** Agência conforme BRANCHID do OFX; deixe vazio quando o extrato não informar. */
  branchId?: string;
  isActive?: boolean;
};

export type FinancialAccountRecord = {
  id: string;
  name: string;
  institution: string | null;
  account_type: string | null;
  currency: string;
  external_reference: string | null;
  bank_code: string | null;
  branch_id: string | null;
  is_active: boolean;
};

function clean(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result ? result.slice(0, max) : null;
}

async function authorize(organizationId: string, write = false) {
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
  if (write && !["owner", "admin", "operator"].includes(membership.role)) {
    return { error: "Seu perfil possui acesso somente para consulta." } as const;
  }
  return { supabase, user } as const;
}

function validate(input: FinancialAccountInput) {
  const name = clean(input.name, 120);
  if (!name || name.length < 2) return { error: "Informe um nome de exibição para a conta." } as const;

  const accountType = clean(input.accountType, 30)?.toLowerCase() ?? "checking";
  if (!ACCOUNT_TYPES.includes(accountType as typeof ACCOUNT_TYPES[number])) {
    return { error: "Tipo de conta inválido." } as const;
  }
  const currency = clean(input.currency, 3)?.toUpperCase() ?? "BRL";
  if (!/^[A-Z]{3}$/.test(currency)) return { error: "Moeda deve ser um código ISO de 3 letras." } as const;

  return {
    value: {
      name,
      institution: clean(input.institution, 120),
      account_type: accountType,
      currency,
      external_reference: clean(input.externalReference, 60),
      bank_code: clean(input.bankCode, 20),
      branch_id: clean(input.branchId, 30),
      is_active: input.isActive !== false
    }
  } as const;
}

export async function listFinancialAccounts(organizationId: string, includeInactive = false) {
  const auth = await authorize(organizationId);
  if ("error" in auth) return { ok: false as const, error: auth.error, accounts: [] as FinancialAccountRecord[] };

  let query = auth.supabase
    .from("financial_accounts")
    .select("id, name, institution, account_type, currency, external_reference, bank_code, branch_id, is_active")
    .eq("organization_id", organizationId)
    .order("is_active", { ascending: false })
    .order("institution", { ascending: true })
    .order("name", { ascending: true });
  if (!includeInactive) query = query.eq("is_active", true);

  const { data, error } = await query;
  if (error) return { ok: false as const, error: "Não foi possível carregar as contas bancárias.", accounts: [] as FinancialAccountRecord[] };
  return { ok: true as const, accounts: (data ?? []) as FinancialAccountRecord[] };
}

export async function saveFinancialAccount(organizationId: string, input: FinancialAccountInput) {
  const auth = await authorize(organizationId, true);
  if ("error" in auth) return { ok: false as const, error: auth.error };
  const validated = validate(input);
  if ("error" in validated) return { ok: false as const, error: validated.error };

  const payload = { ...validated.value, organization_id: organizationId, updated_at: new Date().toISOString() };

  if (input.id) {
    const { data, error } = await auth.supabase
      .from("financial_accounts")
      .update(payload)
      .eq("id", input.id)
      .eq("organization_id", organizationId)
      .select("id")
      .maybeSingle();
    if (error) {
      return { ok: false as const, error: error.code === "23505" ? "Já existe uma conta com este código de banco e número de conta nesta organização." : "Não foi possível atualizar a conta." };
    }
    if (!data) return { ok: false as const, error: "Conta não encontrada ou sem permissão para alteração." };
    await recordAuditEvent({
      organizationId, actorId: auth.user.id, actorEmail: auth.user.email ?? null,
      eventType: "financial_account.updated", entityType: "financial_account", entityId: input.id,
      metadata: { name: validated.value.name, institution: validated.value.institution }
    });
  } else {
    const { data, error } = await auth.supabase
      .from("financial_accounts")
      .insert({ ...payload, created_at: new Date().toISOString() })
      .select("id")
      .single();
    if (error) {
      return { ok: false as const, error: error.code === "23505" ? "Já existe uma conta com este código de banco e número de conta nesta organização." : "Não foi possível criar a conta." };
    }
    await recordAuditEvent({
      organizationId, actorId: auth.user.id, actorEmail: auth.user.email ?? null,
      eventType: "financial_account.created", entityType: "financial_account", entityId: data.id,
      metadata: { name: validated.value.name, institution: validated.value.institution, bankCode: validated.value.bank_code, branchId: validated.value.branch_id }
    });
  }

  revalidatePath("/");
  return { ok: true as const };
}

export async function setFinancialAccountActive(organizationId: string, accountId: string, isActive: boolean) {
  const auth = await authorize(organizationId, true);
  if ("error" in auth) return { ok: false as const, error: auth.error };
  if (typeof isActive !== "boolean") return { ok: false as const, error: "Estado inválido." };

  const { data, error } = await auth.supabase
    .from("financial_accounts")
    .update({ is_active: isActive, updated_at: new Date().toISOString() })
    .eq("id", accountId)
    .eq("organization_id", organizationId)
    .select("id, name")
    .maybeSingle();

  if (error) return { ok: false as const, error: "Não foi possível alterar o status da conta." };
  if (!data) return { ok: false as const, error: "Conta não encontrada ou sem permissão para alteração." };

  await recordAuditEvent({
    organizationId, actorId: auth.user.id, actorEmail: auth.user.email ?? null,
    eventType: isActive ? "financial_account.activated" : "financial_account.deactivated",
    entityType: "financial_account", entityId: accountId,
    metadata: { name: data.name }
  });

  revalidatePath("/");
  return { ok: true as const };
}
