"use client";

import { useState, useEffect, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { HelpCenterModal } from "@/app/components/ai/help-center-modal";
import { RubiChannelDrawer } from "@/app/components/ai/rubi-channel-drawer";
import { RubiFaceButton, RubiSprite } from "@/app/components/ai/pet-sprite";
import type { EnabledModulesConfig, ModuleType, NavSection } from "@/app/types/workspace";
import { assistantAccessibleName, isRubiDockedInCentral, isRubiOnStage, resolveAssistantState, resolveRubiExpression } from "@/lib/assistant-motion";
import {
  canAccessRubiAdvancedChannel,
  getRubiSectionMeta,
  isHoldingWorkspace,
  resolveContextualSkills,
  type RubiWorkspaceContext
} from "@/lib/rubi-context";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

interface AIPetButtonProps {
  organizationId?: string;
  organizationSlug?: string;
  companyName?: string;
  activeModule?: ModuleType;
  currentSection?: string;
  enabledModules?: EnabledModulesConfig;
  userRole?: string;
  userEmail?: string;
  selectedReconciliation?: RubiWorkspaceContext["selectedReconciliation"];
  onNavigateToSection?: (section: NavSection) => void;
  onOpenFeedback?: () => void;
  onOpenGuides?: () => void;
  onOpenTour?: () => void;
}

/** Rótulo curto do nó; o nome completo da skill fica no aria-label. */
const SHORT_SKILL_LABELS: Record<string, string> = {
  "Auditar DRE gerencial": "Auditar DRE",
  "Briefing da Torre de Controle": "Torre",
  "Checklist de importação OFX/ERP": "Importação",
  "Auditar conciliação & transferências": "Conciliação",
  "Assistente de baixas & match": "Baixas",
  "Conferir canhotos e entregas": "Canhotos",
  "Revisar identidades e auditoria": "Auditoria",
  "Orquestrar inteligências conectadas": "Inteligências",
  "Pulso executivo da Holding": "Pulso"
};

function shortSkillLabel(title: string): string {
  return SHORT_SKILL_LABELS[title] ?? title.split(" ").slice(0, 2).join(" ");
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

export function AIPetButton({
  organizationId,
  organizationSlug,
  companyName,
  activeModule,
  currentSection = "workspace",
  enabledModules,
  userRole,
  userEmail,
  selectedReconciliation,
  onNavigateToSection,
  onOpenFeedback,
  onOpenGuides,
  onOpenTour
}: AIPetButtonProps) {
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [isGuidesModalOpen, setIsGuidesModalOpen] = useState(false);
  const [isChannelOpen, setIsChannelOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isFirstVisit, setIsFirstVisit] = useState(false);
  const [notifications, setNotifications] = useState<PetNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [mounted, setMounted] = useState(false);

  const canUseAdvancedChannel = organizationSlug === "rsbuild"
    ? canAccessRubiAdvancedChannel(userEmail)
    : Boolean(organizationId && userRole);

  const workspaceContext: RubiWorkspaceContext = useMemo(
    () => ({
      organizationId,
      organizationSlug,
      companyName,
      activeModule,
      currentSection,
      enabledModules,
      userRole,
      userEmail,
      selectedReconciliation
    }),
    [organizationId, organizationSlug, companyName, activeModule, currentSection, enabledModules, userRole, userEmail, selectedReconciliation]
  );

  const sectionMeta = useMemo(() => getRubiSectionMeta(currentSection), [currentSection]);
  const contextualSkills = useMemo(() => resolveContextualSkills(workspaceContext), [workspaceContext]);
  const strategicShortcut = useMemo(
    () => contextualSkills.find((item) => item.targetSection && item.targetSection !== currentSection),
    [contextualSkills, currentSection]
  );
  const companyLabel =
    companyName?.trim() || (isHoldingWorkspace(workspaceContext) ? "RSBUILD Holding" : "Workspace");

  const supabase = createSupabaseBrowserClient();

  useEffect(() => {
    setMounted(true);
  }, []);

  // Check if this is first visit (checkpoint)
  useEffect(() => {
    const hasSeen = localStorage.getItem("pet-first-visit");
    if (!hasSeen) {
      setIsFirstVisit(true);
      // Mark as seen after 3 seconds
      const timeoutId = window.setTimeout(() => {
        localStorage.setItem("pet-first-visit", "true");
        setIsFirstVisit(false);
      }, 3000);
      return () => window.clearTimeout(timeoutId);
    }
  }, []);

  useEffect(() => {
    if (!isMenuOpen && !isNotificationsOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setIsMenuOpen(false);
      setIsNotificationsOpen(false);
      launcherRef.current?.focus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isMenuOpen, isNotificationsOpen]);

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

    if (!document.hidden) loadNotifications();
    // Polling pausa com a aba oculta; ao voltar, atualiza na hora.
    const interval = setInterval(() => { if (!document.hidden) loadNotifications(); }, 30000);
    const onVisibility = () => { if (!document.hidden) loadNotifications(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => { clearInterval(interval); document.removeEventListener("visibilitychange", onVisibility); };
  }, [organizationId, supabase]);

  // Teclado: ao abrir, o foco entra no primeiro nó (anel só em :focus-visible).
  useEffect(() => {
    if (!isMenuOpen) return;
    menuRef.current?.querySelector<HTMLButtonElement>("[data-rubi-node]")?.focus();
  }, [isMenuOpen]);

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key)) return;
    const nodes = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>("[data-rubi-node]") ?? []
    );
    if (nodes.length === 0) return;
    const current = nodes.indexOf(document.activeElement as HTMLButtonElement);
    if (current < 0) return;
    event.preventDefault();
    const columns = 3;
    const next =
      event.key === "Home" ? 0
      : event.key === "End" ? nodes.length - 1
      : event.key === "ArrowRight" ? Math.min(current + 1, nodes.length - 1)
      : event.key === "ArrowLeft" ? Math.max(current - 1, 0)
      : event.key === "ArrowDown" ? Math.min(current + columns, nodes.length - 1)
      : Math.max(current - columns, 0);
    nodes[next]?.focus();
  };

  const handleClick = () => {
    if (isNotificationsOpen) {
      setIsNotificationsOpen(false);
      return;
    }

    if (unreadCount > 0) {
      setIsMenuOpen(false);
      setIsNotificationsOpen(true);
      return;
    }

    setIsMenuOpen((open) => !open);
  };

  const handleFeedback = () => {
    setIsMenuOpen(false);
    onOpenFeedback?.();
  };

  const handleGuides = () => {
    setIsMenuOpen(false);
    setIsGuidesModalOpen(true);
  };

  const handleChannel = () => {
    setIsMenuOpen(false);
    setIsChannelOpen(true);
  };

  const handleTour = () => {
    setIsMenuOpen(false);
    onOpenTour?.();
  };

  const handleStrategicShortcut = () => {
    if (!strategicShortcut?.targetSection || !onNavigateToSection) return;
    setIsMenuOpen(false);
    onNavigateToSection(strategicShortcut.targetSection);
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

  const hasUrgentNotice = notifications.some(
    (item) => item.priority === "urgent" || item.priority === "high" || item.type === "warning"
  );
  const presenceInput = {
    isFirstVisit,
    isNotificationsOpen,
    isMenuOpen,
    isChannelOpen,
    hasAttention: unreadCount > 0,
    hasUrgentNotice,
    isEngaged: isHovered || isFocused
  };
  const assistantState = resolveAssistantState(presenceInput);
  const rubiExpression = resolveRubiExpression(presenceInput);
  const accessibleName = assistantAccessibleName(unreadCount);
  const showBubble = isFirstVisit || (isHovered && !isMenuOpen && !isNotificationsOpen);
  const isNoticeBubble = !isFirstVisit && unreadCount > 0;
  const bubbleText = isFirstVisit
    ? "Oi, eu sou a Rubi"
    : unreadCount > 0
      ? `${unreadCount} ${unreadCount === 1 ? "aviso novo" : "avisos novos"}`
      : "Rubi, assistente contextual";

  // Uma Rubi só: entrou no palco (Central/Torre), painéis do botão
  // fecham e ele recolhe — nunca botão e palco ao mesmo tempo.
  useEffect(() => {
    if (!isRubiOnStage(currentSection)) return;
    setIsMenuOpen(false);
    setIsNotificationsOpen(false);
    setIsChannelOpen(false);
    setIsGuidesModalOpen(false);
  }, [currentSection]);

  const dockedInCentral = isRubiDockedInCentral({
    currentSection,
    isMenuOpen,
    isNotificationsOpen,
    isChannelOpen,
    isGuidesModalOpen
  });

  const assistant = (
    <>
      <div
        className={dockedInCentral ? "rs-rubi-anchor is-docked-central" : "rs-rubi-anchor"}
        aria-hidden={dockedInCentral || undefined}
        inert={dockedInCentral || undefined}
      >
        {showBubble && (
          <div className={isNoticeBubble ? "rs-rubi-bubble is-notice" : "rs-rubi-bubble"} aria-hidden="true">
            {isNoticeBubble && <span className="rs-rubi-bubble-dot" />}
            <span>{bubbleText}</span>
            <span className="rs-rubi-bubble-tail" />
          </div>
        )}

        <RubiFaceButton
          ref={launcherRef}
          state={assistantState}
          expression={rubiExpression}
          attention={rubiExpression === "alerta" || rubiExpression === "aguardando"}
          arriving={isFirstVisit}
          urgent={hasUrgentNotice}
          label={accessibleName}
          expanded={isMenuOpen || isNotificationsOpen}
          controls={isNotificationsOpen ? "rubi-notifications-panel" : "rubi-actions-panel"}
          badgeCount={unreadCount}
          onClick={handleClick}
          onHoverChange={setIsHovered}
          onFocusChange={setIsFocused}
        />

        {/* Menu: grade de núcleos (ícone + rótulo curto), sem lista de texto. */}
        {isMenuOpen && (
          <div
            id="rubi-actions-panel"
            ref={menuRef}
            className="rs-rubi-menu"
            role="group"
            aria-label="Ações da Rubi"
            onKeyDown={handleMenuKeyDown}
          >
            <div className="rs-rubi-menu-head">
              <span className="rs-rubi-menu-core" aria-hidden="true">
                <RubiSprite state={assistantState} expression={rubiExpression} size={42} />
              </span>
              <span className="rs-rubi-menu-context">
                <strong>Rubi</strong>
                <span>{companyLabel} · {sectionMeta.title}</span>
              </span>
            </div>

            <div className="rs-rubi-nodes">
              {canUseAdvancedChannel && (
                <button type="button" data-rubi-node className="rs-rubi-node is-primary" onClick={handleChannel} aria-label="Canal Operacional">
                  <span className="rs-rubi-node-core" aria-hidden="true">
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v3M12 18v3M4.2 7.5l2.6 1.5M17.2 15l2.6 1.5M19.8 7.5 17.2 9M6.8 15l-2.6 1.5"/><circle cx="12" cy="12" r="4"/></svg>
                  </span>
                  <span className="rs-rubi-node-label">Canal</span>
                </button>
              )}

              <button type="button" data-rubi-node className="rs-rubi-node" onClick={handleGuides} aria-label={`Guias de Ajuda — roteiro de ${sectionMeta.domain}`}>
                <span className="rs-rubi-node-core" aria-hidden="true">
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M3 5.5A2.5 2.5 0 0 1 5.5 3H20v16H5.5A2.5 2.5 0 0 0 3 21.5z"/><path d="M3 5.5v16M7 7h9M7 11h9M7 15h6"/></svg>
                </span>
                <span className="rs-rubi-node-label">Guias</span>
              </button>

              {onOpenTour && (
                <button type="button" data-rubi-node className="rs-rubi-node" onClick={handleTour} aria-label="Mapa do Workspace">
                  <span className="rs-rubi-node-core" aria-hidden="true">
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="5" cy="12" r="2.2"/><circle cx="18.5" cy="5" r="2.2"/><circle cx="18.5" cy="19" r="2.2"/><path d="m7 11 9.4-5M7 13l9.4 5"/></svg>
                  </span>
                  <span className="rs-rubi-node-label">Mapa</span>
                </button>
              )}

              {canUseAdvancedChannel && strategicShortcut && onNavigateToSection && (
                <button
                  type="button"
                  data-rubi-node
                  className="rs-rubi-node"
                  onClick={handleStrategicShortcut}
                  aria-label={`${strategicShortcut.title} — ${strategicShortcut.statusLabel}`}
                >
                  <span className="rs-rubi-node-core" aria-hidden="true">
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/></svg>
                  </span>
                  <span className="rs-rubi-node-label">{shortSkillLabel(strategicShortcut.title)}</span>
                </button>
              )}

              <button type="button" data-rubi-node className="rs-rubi-node" onClick={handleFeedback} aria-label="Feedback e Sugestões">
                <span className="rs-rubi-node-core" aria-hidden="true">
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l-2 2v-9.5A7.5 7.5 0 0 1 10.5 4h2A7.5 7.5 0 0 1 20 11.5Z"/><path d="M7.5 10h9M7.5 13.5h6"/></svg>
                </span>
                <span className="rs-rubi-node-label">Feedback</span>
              </button>

              <button
                type="button"
                data-rubi-node
                className="rs-rubi-node"
                onClick={() => {
                  setIsMenuOpen(false);
                  setIsNotificationsOpen(true);
                }}
                aria-label={unreadCount > 0 ? `Avisos da Rubi — ${unreadCount} pendente${unreadCount === 1 ? "" : "s"}` : "Avisos da Rubi — nenhum pendente"}
              >
                <span className="rs-rubi-node-core" aria-hidden="true">
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
                  {unreadCount > 0 && (
                    <span className="rs-rubi-node-badge" data-tone={hasUrgentNotice ? "urgent" : undefined}>
                      {unreadCount}
                    </span>
                  )}
                </span>
                <span className="rs-rubi-node-label">Avisos</span>
              </button>
            </div>
          </div>
        )}

        {/* Notifications Panel */}
        {isNotificationsOpen && (
          <div id="rubi-notifications-panel" className="rs-rubi-notices" role="group" aria-label="Avisos da Rubi">
            <div
              style={{
                padding: "12px 16px",
                background: "linear-gradient(135deg, rgba(181, 88, 60, 0.14) 0%, rgba(181, 88, 60, 0.05) 100%)",
                borderBottom: "1px solid var(--line)",
                fontSize: "13px",
                fontWeight: 600,
                color: "var(--ink)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "8px"
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span>Avisos da Rubi</span>
                {unreadCount > 0 && (
                  <span className="rs-rubi-notice-pill" data-tone={hasUrgentNotice ? "urgent" : undefined}>
                    {unreadCount}
                  </span>
                )}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <button
                  type="button"
                  onClick={() => {
                    setIsNotificationsOpen(false);
                    setIsMenuOpen(true);
                  }}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "var(--muted)",
                    fontSize: "12px",
                    cursor: "pointer",
                    fontWeight: 600
                  }}
                >
                  Ações
                </button>
                {notifications.length > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllAsRead}
                    style={{
                      background: "transparent",
                      border: "none",
                      color: "var(--rsbuild-terracotta)",
                      fontSize: "12px",
                      cursor: "pointer",
                      fontWeight: 600
                    }}
                  >
                    Marcar todas
                  </button>
                )}
              </div>
            </div>

            <div style={{ maxHeight: "300px", overflowY: "auto", padding: "8px" }}>
              {notifications.length === 0 ? (
                <div style={{ padding: "20px", textAlign: "center", color: "var(--muted)", fontSize: "13px" }}>
                  Nenhum aviso da Rubi
                </div>
              ) : (
                notifications.map((notification) => {
                  const isUrgent = notification.priority === "urgent" || notification.priority === "high" || notification.type === "warning";
                  const typeLabel =
                    notification.priority === "urgent"
                      ? "Urgente"
                      : notification.type === "warning"
                        ? "Aviso"
                        : notification.type === "feature"
                          ? "Novidade"
                          : notification.type === "update"
                            ? "Atualização"
                            : "Informativo";

                  return (
                    <div
                      key={notification.id}
                      className="rs-rubi-notice-card"
                      data-priority={notification.priority}
                      onClick={() => handleMarkAsRead(notification.id)}
                    >
                      <div style={{ display: "flex", gap: "10px", alignItems: "start" }}>
                        <span style={{ fontSize: "18px", flexShrink: 0, lineHeight: 1.2 }}>{notification.icon}</span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px", marginBottom: "4px" }}>
                            <span className="rs-rubi-notice-pill" data-tone={isUrgent ? "urgent" : undefined}>
                              {typeLabel}
                            </span>
                            <span style={{ fontSize: "12.5px", color: "var(--muted)" }}>
                              {new Date(notification.created_at).toLocaleDateString("pt-BR")}
                            </span>
                          </div>
                          <div style={{ fontWeight: 600, fontSize: "13px", marginBottom: "3px", color: "var(--ink)" }}>
                            {notification.title}
                          </div>
                          <div style={{ fontSize: "12px", color: "var(--muted)", marginBottom: "8px", lineHeight: 1.4 }}>
                            {notification.message}
                          </div>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                            <span style={{ fontSize: "12.5px", color: "var(--muted)" }}>
                              Clique para marcar como lido
                            </span>
                            {notification.action_url && (
                              <a
                                href={notification.action_url}
                                style={{
                                  fontSize: "12px",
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
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* Canal contextual: workspace operacional por membership; governança da Holding permanece restrita. */}
      {canUseAdvancedChannel && (
        <RubiChannelDrawer
          isOpen={isChannelOpen}
          onClose={() => setIsChannelOpen(false)}
          workspaceContext={workspaceContext}
          onNavigateToSection={onNavigateToSection}
          onOpenGuides={() => setIsGuidesModalOpen(true)}
          onOpenWorkspaceMap={onOpenTour}
        />
      )}

      {/* Central de Ajuda */}
      {isGuidesModalOpen && (
        <HelpCenterModal
          currentSection={currentSection}
          onClose={() => setIsGuidesModalOpen(false)}
          onStartTour={handleRestartGuide}
        />
      )}
    </>
  );

  if (mounted) return createPortal(assistant, document.body);
  return assistant;
}
