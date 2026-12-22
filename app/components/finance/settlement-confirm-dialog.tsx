"use client";

import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { formatCurrency, type FinancialRecord } from "@/lib/finance";
import type { ReceivableTitle } from "@/lib/reconciliation";
import { formatDatePtBr } from "@/lib/date-format";
import { matchMemory } from "@/lib/match-memory";
import {
  evaluateSettlementAmount,
  parseSettlementAmountInput,
  titleBalanceMinor,
  toMinor
} from "@/lib/title-settlement";

export type PendingSettlement = {
  title: ReceivableTitle;
  record: FinancialRecord;
  amountText: string;
  justification: string;
  busy: boolean;
  error: string;
};

/**
 * Confirmação da baixa individual: valor editável dentro do saldo e do
 * movimento. Exato mostra a memória automática (sem texto manual);
 * parcial/editado é exceção e exige justificativa, que persiste na
 * alocação. Nada é baixado antes do Confirmar.
 */
export function SettlementConfirmDialog({
  pending,
  onChange,
  onConfirm,
  onClose
}: {
  pending: PendingSettlement | null;
  onChange: (next: PendingSettlement) => void;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const amountMinor = pending ? parseSettlementAmountInput(pending.amountText) : null;
  const evaluation = pending
    ? evaluateSettlementAmount({
        amountMinor,
        balanceMinor: titleBalanceMinor(pending.title),
        movementMinor: toMinor(pending.record.amount)
      })
    : null;
  const justificationReady = !evaluation?.exception
    || (pending?.justification.trim().length ?? 0) >= 10;

  return (
    <ConfirmDialog
      open={pending !== null}
      title={evaluation?.exception ? "Confirmar baixa parcial" : "Confirmar baixa"}
      description="Confira título, movimento e valor. Só baixa ao confirmar."
      confirmLabel={pending?.busy ? "Baixando..." : evaluation?.exception ? "Confirmar baixa parcial" : "Confirmar baixa"}
      cancelLabel="Cancelar"
      destructive={false}
      busy={pending?.busy ?? false}
      confirmDisabled={!evaluation?.ok || !justificationReady}
      error={pending?.error || undefined}
      onClose={onClose}
      onConfirm={onConfirm}
    >
      {pending && evaluation ? (
        <div style={{ display: "grid", gap: 12, marginTop: 14, fontSize: 13.5, lineHeight: 1.55 }}>
          <dl style={{ display: "grid", gap: 10, margin: 0 }}>
            <div>
              <dt style={{ fontWeight: 700 }}>Título</dt>
              <dd style={{ margin: 0, color: "var(--muted)" }}>
                {pending.title.customerName} · documento {pending.title.documentNumber || "S/N"} · venc. {formatDatePtBr(pending.title.dueDate)}
                <br />Saldo em aberto: <strong style={{ color: "var(--ink)" }}>{formatCurrency(titleBalanceMinor(pending.title) / 100)}</strong>
              </dd>
            </div>
            <div>
              <dt style={{ fontWeight: 700 }}>Movimento bancário</dt>
              <dd style={{ margin: 0, color: "var(--muted)" }}>
                {formatDatePtBr(pending.record.date)} · {pending.record.bankName || pending.record.source} · {formatCurrency(pending.record.amount)}
                <br />{pending.record.description}
              </dd>
            </div>
          </dl>

          <label style={{ display: "grid", gap: 5, fontWeight: 700 }}>
            Valor da baixa (R$)
            <input
              aria-label="Valor da baixa"
              inputMode="decimal"
              autoComplete="off"
              value={pending.amountText}
              disabled={pending.busy}
              onChange={(event) => onChange({ ...pending, amountText: event.target.value, error: "" })}
              style={{ fontSize: 16, minHeight: 44, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--ink)" }}
            />
            <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: 12.5 }}>
              {evaluation.ok
                ? evaluation.exception
                  ? `Parcial: restam ${formatCurrency(evaluation.remainingTitleMinor / 100)} no título${evaluation.remainingMovementMinor > 0 ? ` e ${formatCurrency(evaluation.remainingMovementMinor / 100)} do movimento seguem pendentes` : ""}.`
                  : "Fecha saldo e movimento: match exato."
                : evaluation.error}
            </span>
          </label>

          {evaluation.exception ? (
            <label style={{ display: "grid", gap: 5, fontWeight: 700 }}>
              Justificativa da baixa parcial *
              <textarea
                aria-label="Justificativa da baixa parcial"
                rows={3}
                value={pending.justification}
                disabled={pending.busy}
                placeholder="Por que baixar parcial/editado? Fica registrada na decisão."
                onChange={(event) => onChange({ ...pending, justification: event.target.value, error: "" })}
                style={{ fontSize: 16, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--ink)", resize: "vertical" }}
              />
              <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: 12.5 }}>
                {justificationReady ? "Justificativa registrada na alocação ao confirmar." : "Mínimo 10 caracteres para liberar o Confirmar."}
              </span>
            </label>
          ) : (
            <div>
              <div style={{ fontWeight: 700 }}>Memória do match</div>
              <div style={{ color: "var(--muted)" }}>{matchMemory(pending.record, pending.title)}</div>
            </div>
          )}
        </div>
      ) : null}
    </ConfirmDialog>
  );
}
