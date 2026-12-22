"use client";

import type { ReactNode } from "react";
import { Dialog } from "./dialog";
import { Button } from "./button";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  /** Resumo estruturado opcional (movimento/título/valor/memória). */
  children?: ReactNode;
  /** Enquanto confirma: botões travados e fechar bloqueado. */
  busy?: boolean;
  /** Confirmação ainda não liberada (ex.: justificativa pendente). */
  confirmDisabled?: boolean;
  /** Erro visível dentro do modal; ele permanece aberto para tentar de novo. */
  error?: string;
  onConfirm: () => void;
  onClose: () => void;
}

/** Substitui window.confirm/alert. Ação destrutiva usa o botão danger. */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancelar",
  destructive = true,
  children,
  busy = false,
  confirmDisabled = false,
  error,
  onConfirm,
  onClose
}: ConfirmDialogProps) {
  const close = () => {
    if (!busy) onClose();
  };
  return (
    <Dialog open={open} onClose={close} title={title} describedBy="rs-confirm-description">
      <p id="rs-confirm-description" className="rs-dialog-description">{description}</p>
      {children}
      {error ? (
        <p role="alert" style={{ margin: "12px 0 0", fontSize: 13.5, lineHeight: 1.55, color: "var(--red, #b42318)" }}>
          {error}
        </p>
      ) : null}
      <div className="rs-dialog-actions">
        {cancelLabel ? (
          <Button variant="secondary" onClick={close} disabled={busy}>{cancelLabel}</Button>
        ) : null}
        <Button
          variant={destructive ? "destructive" : "primary"}
          disabled={busy || confirmDisabled}
          aria-busy={busy || undefined}
          onClick={() => {
            onConfirm();
            // Com children/busy o chamador controla o fechamento (sucesso/erro);
            // sem isso, mantém o comportamento antigo de fechar ao confirmar.
            if (!children && !busy) onClose();
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
