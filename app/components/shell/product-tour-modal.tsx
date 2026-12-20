"use client";

import { useEffect, useMemo, useState } from "react";
import type { NavSection } from "@/app/types/workspace";
import {
  buildContextualWorkspaceMap,
  type RubiWorkspaceContext
} from "@/lib/rubi-context";

interface ProductTourModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateToSection?: (section: NavSection) => void;
  workspaceContext?: RubiWorkspaceContext;
}

export function ProductTourModal({
  isOpen,
  onClose,
  onNavigateToSection,
  workspaceContext
}: ProductTourModalProps) {
  const steps = useMemo(
    () => buildContextualWorkspaceMap(workspaceContext),
    [workspaceContext]
  );

  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    const section = workspaceContext?.currentSection;
    if (section && section !== "workspace") {
      const idx = steps.findIndex((item) => item.targetSection === section);
      if (idx >= 0) {
        setStepIndex(idx);
        return;
      }
    }
    setStepIndex(0);
  }, [isOpen, steps, workspaceContext?.currentSection]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);

  if (!isOpen || steps.length === 0) return null;

  const safeIndex = Math.min(stepIndex, steps.length - 1);
  const currentStep = steps[safeIndex];
  const isLast = safeIndex >= steps.length - 1;
  const companyLabel = workspaceContext?.companyName?.trim() || "RSBUILD OS";

  const handleNavigate = () => {
    if (onNavigateToSection && currentStep.targetSection) {
      onNavigateToSection(currentStep.targetSection);
    }
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="rsbuild-workspace-map-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        background: "rgba(12, 13, 16, 0.72)",
        backdropFilter: "blur(6px)",
        WebkitBackdropFilter: "blur(6px)"
      }}
    >
      <div
        className="rsbuild-tour-dialog"
        style={{
          display: "flex",
          flexDirection: "column",
          width: "100%",
          maxWidth: "640px",
          maxHeight: "min(88dvh, 660px)",
          background: "var(--surface)",
          border: "1px solid var(--line)",
          borderRadius: "14px",
          boxShadow: "0 24px 64px rgba(0,0,0,0.34), 0 0 0 1px rgba(181, 88, 60, 0.22)",
          color: "var(--ink)",
          overflow: "hidden"
        }}
      >
        {/* Cabeçalho fixo */}
        <div
          style={{
            flexShrink: 0,
            padding: "16px 22px 14px",
            borderBottom: "1px solid var(--line)",
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "12px",
            background: "color-mix(in srgb, var(--rsbuild-terracotta, #B5583C) 8%, var(--surface))"
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "6px" }}>
              <span
                style={{
                  fontSize: "12px",
                  fontWeight: 700,
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  color: "var(--rsbuild-terracotta, #B5583C)",
                  background: "color-mix(in srgb, var(--rsbuild-terracotta, #B5583C) 14%, transparent)",
                  border: "1px solid color-mix(in srgb, var(--rsbuild-terracotta, #B5583C) 30%, transparent)",
                  padding: "2px 8px",
                  borderRadius: "999px"
                }}
              >
                Mapa do Workspace · {companyLabel}
              </span>
              <span
                style={{
                  fontSize: "12px",
                  fontWeight: 600,
                  color: "var(--muted)",
                  background: "var(--bg)",
                  border: "1px solid var(--line)",
                  padding: "2px 8px",
                  borderRadius: "999px"
                }}
              >
                {currentStep.domain}
              </span>
              <span
                style={{
                  fontSize: "12px",
                  fontWeight: 600,
                  color: "#15803d",
                  background: "rgba(22, 163, 74, 0.12)",
                  border: "1px solid rgba(22, 163, 74, 0.28)",
                  padding: "2px 8px",
                  borderRadius: "999px"
                }}
              >
                {currentStep.badge}
              </span>
            </div>
            <h2
              id="rsbuild-workspace-map-title"
              style={{
                margin: 0,
                fontSize: "18px",
                fontWeight: 700,
                lineHeight: 1.3,
                color: "var(--ink)"
              }}
            >
              {currentStep.title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar mapa do workspace"
            style={{
              flexShrink: 0,
              background: "transparent",
              border: "1px solid var(--line)",
              color: "var(--muted)",
              width: "30px",
              height: "30px",
              borderRadius: "8px",
              display: "grid",
              placeItems: "center",
              cursor: "pointer",
              fontSize: "14px"
            }}
          >
            ✕
          </button>
        </div>

        {/* Corpo rolável — garante leitura confortável em qualquer viewport */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            padding: "18px 22px",
            display: "grid",
            gap: "14px",
            alignContent: "start"
          }}
        >
          {/* Navegador rápido entre etapas */}
          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            {steps.map((step, idx) => {
              const active = idx === safeIndex;
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => setStepIndex(idx)}
                  style={{
                    fontSize: "12.5px",
                    fontWeight: active ? 700 : 500,
                    padding: "4px 10px",
                    borderRadius: "999px",
                    border: active
                      ? "1px solid var(--rsbuild-terracotta, #B5583C)"
                      : "1px solid var(--line)",
                    background: active
                      ? "color-mix(in srgb, var(--rsbuild-terracotta, #B5583C) 14%, var(--surface))"
                      : "var(--bg)",
                    color: active ? "var(--ink)" : "var(--muted)",
                    cursor: "pointer"
                  }}
                >
                  {idx + 1}. {step.domain}
                </button>
              );
            })}
          </div>

          <p
            style={{
              margin: 0,
              fontSize: "14px",
              lineHeight: 1.6,
              color: "var(--ink)"
            }}
          >
            {currentStep.summary}
          </p>

          <div
            style={{
              background: "var(--bg)",
              border: "1px solid var(--line)",
              borderRadius: "10px",
              padding: "14px 16px"
            }}
          >
            <div
              style={{
                fontSize: "12.5px",
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.06em",
                color: "var(--muted)",
                marginBottom: "8px"
              }}
            >
              O que está disponível neste workspace
            </div>
            <ul
              style={{
                margin: 0,
                paddingLeft: "18px",
                display: "grid",
                gap: "8px",
                fontSize: "13px",
                lineHeight: 1.5,
                color: "var(--ink)"
              }}
            >
              {currentStep.highlights.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>

        {/* Rodapé fixo */}
        <div
          style={{
            flexShrink: 0,
            padding: "14px 22px",
            borderTop: "1px solid var(--line)",
            background: "var(--surface)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
            flexWrap: "wrap"
          }}
        >
          <span style={{ fontSize: "12px", color: "var(--muted)", fontWeight: 500 }}>
            Etapa {safeIndex + 1} de {steps.length}
          </span>

          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            {onNavigateToSection && (
              <button
                type="button"
                className="secondary-button"
                onClick={handleNavigate}
                style={{ fontSize: "12px", padding: "7px 12px" }}
              >
                {currentStep.ctaLabel}
              </button>
            )}
            {safeIndex > 0 && (
              <button
                type="button"
                className="secondary-button"
                onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
                style={{ fontSize: "12px", padding: "7px 12px" }}
              >
                Anterior
              </button>
            )}
            <button
              type="button"
              className="primary-button"
              onClick={() => {
                if (isLast) {
                  onClose();
                } else {
                  setStepIndex((prev) => Math.min(steps.length - 1, prev + 1));
                }
              }}
              style={{ fontSize: "12px", padding: "7px 16px" }}
            >
              {isLast ? "Concluir" : "Próximo"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
