"use client";

import { useEffect, useRef } from "react";

/**
 * Olhar da Rubi acompanha o ponteiro (mouse ou toque) com suavidade e
 * limite natural, sobre o sprite original: só escreve variáveis CSS
 * (--rubi-gx/--rubi-gy/--rubi-look-tilt) no elemento, sem re-render.
 * Hover/toque sobre ela marca .is-hovered (reação legível no CSS).
 * Reduced-motion: amplitude contida, sem inclinação, nunca congelado.
 * Pausa fora da tela/aba oculta.
 */
export function useRubiGaze<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduced = motionQuery.matches;
    let visible = true;
    let raf = 0;
    let targetX = 0;
    let targetY = 0;
    let currentX = 0;
    let currentY = 0;
    let tracking = false;
    let rect = el.getBoundingClientRect();
    const refreshRect = () => { rect = el.getBoundingClientRect(); };

    const apply = () => {
      const amp = reduced ? 0.4 : 1;
      el.style.setProperty("--rubi-gx", `${(currentX * 3.2 * amp).toFixed(2)}px`);
      el.style.setProperty("--rubi-gy", `${(currentY * 2.2 * amp).toFixed(2)}px`);
      el.style.setProperty("--rubi-look-tilt", reduced ? "0deg" : `${(currentX * 3).toFixed(2)}deg`);
    };

    const tick = () => {
      raf = 0;
      if (!visible || document.hidden) return;
      currentX += (targetX - currentX) * 0.14;
      currentY += (targetY - currentY) * 0.14;
      apply();
      if (Math.abs(targetX - currentX) > 0.002 || Math.abs(targetY - currentY) > 0.002) {
        raf = requestAnimationFrame(tick);
      }
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(tick); };

    const onPointerMove = (event: PointerEvent) => {
      if (!visible || document.hidden) return;
      if (!rect.width) refreshRect();
      if (!rect.width) return;
      const dx = event.clientX - (rect.left + rect.width / 2);
      const dy = event.clientY - (rect.top + rect.height / 2);
      const reach = Math.max(rect.width, rect.height) * 2.2;
      targetX = Math.max(-1, Math.min(1, dx / reach));
      targetY = Math.max(-1, Math.min(1, dy / reach));
      if (!tracking) { tracking = true; el.classList.add("is-tracking"); }
      schedule();
    };
    const onEnter = () => el.classList.add("is-hovered");
    const onLeave = () => el.classList.remove("is-hovered");
    const onDown = (event: PointerEvent) => { onEnter(); onPointerMove(event); };
    const onUp = () => { if (window.matchMedia("(hover: none)").matches) onLeave(); };
    const onMotionChange = () => { reduced = motionQuery.matches; apply(); };

    const observer = typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver((entries) => {
          visible = entries[0]?.isIntersecting ?? true;
          if (visible) schedule();
        }, { threshold: 0.05 })
      : null;
    observer?.observe(el);

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("resize", refreshRect, { passive: true });
    window.addEventListener("scroll", refreshRect, { passive: true });
    el.addEventListener("pointerenter", onEnter);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp, { passive: true });
    motionQuery.addEventListener?.("change", onMotionChange);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("resize", refreshRect);
      window.removeEventListener("scroll", refreshRect);
      el.removeEventListener("pointerenter", onEnter);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      motionQuery.removeEventListener?.("change", onMotionChange);
    };
  }, []);

  return ref;
}
