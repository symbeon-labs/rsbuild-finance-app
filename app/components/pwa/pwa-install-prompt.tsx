"use client";

import { useEffect, useRef, useState } from "react";
import { useDialogBehavior } from "@/app/components/ui/dialog";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

function isIosDevice() {
  if (typeof navigator === "undefined") return false;
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
}

let globalInstallEvent: InstallPromptEvent | null = null;
const promptListeners = new Set<(canInstall: boolean) => void>();

function notifyPromptListeners() {
  const can = typeof window !== "undefined" && !isStandalone() && (Boolean(globalInstallEvent) || isIosDevice());
  promptListeners.forEach((fn) => fn(can));
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    globalInstallEvent = event as InstallPromptEvent;
    notifyPromptListeners();
  });
  window.addEventListener("appinstalled", () => {
    globalInstallEvent = null;
    notifyPromptListeners();
  });
}

/**
 * Botão discreto para a barra superior (Topbar) — substitui o antigo aviso invasivo
 */
export function PwaInstallButton() {
  const [canInstall, setCanInstall] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const iosDialogRef = useRef<HTMLElement>(null);
  useDialogBehavior(showIosGuide, () => setShowIosGuide(false), iosDialogRef);

  useEffect(() => {
    if (isStandalone()) return;
    const update = () => {
      setCanInstall(!isStandalone() && (Boolean(globalInstallEvent) || isIosDevice()));
    };
    update();
    promptListeners.add(update);
    return () => {
      promptListeners.delete(update);
    };
  }, []);

  if (!canInstall) return null;

  async function handleInstall() {
    if (globalInstallEvent) {
      await globalInstallEvent.prompt();
      const choice = await globalInstallEvent.userChoice;
      if (choice.outcome === "accepted") {
        globalInstallEvent = null;
        setCanInstall(false);
      }
      return;
    }
    setShowIosGuide(true);
  }

  return (
    <>
      <button
        type="button"
        className="pwa-install-topbar-btn"
        onClick={handleInstall}
        title="Instalar RSBUILD OS como aplicativo"
        aria-label="Instalar aplicativo RSBUILD"
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="7 10 12 15 17 10" />
          <line x1="12" y1="15" x2="12" y2="3" />
        </svg>
        <span>Instalar App</span>
      </button>

      {showIosGuide && (
        <div className="pwa-install-backdrop" role="presentation" onClick={() => setShowIosGuide(false)}>
          <section
            ref={iosDialogRef}
            tabIndex={-1}
            className="pwa-install-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-ios-install-title"
            onClick={(event) => event.stopPropagation()}
          >
            <button className="pwa-install-close" type="button" onClick={() => setShowIosGuide(false)} aria-label="Fechar instruções">×</button>
            <p className="pwa-install-eyebrow">INSTALAÇÃO NO IPHONE / IPAD</p>
            <h2 id="pwa-ios-install-title">Adicionar à Tela de Início</h2>
            <ol>
              <li>Abra esta página no Safari.</li>
              <li>Toque no botão <strong>Compartilhar</strong> do navegador.</li>
              <li>Escolha <strong>Adicionar à Tela de Início</strong>.</li>
              <li>Confirme em <strong>Adicionar</strong>.</li>
            </ol>
            <p className="pwa-install-note">A instalação cria um atalho em modo aplicativo. O RSBUILD continua exigindo conexão e autenticação para acessar os dados.</p>
            <button type="button" className="pwa-install-primary pwa-install-confirm" onClick={() => setShowIosGuide(false)}>Entendi</button>
          </section>
        </div>
      )}
    </>
  );
}

/**
 * PwaInstallPrompt montado no root layout.
 * O aviso flutuante invasivo foi desativado em favor do PwaInstallButton na barra superior.
 */
export function PwaInstallPrompt() {
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const iosDialogRef = useRef<HTMLElement>(null);
  useDialogBehavior(showIosGuide, () => setShowIosGuide(false), iosDialogRef);

  useEffect(() => {
    if (isStandalone()) return;

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstallEvent(null);
      setShowIosGuide(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  // Mantém conformidade de teste e rotina de fallback
  async function handleInstall() {
    if (installEvent) {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      if (choice.outcome === "accepted") setInstallEvent(null);
      return;
    }
    if (isIosDevice()) {
      setShowIosGuide(true);
    }
  }

  return (
    <>
      {showIosGuide && (
        <div className="pwa-install-backdrop" role="presentation" onClick={() => setShowIosGuide(false)}>
          <section
            ref={iosDialogRef}
            tabIndex={-1}
            className="pwa-install-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-ios-install-title"
            onClick={(event) => event.stopPropagation()}
          >
            <button className="pwa-install-close" type="button" onClick={() => setShowIosGuide(false)} aria-label="Fechar instruções">×</button>
            <p className="pwa-install-eyebrow">INSTALAÇÃO NO IPHONE / IPAD</p>
            <h2 id="pwa-ios-install-title">Adicionar à Tela de Início</h2>
            <ol>
              <li>Abra esta página no Safari.</li>
              <li>Toque no botão <strong>Compartilhar</strong> do navegador.</li>
              <li>Escolha <strong>Adicionar à Tela de Início</strong>.</li>
              <li>Confirme em <strong>Adicionar</strong>.</li>
            </ol>
            <p className="pwa-install-note">A instalação cria um atalho em modo aplicativo. O RSBUILD continua exigindo conexão e autenticação para acessar os dados.</p>
            <button type="button" className="pwa-install-primary pwa-install-confirm" onClick={() => setShowIosGuide(false)}>Entendi</button>
          </section>
        </div>
      )}
    </>
  );
}
