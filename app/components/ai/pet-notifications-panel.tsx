"use client";

import { useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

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
  expires_at?: string;
}

const NOTIFICATION_ICONS = {
  info: "ℹ️",
  update: "🔄",
  feature: "✨",
  announcement: "📢",
  warning: "⚠️"
};

const PRIORITY_COLORS = {
  low: "#6b7280",
  normal: "#3b82f6",
  high: "#f59e0b",
  urgent: "#dc2626"
};

export function PetNotificationsPanel({ organizationId }: { organizationId: string }) {
  const [notifications, setNotifications] = useState<PetNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isExpanded, setIsExpanded] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);

  const supabase = createSupabaseBrowserClient();

  useEffect(() => {
    loadNotifications();
  }, [organizationId]);

  async function loadNotifications() {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { data, error } = await supabase
        .from("pet_notifications")
        .select("*")
        .eq("organization_id", organizationId)
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(20);

      if (error) throw error;
      setNotifications(data || []);
      setUnreadCount(data?.filter(n => !n.is_read).length || 0);
    } catch (error) {
      console.error("Failed to load notifications:", error);
    } finally {
      setLoading(false);
    }
  }

  async function markAsRead(notificationId: string) {
    try {
      await supabase
        .from("pet_notifications")
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq("id", notificationId);

      setNotifications(prev => prev.map(n => 
        n.id === notificationId ? { ...n, is_read: true } : n
      ));
      setUnreadCount(prev => Math.max(0, prev - 1));
    } catch (error) {
      console.error("Failed to mark as read:", error);
    }
  }

  async function markAllAsRead() {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      await supabase
        .from("pet_notifications")
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq("organization_id", organizationId)
        .eq("user_id", user.id)
        .eq("is_read", false);

      setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch (error) {
      console.error("Failed to mark all as read:", error);
    }
  }

  if (loading) {
    return null;
  }

  if (notifications.length === 0) {
    return null;
  }

  return (
    <div
      style={{
        position: "fixed",
        bottom: "112px",
        right: "24px",
        zIndex: 999,
        background: "var(--surface)",
        border: "1px solid var(--line)",
        borderRadius: "12px",
        boxShadow: "0 4px 16px rgba(0,0,0,0.1)",
        overflow: "hidden",
        maxWidth: isExpanded ? "350px" : "200px",
        transition: "all 0.3s ease"
      }}
    >
      {/* Header */}
      <button
        type="button"
        aria-label={unreadCount > 0 ? `Rubi, ${unreadCount} ${unreadCount === 1 ? "aviso não lido" : "avisos não lidos"}` : "Avisos da Rubi"}
        onClick={() => setIsExpanded(!isExpanded)}
        style={{
          width: "100%",
          padding: "12px 16px",
          background: unreadCount > 0 
            ? "linear-gradient(135deg, rgba(220, 38, 38, 0.1) 0%, rgba(220, 38, 38, 0.05) 100%)"
            : "linear-gradient(135deg, rgba(181, 88, 60, 0.1) 0%, rgba(181, 88, 60, 0.05) 100%)",
          border: "none",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          gap: "8px",
          textAlign: "left"
        }}
      >
        <span style={{ fontSize: "20px" }}>{unreadCount > 0 ? "🔔" : "📭"}</span>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: "12px", fontWeight: 600, color: "var(--ink)" }}>
            {unreadCount > 0 ? `${unreadCount} ${unreadCount === 1 ? "aviso novo" : "avisos novos"}` : "Avisos da Rubi"}
          </div>
          <div style={{ fontSize: "10px", color: "var(--muted)" }}>
            {notifications.length} total
          </div>
        </div>
        <span style={{ fontSize: "12px", color: "var(--muted)" }}>
          {isExpanded ? "▼" : "▶"}
        </span>
      </button>

      {/* Expanded Content */}
      {isExpanded && (
        <div style={{ maxHeight: "400px", overflowY: "auto" }}>
          {unreadCount > 0 && (
            <div style={{ padding: "8px 16px", borderBottom: "1px solid var(--line)", background: "var(--bg)" }}>
              <button
                onClick={markAllAsRead}
                style={{
                  width: "100%",
                  padding: "6px 12px",
                  background: "transparent",
                  border: "1px solid var(--line)",
                  borderRadius: "6px",
                  cursor: "pointer",
                  fontSize: "11px",
                  color: "var(--muted)"
                }}
              >
                Marcar todas como lidas
              </button>
            </div>
          )}

          <div style={{ padding: "8px" }}>
            {notifications.map(notification => (
              <div
                key={notification.id}
                style={{
                  padding: "12px",
                  marginBottom: "8px",
                  background: notification.is_read ? "var(--bg)" : "rgba(181, 88, 60, 0.05)",
                  border: `1px solid ${notification.is_read ? "var(--line)" : "var(--rsbuild-terracotta)"}`,
                  borderRadius: "8px",
                  cursor: "pointer",
                  transition: "all 0.2s"
                }}
                onClick={() => !notification.is_read && markAsRead(notification.id)}
              >
                <div style={{ display: "flex", gap: "10px", alignItems: "start" }}>
                  <span style={{ fontSize: "20px", flexShrink: 0 }}>
                    {NOTIFICATION_ICONS[notification.type] || notification.icon}
                  </span>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", marginBottom: "4px" }}>
                      <div style={{ fontWeight: 600, fontSize: "13px", color: "var(--ink)" }}>
                        {notification.title}
                      </div>
                      <span
                        style={{
                          padding: "2px 6px",
                          borderRadius: "4px",
                          fontSize: "9px",
                          fontWeight: 600,
                          textTransform: "uppercase",
                          background: `${PRIORITY_COLORS[notification.priority]}20`,
                          color: PRIORITY_COLORS[notification.priority]
                        }}
                      >
                        {notification.priority}
                      </span>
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
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
