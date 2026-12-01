"use client";

let activeOperations = 0;

/**
 * Keeps the PWA from reloading while a financial workflow is in flight.
 * A counter prevents overlapping operations from clearing one another's guard.
 */
export async function withCriticalOperation<T>(
  label: string,
  operation: () => Promise<T>
): Promise<T> {
  const isBrowser = typeof window !== "undefined" && typeof document !== "undefined";
  if (isBrowser) {
    activeOperations += 1;
    if (activeOperations === 1) {
      document.documentElement.dataset.rsbuildCriticalOperation = "true";
      window.dispatchEvent(
        new CustomEvent("rsbuild:critical-operation", {
          detail: { active: true, label }
        })
      );
    }
  }

  try {
    return await operation();
  } finally {
    if (isBrowser) {
      activeOperations = Math.max(0, activeOperations - 1);
      if (activeOperations === 0) {
        delete document.documentElement.dataset.rsbuildCriticalOperation;
        window.dispatchEvent(
          new CustomEvent("rsbuild:critical-operation", {
            detail: { active: false, label }
          })
        );
      }
    }
  }
}

/** Test isolation only; does not alter the browser's current operation state. */
export function getActiveCriticalOperationCount(): number {
  return activeOperations;
}
