"use client";

import { useState, useEffect } from "react";
import { getAllGuides, type GuideConfig } from "@/lib/guides";

interface AIPetButtonProps {
  organizationId?: string;
  onOpenFeedback?: () => void;
  onOpenGuides?: () => void;
  onOpenTour?: () => void;
}

export function AIPetButton({ organizationId, onOpenFeedback, onOpenGuides, onOpenTour }: AIPetButtonProps) {
  const [isHovered, setIsHovered] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [eyeBlink, setEyeBlink] = useState(false);
  const [isGuidesModalOpen, setIsGuidesModalOpen] = useState(false);
  const allGuides = getAllGuides();

  // Eye blinking animation
  useEffect(() => {
    const interval = setInterval(() => {
      setEyeBlink(true);
      setTimeout(() => setEyeBlink(false), 150);
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  const handleClick = () => {
    setIsMenuOpen(!isMenuOpen);
  };

  const handleFeedback = () => {
    setIsMenuOpen(false);
    onOpenFeedback?.();
  };

  const handleGuides = () => {
    setIsMenuOpen(false);
    setIsGuidesModalOpen(true);
  };

  const handleTour = () => {
    setIsMenuOpen(false);
    onOpenTour?.();
  };

  const handleRestartGuide = (guideId: string) => {
    localStorage.removeItem(`guide-seen-${guideId}`);
    setIsGuidesModalOpen(false);
    window.location.reload();
  };

  return (
    <>
      {/* Pet Container */}
      <div
        style={{
          position: "fixed",
          bottom: "24px",
          right: "24px",
          zIndex: 1000
        }}
      >
        {/* Pet Avatar */}
        <div
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          onClick={handleClick}
          style={{
            width: "64px",
            height: "64px",
            borderRadius: "50%",
            background: "linear-gradient(135deg, #2B2C2E 0%, #614943 100%)",
            border: "3px solid var(--surface)",
            boxShadow: isHovered 
              ? "0 12px 32px rgba(181, 88, 60, 0.5)" 
              : "0 8px 24px rgba(0,0,0,0.3)",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            transition: "all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)",
            transform: isHovered ? "scale(1.1)" : "scale(1)",
            position: "relative"
          }}
        >
          {/* Eyes */}
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <div
              style={{
                width: "8px",
                height: eyeBlink ? "2px" : "8px",
                borderRadius: "50%",
                background: isHovered ? "#FFD700" : "#fff",
                transition: "all 0.15s ease",
                boxShadow: isHovered ? "0 0 8px #FFD700" : "none"
              }}
            />
            <div
              style={{
                width: "8px",
                height: eyeBlink ? "2px" : "8px",
                borderRadius: "50%",
                background: isHovered ? "#FFD700" : "#fff",
                transition: "all 0.15s ease",
                boxShadow: isHovered ? "0 0 8px #FFD700" : "none"
              }}
            />
          </div>

          {/* Mouth (smile when hovered) */}
          <div
            style={{
              position: "absolute",
              bottom: "14px",
              width: "16px",
              height: "8px",
              borderBottom: isHovered ? "2px solid #fff" : "2px solid #D9CCB5",
              borderRadius: "0 0 8px 8px",
              transition: "all 0.3s ease"
            }}
          />
        </div>

        {/* Speech Bubble */}
        {isHovered && !isMenuOpen && (
          <div
            style={{
              position: "absolute",
              bottom: "70px",
              right: "0",
              background: "var(--surface)",
              padding: "8px 12px",
              borderRadius: "12px",
              boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
              fontSize: "12px",
              color: "var(--ink)",
              whiteSpace: "nowrap",
              animation: "fadeIn 0.2s ease"
            }}
          >
            Como posso ajudar?
            <div
              style={{
                position: "absolute",
                bottom: "-6px",
                right: "20px",
                width: "0",
                height: "0",
                borderLeft: "6px solid transparent",
                borderRight: "6px solid transparent",
                borderTop: "6px solid var(--surface)"
              }}
            />
          </div>
        )}

        {/* Menu */}
        {isMenuOpen && (
          <div
            style={{
              position: "absolute",
              bottom: "75px",
              right: "0",
              background: "var(--surface)",
              border: "1px solid var(--line)",
              borderRadius: "12px",
              boxShadow: "0 8px 32px rgba(0,0,0,0.2)",
              minWidth: "220px",
              overflow: "hidden",
              animation: "slideUp 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)"
            }}
          >
            <div
              style={{
                padding: "12px 16px",
                background: "linear-gradient(135deg, rgba(181, 88, 60, 0.1) 0%, rgba(181, 88, 60, 0.05) 100%)",
                borderBottom: "1px solid var(--line)",
                fontSize: "13px",
                fontWeight: 600,
                color: "var(--ink)"
              }}
            >
              Como posso ajudar?
            </div>

            <button
              onClick={handleGuides}
              style={{
                width: "100%",
                padding: "12px 16px",
                background: "transparent",
                border: "none",
                textAlign: "left",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: "10px",
                fontSize: "13px",
                color: "var(--ink)",
                transition: "background 0.2s"
              }}
              onMouseEnter={(e) => e.currentTarget.style.background = "var(--bg)"}
              onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
            >
              <span style={{ fontSize: "18px" }}>📖</span>
              <div>
                <div>Guias de Ajuda</div>
                <div style={{ fontSize: "11px", color: "var(--muted)", marginTop: "2px" }}>
                  Aprenda a usar cada funcionalidade
                </div>
              </div>
            </button>

            {onOpenTour && (
              <button
                onClick={handleTour}
                style={{
                  width: "100%",
                  padding: "12px 16px",
                  background: "transparent",
                  border: "none",
                  textAlign: "left",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  fontSize: "13px",
                  color: "var(--ink)",
                  transition: "background 0.2s"
                }}
                onMouseEnter={(e) => e.currentTarget.style.background = "var(--bg)"}
                onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
              >
                <span style={{ fontSize: "18px" }}>🎯</span>
                <div>
                  <div>Guia Ciclo 01</div>
                  <div style={{ fontSize: "11px", color: "var(--muted)", marginTop: "2px" }}>
                    Funcionalidades homologadas
                  </div>
                </div>
              </button>
            )}

            <button
              onClick={handleFeedback}
              style={{
                width: "100%",
                padding: "12px 16px",
                background: "transparent",
                border: "none",
                textAlign: "left",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: "10px",
                fontSize: "13px",
                color: "var(--ink)",
                transition: "background 0.2s"
              }}
              onMouseEnter={(e) => e.currentTarget.style.background = "var(--bg)"}
              onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
            >
              <span style={{ fontSize: "18px" }}>💬</span>
              <div>
                <div>Feedback e Sugestões</div>
                <div style={{ fontSize: "11px", color: "var(--muted)", marginTop: "2px" }}>
                  Conte-nos sua experiência
                </div>
              </div>
            </button>

            <div
              style={{
                padding: "12px 16px",
                borderTop: "1px solid var(--line)",
                background: "rgba(181, 88, 60, 0.05)",
                fontSize: "11px",
                color: "var(--muted)",
                textAlign: "center"
              }}
            >
              Sua opinião ajuda a melhorar o RSBUILD
            </div>
          </div>
        )}
      </div>

      {/* CSS Animations */}
      <style jsx>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(5px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>

      {/* Guides Modal */}
      {isGuidesModalOpen && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0,0,0,0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1001
          }}
          onClick={() => setIsGuidesModalOpen(false)}
        >
          <div
            style={{
              background: "var(--surface)",
              borderRadius: "16px",
              width: "90%",
              maxWidth: "500px",
              maxHeight: "70vh",
              overflow: "auto",
              padding: "24px"
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
              <h2 style={{ margin: 0, fontSize: "18px", fontWeight: 600 }}>Guias de Ajuda</h2>
              <button
                onClick={() => setIsGuidesModalOpen(false)}
                style={{
                  background: "transparent",
                  border: "none",
                  fontSize: "24px",
                  cursor: "pointer",
                  color: "var(--muted)"
                }}
              >
                ×
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {allGuides.map(guide => (
                <button
                  key={guide.id}
                  onClick={() => handleRestartGuide(guide.id)}
                  style={{
                    padding: "16px",
                    background: "var(--bg)",
                    border: "1px solid var(--line)",
                    borderRadius: "8px",
                    textAlign: "left",
                    cursor: "pointer",
                    transition: "all 0.2s"
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.borderColor = "var(--rsbuild-terracotta)"}
                  onMouseLeave={(e) => e.currentTarget.style.borderColor = "var(--line)"}
                >
                  <div style={{ fontWeight: 600, fontSize: "14px", marginBottom: "4px" }}>
                    {guide.title}
                  </div>
                  <div style={{ fontSize: "12px", color: "var(--muted)" }}>
                    {guide.description}
                  </div>
                  <div style={{ fontSize: "11px", color: "var(--rsbuild-terracotta)", marginTop: "8px" }}>
                    {guide.steps.length} passos • Clique para rever
                  </div>
                </button>
              ))}
            </div>

            <div style={{ marginTop: "20px", paddingTop: "16px", borderTop: "1px solid var(--line)", fontSize: "12px", color: "var(--muted)", textAlign: "center" }}>
              Clique em um guia para reiniciar o tour passo a passo
            </div>
          </div>
        </div>
      )}
    </>
  );
}
