"use client";

import { useState, useEffect } from "react";
import { getAllGuides, type GuideConfig } from "@/lib/guides";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

interface AIPetButtonProps {
  organizationId?: string;
  onOpenFeedback?: () => void;
  onOpenGuides?: () => void;
  onOpenTour?: () => void;
}

interface PetNotification {
  id: string;
  title: string;
  message: string;
  type: "info" | "update" | "feature" | "announcement" | "warning";
  priority: "low" | "normal" | "high" | "urgent";
  icon: string;
  color: string;
  action_url?: string;
  action_label?: string;
  is_read: boolean;
  created_at: string;
}

export function AIPetButton({ organizationId, onOpenFeedback, onOpenGuides, onOpenTour }: AIPetButtonProps) {
  const [isHovered, setIsHovered] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [eyeBlink, setEyeBlink] = useState(false);
  const [isGuidesModalOpen, setIsGuidesModalOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isFirstVisit, setIsFirstVisit] = useState(false);
  const [notifications, setNotifications] = useState<PetNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const allGuides = getAllGuides();

  const supabase = createSupabaseBrowserClient();

  // Check if this is first visit (checkpoint)
  useEffect(() => {
    const hasSeen = localStorage.getItem("pet-first-visit");
    if (!hasSeen) {
      setIsFirstVisit(true);
      // Mark as seen after 3 seconds
      setTimeout(() => {
        localStorage.setItem("pet-first-visit", "true");
        setIsFirstVisit(false);
      }, 3000);
    }
  }, []);

  // Eye blinking animation
  useEffect(() => {
    const interval = setInterval(() => {
      setEyeBlink(true);
      setTimeout(() => setEyeBlink(false), 150);
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  // Load notifications
  useEffect(() => {
    if (!organizationId) return;

    async function loadNotifications() {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;

        const { data, error } = await supabase
          .from("pet_notifications")
          .select("*")
          .eq("organization_id", organizationId)
          .eq("user_id", user.id)
          .eq("is_read", false)
          .order("created_at", { ascending: false })
          .limit(10);

        if (error) throw error;
        setNotifications(data || []);
        setUnreadCount(data?.length || 0);
      } catch (error) {
        console.error("Failed to load notifications:", error);
      }
    }

    loadNotifications();
    // Refresh every 30 seconds
    const interval = setInterval(loadNotifications, 30000);
    return () => clearInterval(interval);
  }, [organizationId, supabase]);

  const handleClick = () => {
    if (unreadCount > 0) {
      setIsNotificationsOpen(true);
    } else {
      setIsMenuOpen(!isMenuOpen);
    }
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
    localStorage.setItem("rsbuild_requested_guide", guideId);
    setIsGuidesModalOpen(false);
    window.location.reload();
  };

  const handleMarkAsRead = async (notificationId: string) => {
    try {
      await supabase
        .from("pet_notifications")
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq("id", notificationId);

      setNotifications(prev => prev.filter(n => n.id !== notificationId));
      setUnreadCount(prev => Math.max(0, prev - 1));
    } catch (error) {
      console.error("Failed to mark as read:", error);
    }
  };

  const handleMarkAllAsRead = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      await supabase
        .from("pet_notifications")
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq("organization_id", organizationId)
        .eq("user_id", user.id)
        .eq("is_read", false);

      setNotifications([]);
      setUnreadCount(0);
      setIsNotificationsOpen(false);
    } catch (error) {
      console.error("Failed to mark all as read:", error);
    }
  };

  // Determine pet color based on notifications
  const petColor = unreadCount > 0 ? "#dc2626" : "#2B2C2E";
  const petGlow = unreadCount > 0 ? "0 12px 32px rgba(220, 38, 38, 0.5)" : "0 8px 24px rgba(0,0,0,0.3)";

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
            background: `linear-gradient(135deg, ${petColor} 0%, #614943 100%)`,
            border: "3px solid var(--surface)",
            boxShadow: isHovered ? petGlow : "0 8px 24px rgba(0,0,0,0.3)",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            transition: "all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)",
            transform: isHovered || isFirstVisit ? "scale(1.1)" : "scale(1)",
            position: "relative",
            animation: isFirstVisit ? "pet-zoom-in 0.5s cubic-bezier(0.34, 1.56, 0.64, 1)" : "none"
          }}
        >
          {/* Eyes */}
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <div
              style={{
                width: "8px",
                height: eyeBlink ? "2px" : "8px",
                borderRadius: "50%",
                background: isHovered || unreadCount > 0 ? "#FFD700" : "#fff",
                transition: "all 0.15s ease",
                boxShadow: isHovered || unreadCount > 0 ? "0 0 8px #FFD700" : "none"
              }}
            />
            <div
              style={{
                width: "8px",
                height: eyeBlink ? "2px" : "8px",
                borderRadius: "50%",
                background: isHovered || unreadCount > 0 ? "#FFD700" : "#fff",
                transition: "all 0.15s ease",
                boxShadow: isHovered || unreadCount > 0 ? "0 0 8px #FFD700" : "none"
              }}
            />
          </div>

          {/* Mouth */}
          <div
            style={{
              position: "absolute",
              bottom: "14px",
              width: "16px",
              height: "8px",
              borderBottom: isHovered || unreadCount > 0 ? "2px solid #fff" : "2px solid #D9CCB5",
              borderRadius: "0 0 8px 8px",
              transition: "all 0.3s ease"
            }}
          />

          {/* Notification Badge */}
          {unreadCount > 0 && (
            <div
              style={{
                position: "absolute",
                top: "-4px",
                right: "-4px",
                minWidth: "20px",
                height: "20px",
                borderRadius: "10px",
                background: "#dc2626",
                border: "2px solid var(--surface)",
                fontSize: "10px",
                fontWeight: 700,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "white",
                padding: "0 4px"
              }}
            >
              {unreadCount > 9 ? "9+" : unreadCount}
            </div>
          )}
        </div>

        {/* Speech Bubble */}
        {isHovered && !isMenuOpen && !isNotificationsOpen && (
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
            {unreadCount > 0 ? `${unreadCount} nova(s) notificação(ões)` : "Como posso ajudar?"}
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
              <span aria-hidden="true" style={{ width: "38px", height: "38px", flexShrink: 0, display: "grid", placeItems: "center", color: "var(--rsbuild-terracotta)" }}>
                <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M3 5.5A2.5 2.5 0 0 1 5.5 3H20v16H5.5A2.5 2.5 0 0 0 3 21.5z"/><path d="M3 5.5v16M7 7h9M7 11h9M7 15h6"/></svg>
              </span>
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
                <span aria-hidden="true" style={{ width: "38px", height: "38px", flexShrink: 0, display: "grid", placeItems: "center", color: "var(--rsbuild-terracotta)" }}>
                  <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="5" cy="12" r="2.2"/><circle cx="18.5" cy="5" r="2.2"/><circle cx="18.5" cy="19" r="2.2"/><path d="m7 11 9.4-5M7 13l9.4 5"/></svg>
                </span>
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
              <span aria-hidden="true" style={{ width: "38px", height: "38px", flexShrink: 0, display: "grid", placeItems: "center", color: "var(--rsbuild-terracotta)" }}>
                <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l-2 2v-9.5A7.5 7.5 0 0 1 10.5 4h2A7.5 7.5 0 0 1 20 11.5Z"/><path d="M7.5 10h9M7.5 13.5h6"/></svg>
              </span>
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
              <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "8px" }}>
                <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2.8 20 7.4v9.2L12 21.2 4 16.6V7.4z"/><path d="m8 8 4-2.3 4 2.3v8l-4 2.3-4-2.3z"/><path d="m9 10 3-1.7 3 1.7M9 14l3 1.7 3-1.7"/></svg>
                <span>Sua opinião ajuda a melhorar o RSBUILD</span>
              </span>
            </div>
          </div>
        )}

        {/* Notifications Panel */}
        {isNotificationsOpen && (
          <div
            style={{
              position: "absolute",
              bottom: "75px",
              right: "0",
              background: "var(--surface)",
              border: "1px solid var(--line)",
              borderRadius: "12px",
              boxShadow: "0 8px 32px rgba(0,0,0,0.2)",
              minWidth: "300px",
              maxHeight: "400px",
              overflow: "hidden",
              animation: "slideUp 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)"
            }}
          >
            <div
              style={{
                padding: "12px 16px",
                background: "linear-gradient(135deg, rgba(220, 38, 38, 0.1) 0%, rgba(220, 38, 38, 0.05) 100%)",
                borderBottom: "1px solid var(--line)",
                fontSize: "13px",
                fontWeight: 600,
                color: "var(--ink)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center"
              }}
            >
              <span>Notificações</span>
              <button
                onClick={handleMarkAllAsRead}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "var(--rsbuild-terracotta)",
                  fontSize: "11px",
                  cursor: "pointer",
                  fontWeight: 600
                }}
              >
                Marcar todas
              </button>
            </div>

            <div style={{ maxHeight: "300px", overflowY: "auto", padding: "8px" }}>
              {notifications.length === 0 ? (
                <div style={{ padding: "20px", textAlign: "center", color: "var(--muted)", fontSize: "13px" }}>
                  Nenhuma notificação
                </div>
              ) : (
                notifications.map(notification => (
                  <div
                    key={notification.id}
                    style={{
                      padding: "12px",
                      marginBottom: "8px",
                      background: "var(--bg)",
                      border: "1px solid var(--line)",
                      borderRadius: "8px",
                      cursor: "pointer",
                      transition: "all 0.2s"
                    }}
                    onClick={() => handleMarkAsRead(notification.id)}
                  >
                    <div style={{ display: "flex", gap: "10px", alignItems: "start" }}>
                      <span style={{ fontSize: "18px", flexShrink: 0 }}>{notification.icon}</span>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 600, fontSize: "13px", marginBottom: "4px" }}>
                          {notification.title}
                        </div>
                        <div style={{ fontSize: "12px", color: "var(--muted)", marginBottom: "8px" }}>
                          {notification.message}
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <span style={{ fontSize: "10px", color: "var(--muted)" }}>
                            {new Date(notification.created_at).toLocaleDateString("pt-BR")}
                          </span>
                          {notification.action_url && (
                            <a
                              href={notification.action_url}
                              style={{
                                fontSize: "11px",
                                color: "var(--rsbuild-terracotta)",
                                textDecoration: "none",
                                fontWeight: 600
                              }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {notification.action_label || "Ver mais"} →
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              )}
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
        @keyframes pet-zoom-in {
          0% { transform: scale(0); opacity: 0; }
          50% { transform: scale(1.2); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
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
