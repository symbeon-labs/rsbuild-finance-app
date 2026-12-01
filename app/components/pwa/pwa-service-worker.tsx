"use client";

import { useEffect } from "react";

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;
const SAFE_RELOAD_DELAY_MS = 3000;

function hasActiveCriticalOperation() {
  return document.documentElement.dataset.rsbuildCriticalOperation === "true" ||
    document.querySelector('[data-rsbuild-critical-operation="true"]') !== null;
}

export function PwaServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

    let registration: ServiceWorkerRegistration | undefined;
    let updatePending = false;
    let reloadTimer: number | undefined;
    const hadController = Boolean(navigator.serviceWorker.controller);

    const applyWaitingUpdate = () => {
      if (document.visibilityState !== "visible" || !registration?.waiting) return;
      registration.waiting.postMessage({ type: "RSBUILD_SKIP_WAITING" });
    };

    const scheduleSafeReload = () => {
      if (!updatePending || document.visibilityState !== "visible" || hasActiveCriticalOperation()) return;
      if (reloadTimer !== undefined) window.clearTimeout(reloadTimer);

      reloadTimer = window.setTimeout(() => {
        reloadTimer = undefined;
        if (updatePending && document.visibilityState === "visible" && !hasActiveCriticalOperation()) {
          window.location.reload();
        }
      }, SAFE_RELOAD_DELAY_MS);
    };

    const onControllerChange = () => {
      if (!hadController) return;
      updatePending = true;
      scheduleSafeReload();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        applyWaitingUpdate();
        scheduleSafeReload();
        void registration?.update().catch(() => undefined);
      }
    };

    const onCriticalOperationChange = (event: Event) => {
      const detail = (event as CustomEvent<{ active?: boolean }>).detail;
      document.documentElement.dataset.rsbuildCriticalOperation = detail?.active ? "true" : "false";
      if (detail?.active) {
        if (reloadTimer !== undefined) window.clearTimeout(reloadTimer);
        reloadTimer = undefined;
      } else {
        applyWaitingUpdate();
        scheduleSafeReload();
      }
    };

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("rsbuild:critical-operation", onCriticalOperationChange);

    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((currentRegistration) => {
        registration = currentRegistration;
        applyWaitingUpdate();

        registration.addEventListener("updatefound", () => {
          const installing = registration?.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              applyWaitingUpdate();
            }
          });
        });

        void registration.update().catch(() => undefined);
      })
      .catch(() => {
        // PWA enhancement must never block the authenticated application.
      });

    const updateInterval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void registration?.update().catch(() => undefined);
      }
    }, UPDATE_CHECK_INTERVAL_MS);

    return () => {
      window.clearInterval(updateInterval);
      if (reloadTimer !== undefined) window.clearTimeout(reloadTimer);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("rsbuild:critical-operation", onCriticalOperationChange);
    };
  }, []);

  return null;
}
