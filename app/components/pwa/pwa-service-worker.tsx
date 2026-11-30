"use client";

import { useEffect, useRef, useState } from "react";

export function PwaServiceWorker() {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const refreshAfterUpdate = useRef(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

    let registration: ServiceWorkerRegistration | undefined;

    const onControllerChange = () => {
      if (refreshAfterUpdate.current) window.location.reload();
    };

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((currentRegistration) => {
        registration = currentRegistration;
        if (registration.waiting) setWaitingWorker(registration.waiting);

        registration.addEventListener("updatefound", () => {
          const installing = registration?.installing;
          if (!installing) return;

          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              setWaitingWorker(installing);
            }
          });
        });

        void registration.update().catch(() => {
          // Update checks are best-effort; the active app remains usable.
        });
      })
      .catch(() => {
        // PWA enhancement must never block the authenticated application.
      });

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  if (!waitingWorker) return null;

  return (
    <aside className="pwa-update-notice" role="status" aria-live="polite">
      <span>Uma atualização do RSBUILD está pronta.</span>
      <button
        type="button"
        onClick={() => {
          refreshAfterUpdate.current = true;
          waitingWorker.postMessage({ type: "RSBUILD_SKIP_WAITING" });
          setWaitingWorker(null);
        }}
      >
        Atualizar aplicativo
      </button>
    </aside>
  );
}
