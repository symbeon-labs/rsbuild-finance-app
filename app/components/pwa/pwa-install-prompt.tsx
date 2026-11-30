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

export function PwaInstallPrompt() {
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [visible, setVisible] = useState(false);
  const iosDialogRef = useRef<HTMLElement>(null);
  useDialogBehavior(showIosGuide, () => setShowIosGuide(false), iosDialogRef);

  function dismiss() {
    try { localStorage.setItem("rsbuild_pwa_install_dismissed", "1"); } catch {}
    setVisible(false);
  }

  useEffect(() => {
    document.documentElement.toggleAttribute("data-pwa-banner", visible);
    return () => document.documentElement.removeAttribute("data-pwa-banner");
  }, [visible]);

  useEffect(() => {
    if (isStandalone()) return;
    try {
      if (localStorage.getItem("rsbuild_pwa_install_dismissed") === "1") return;
    } catch {}

    const ios = isIosDevice();
    setIsIos(ios);
    if (ios) setVisible(true);

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallPromptEvent);
      setVisible(true);
    };
    const onInstalled = () => {
      setVisible(false);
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

  if (!visible || (!installEvent && !isIos)) return null;

  async function handleInstall() {
    if (installEvent) {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      setInstallEvent(null);
      if (choice.outcome === "accepted") setVisible(false);
      return;
    }
    setShowIosGuide(true);
  }

  return (
    <>
      <aside className="pwa-install-prompt" aria-label="Instalação do RSBUILD">
        <div className="pwa-install-copy">
          <strong>Tenha o RSBUILD na tela inicial</strong>
          <span>Acesse sua central de operações como um aplicativo.</span>
        </div>
        <div className="pwa-install-actions">
          <button type="button" className="pwa-install-primary" onClick={handleInstall}>
            {isIos && !installEvent ? "Como instalar" : "Instalar"}
          </button>
          <button type="button" className="pwa-install-dismiss" onClick={dismiss} aria-label="Dispensar aviso de instalação">
            Agora não
          </button>
        </div>
      </aside>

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
