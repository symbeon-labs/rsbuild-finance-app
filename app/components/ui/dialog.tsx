"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { dialogKeyAction } from "@/lib/ui/dialog-keyboard";

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((element) => {
    if (element.getAttribute("aria-hidden") === "true") return false;
    return element.tabIndex !== -1;
  });
}

/** Escape fecha, Tab fica preso e o foco volta ao gatilho ao desmontar. */
export function useDialogBehavior(open: boolean, onClose: () => void, containerRef: RefObject<HTMLElement | null>) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = containerRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    // Foco sem rolar: focar o primeiro botão (ações, no fim) fazia o
    // navegador rolar o diálogo e o título nascia cortado acima da tela.
    if (root) root.scrollTop = 0;
    root?.focus({ preventScroll: true });

    function onKeyDown(event: KeyboardEvent) {
      const current = root ? focusableElements(root) : [];
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const index = active ? current.indexOf(active) : -1;
      const action = dialogKeyAction(event.key, event.shiftKey, index <= 0, index === current.length - 1 || current.length === 0);
      if (action === "none") return;
      event.preventDefault();
      event.stopPropagation();
      if (action === "close") {
        onCloseRef.current();
        return;
      }
      const target = action === "focus-first" ? current[0] : current[current.length - 1];
      target?.focus();
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [open, containerRef]);
}

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  labelledBy?: string;
  describedBy?: string;
  children: ReactNode;
  className?: string;
}

export function Dialog({ open, onClose, title, labelledBy, describedBy, children, className }: DialogProps) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = labelledBy ?? (title ? "rs-dialog-title" : undefined);
  useDialogBehavior(open, onClose, ref);
  if (!open) return null;

  // Portal no body: ancestral com transform/filter prenderia o fixed
  // dentro da página, obrigando a rolar para encontrar o diálogo.
  return createPortal(
    <div
      className="rs-dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        className={className ? `rs-dialog ${className}` : "rs-dialog"}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={describedBy}
        tabIndex={-1}
      >
        {title ? <h2 id={titleId} className="rs-dialog-title">{title}</h2> : null}
        {children}
      </div>
    </div>,
    document.body
  );
}
