"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useDialogBehavior } from "@/app/components/ui/dialog";
import {
  listFinancialAccounts,
  saveFinancialAccount,
  setFinancialAccountActive,
  type FinancialAccountInput,
  type FinancialAccountRecord
} from "@/app/actions/financial-accounts";

const ACCOUNT_TYPES: Array<[string, string]> = [
  ["checking", "Conta corrente"],
  ["savings", "Poupança"],
  ["payment", "Conta de pagamento"],
  ["investment", "Investimento"],
  ["other", "Outra"]
];

const EMPTY: FinancialAccountInput = {
  name: "",
  institution: "",
  accountType: "checking",
  currency: "BRL",
  externalReference: "",
  bankCode: "",
  branchId: ""
};

/**
 * Painel de contas bancárias da organização — cadastro canônico usado pelo
 * importador OFX/CSV para vincular movimentos automaticamente.
 */
export function BankAccountsPanel({ organizationId }: { organizationId: string }) {
  const [accounts, setAccounts] = useState<FinancialAccountRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<(FinancialAccountInput & { id?: string }) | null>(null);
  const [saving, setSaving] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogBehavior(editing !== null, () => setEditing(null), dialogRef);

  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    const result = await listFinancialAccounts(organizationId, true);
    if (result.ok) setAccounts(result.accounts);
    else setError(result.error ?? "Não foi possível carregar as contas bancárias.");
    setLoading(false);
  }, [organizationId]);

  useEffect(() => { void refresh(); }, [refresh]);

  function update<K extends keyof FinancialAccountInput>(key: K, value: FinancialAccountInput[K]) {
    setEditing((current) => current ? { ...current, [key]: value } : current);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    setSaving(true); setError(""); setNotice("");
    const result = await saveFinancialAccount(organizationId, editing);
    setSaving(false);
    if (!result.ok) { setError(result.error ?? "Não foi possível salvar a conta."); return; }
    setEditing(null); setNotice("Conta bancária salva com sucesso."); await refresh();
  }

  async function toggleActive(account: FinancialAccountRecord) {
    setError(""); setNotice("");
    const result = await setFinancialAccountActive(organizationId, account.id, !account.is_active);
    if (!result.ok) { setError(result.error ?? "Não foi possível alterar o status da conta."); return; }
    setNotice(account.is_active ? "Conta desativada." : "Conta reativada."); await refresh();
  }

  const activeCount = accounts.filter((a) => a.is_active).length;

  return <section style={{ display: "grid", gap: 12 }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <div>
        <strong style={{ fontSize: 12, color: "var(--ink)" }}>CONTAS BANCÁRIAS</strong>
        <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--muted)" }}>
          {activeCount} ativa{activeCount === 1 ? "" : "s"} de {accounts.length} · usadas para vincular extratos automaticamente
        </p>
      </div>
      <button type="button" className="primary-button" onClick={() => { setEditing({ ...EMPTY }); setError(""); }} style={{ fontSize: 12, padding: "8px 12px" }}>＋ Nova conta</button>
    </div>

    {notice && <div role="status" style={{ fontSize: 12, color: "var(--green-text,#047857)" }}>{notice}</div>}
    {error && <div role="alert" style={{ fontSize: 12, color: "var(--red,#B91C1C)" }}>{error}</div>}

    <div style={{ display: "grid", gap: 6, maxHeight: 280, overflowY: "auto" }}>
      {!loading && accounts.length === 0 && (
        <div style={{ padding: 18, textAlign: "center", border: "1px dashed var(--line)", borderRadius: 8, color: "var(--muted)", fontSize: 11 }}>
          Nenhuma conta cadastrada. Cadastre as contas para que os extratos OFX sejam vinculados automaticamente.
        </div>
      )}
      {accounts.map((account) => (
        <article key={account.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "9px 10px", border: "1px solid var(--line)", borderRadius: 7, background: "var(--surface)", opacity: account.is_active ? 1 : 0.55 }}>
          <div style={{ minWidth: 0 }}>
            <strong style={{ display: "block", fontSize: 12.5, color: "var(--ink)", overflowWrap: "anywhere" }}>{account.name}</strong>
            <span style={{ display: "block", fontSize: 9, color: "var(--muted)", marginTop: 3 }}>
              {[account.institution, account.bank_code ? `Banco ${account.bank_code}` : null, account.branch_id ? `Ag. ${account.branch_id}` : null, account.external_reference ? `Conta ${account.external_reference}` : "Sem nº de conta"].filter(Boolean).join(" · ")}
            </span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 7, flexShrink: 0 }}>
            <span style={{ fontSize: 8, fontWeight: 700, color: account.is_active ? "var(--green-text,#047857)" : "var(--muted)" }}>{account.is_active ? "ATIVA" : "INATIVA"}</span>
            <button type="button" className="secondary-button" onClick={() => setEditing({
              id: account.id, name: account.name, institution: account.institution ?? "",
              accountType: account.account_type ?? "checking", currency: account.currency,
              externalReference: account.external_reference ?? "", bankCode: account.bank_code ?? "",
              branchId: account.branch_id ?? "", isActive: account.is_active
            })} style={{ fontSize: 9, padding: "5px 8px" }}>Editar</button>
            <button type="button" className="secondary-button" onClick={() => void toggleActive(account)} style={{ fontSize: 9, padding: "5px 8px" }}>{account.is_active ? "Desativar" : "Reativar"}</button>
          </div>
        </article>
      ))}
    </div>

    {editing && (
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Cadastro de conta bancária" style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(15,15,15,.55)", display: "grid", placeItems: "center", padding: 14 }} onMouseDown={(e) => { if (e.target === e.currentTarget) setEditing(null); }}>
        <form onSubmit={submit} style={{ width: "min(100%,560px)", maxHeight: "92vh", overflowY: "auto", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 12, padding: 18, display: "grid", gap: 10, boxShadow: "0 18px 60px rgba(0,0,0,.22)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <span style={{ fontSize: 9, color: "var(--rsbuild-terracotta)", fontWeight: 800, letterSpacing: ".08em" }}>CONTA BANCÁRIA</span>
              <h3 style={{ margin: "4px 0 0", fontSize: 16 }}>{editing.id ? "Editar conta" : "Nova conta"}</h3>
            </div>
            <button type="button" className="secondary-button" onClick={() => setEditing(null)}>Fechar</button>
          </div>

          <label style={labelStyle}>Nome de exibição<input required value={editing.name ?? ""} onChange={(e) => update("name", e.target.value)} maxLength={120} placeholder="Ex.: Itaú Frente ALS" style={fieldStyle} /></label>
          <label style={labelStyle}>Instituição<input value={editing.institution ?? ""} onChange={(e) => update("institution", e.target.value)} maxLength={120} placeholder="Ex.: Itaú Unibanco" style={fieldStyle} /></label>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 9 }}>
            <label style={labelStyle}>Cód. banco (BANKID)<input value={editing.bankCode ?? ""} onChange={(e) => update("bankCode", e.target.value)} maxLength={20} placeholder="0341" style={fieldStyle} /></label>
            <label style={labelStyle}>Agência (BRANCHID)<input value={editing.branchId ?? ""} onChange={(e) => update("branchId", e.target.value)} maxLength={30} placeholder="7421" style={fieldStyle} /></label>
            <label style={labelStyle}>Nº da conta (ACCTID)<input value={editing.externalReference ?? ""} onChange={(e) => update("externalReference", e.target.value)} maxLength={60} placeholder="7421996567" style={fieldStyle} /></label>
          </div>
          <p style={{ margin: 0, fontSize: 9, color: "var(--muted)" }}>
            Use exatamente os identificadores do arquivo OFX para que a vinculação automática funcione. Sem eles, a conta serve apenas como referência manual.
          </p>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 9 }}>
            <label style={labelStyle}>Tipo
              <select value={editing.accountType ?? "checking"} onChange={(e) => update("accountType", e.target.value)} style={fieldStyle}>
                {ACCOUNT_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label style={labelStyle}>Moeda<input value={editing.currency ?? "BRL"} onChange={(e) => update("currency", e.target.value.toUpperCase())} maxLength={3} style={fieldStyle} /></label>
          </div>

          {error && <div role="alert" style={{ fontSize: 12, color: "var(--red,#B91C1C)" }}>{error}</div>}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button type="button" className="secondary-button" onClick={() => setEditing(null)}>Cancelar</button>
            <button type="submit" className="primary-button" disabled={saving}>{saving ? "Salvando…" : "Salvar conta"}</button>
          </div>
        </form>
      </div>
    )}
  </section>;
}

const labelStyle: React.CSSProperties = { display: "grid", gap: 5, fontSize: 12, fontWeight: 650, color: "var(--muted)" };
const fieldStyle: React.CSSProperties = { width: "100%", minWidth: 0, minHeight: 36, padding: "7px 9px", border: "1px solid var(--line)", borderRadius: 6, background: "var(--bg)", color: "var(--ink)", fontSize: 11 };
