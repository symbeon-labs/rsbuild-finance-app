"use client";

import { useEffect, useState } from "react";
import { Icon, type IconName } from "@/app/components/ui/rs-icon";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

interface Organization {
  id: string;
  name: string;
  slug: string;
}

interface User {
  id: string;
  email: string;
}

const NOTIFICATION_TYPES: { value: string; label: string; icon: IconName }[] = [
  { value: "info", label: "Informação", icon: "info" },
  { value: "update", label: "Atualização", icon: "refresh" },
  { value: "feature", label: "Novo Recurso", icon: "spark" },
  { value: "announcement", label: "Anúncio", icon: "megaphone" },
  { value: "warning", label: "Aviso", icon: "warning" }
];

const PRIORITIES = [
  { value: "low", label: "Baixa", color: "var(--muted)" },
  { value: "normal", label: "Normal", color: "var(--accent-text)" },
  { value: "high", label: "Alta", color: "var(--warning)" },
  { value: "urgent", label: "Urgente", color: "var(--red)" }
];

export function PetNotificationsAdmin({ onBack }: { onBack?: () => void } = {}) {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [selectedOrg, setSelectedOrg] = useState<string>("");
  const [users, setUsers] = useState<User[]>([]);
  const [selectedUser, setSelectedUser] = useState<string>("");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [type, setType] = useState("info");
  const [priority, setPriority] = useState("normal");
  const [actionUrl, setActionUrl] = useState("");
  const [actionLabel, setActionLabel] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");

  const supabase = createSupabaseBrowserClient();

  useEffect(() => {
    loadOrganizations();
  }, []);

  useEffect(() => {
    if (selectedOrg) {
      loadUsers(selectedOrg);
    }
  }, [selectedOrg]);

  async function loadOrganizations() {
    try {
      const { data, error } = await supabase
        .from("organizations")
        .select("id, display_name, slug")
        .order("display_name");

      if (error) throw error;
      setOrganizations((data || []).map((org) => ({
        id: org.id,
        name: org.display_name,
        slug: org.slug
      })));
    } catch (error) {
      console.error("Failed to load organizations:", error);
    }
  }

  async function loadUsers(orgId: string) {
    try {
      const { data, error } = await supabase
        .from("organization_memberships")
        .select("user_id")
        .eq("organization_id", orgId);

      if (error) throw error;
      const userList = data?.map((membership) => ({
        id: membership.user_id,
        email: membership.user_id
      })) || [];
      setUsers(userList);
    } catch (error) {
      console.error("Failed to load users:", error);
    }
  }

  async function handleSubmit() {
    if (!selectedOrg || !selectedUser || !title || !message) {
      setError("Preencha todos os campos obrigatórios");
      return;
    }

    setSubmitting(true);
    setError("");
    setSuccess(false);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      const { error: insertError } = await supabase
        .from("pet_notifications")
        .insert({
          organization_id: selectedOrg,
          user_id: selectedUser,
          title,
          message,
          type,
          priority,
          icon: NOTIFICATION_TYPES.find(t => t.value === type)?.icon || "🔔",
          color: PRIORITIES.find(p => p.value === priority)?.color || "#B5583C",
          action_url: actionUrl || null,
          action_label: actionLabel || null,
          expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
          created_by: user.id
        });

      if (insertError) throw insertError;

      setSuccess(true);
      setTitle("");
      setMessage("");
      setActionUrl("");
      setActionLabel("");
      setExpiresAt("");
      setType("info");
      setPriority("normal");

      setTimeout(() => setSuccess(false), 3000);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Erro ao enviar notificação");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={{ padding: "24px" }}>
      {onBack && (
        <button type="button" className="secondary-button" onClick={onBack} style={{ minHeight: 44, marginBottom: 16 }}>
          ← Voltar à Central
        </button>
      )}
      <div style={{ marginBottom: "24px" }}>
        <h1 style={{ fontSize: "24px", fontWeight: 700, marginBottom: "8px" }}>
          Notificações da Rubi
        </h1>
        <p style={{ color: "var(--muted)", fontSize: "14px" }}>
          Envie avisos para as pessoas da organização pela Rubi, assistente contextual
        </p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "24px", marginBottom: "24px" }}>
        {/* Form */}
        <div style={{ background: "var(--surface)", padding: "20px", borderRadius: "12px", border: "1px solid var(--line)" }}>
          <h2 style={{ fontSize: "16px", fontWeight: 600, marginBottom: "16px" }}>
            Nova Notificação
          </h2>

          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            {/* Organization */}
            <div>
              <label style={{ display: "block", marginBottom: "6px", fontSize: "13px", fontWeight: 600 }}>
                Organização
              </label>
              <select
                value={selectedOrg}
                onChange={(e) => setSelectedOrg(e.target.value)}
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: "6px",
                  border: "1px solid var(--line)",
                  background: "var(--bg)",
                  fontSize: "13px"
                }}
              >
                <option value="">Selecione...</option>
                {organizations.map(org => (
                  <option key={org.id} value={org.id}>
                    {org.name} ({org.slug})
                  </option>
                ))}
              </select>
            </div>

            {/* User */}
            <div>
              <label style={{ display: "block", marginBottom: "6px", fontSize: "13px", fontWeight: 600 }}>
                Usuário
              </label>
              <select
                value={selectedUser}
                onChange={(e) => setSelectedUser(e.target.value)}
                disabled={!selectedOrg}
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: "6px",
                  border: "1px solid var(--line)",
                  background: "var(--bg)",
                  fontSize: "13px",
                  opacity: !selectedOrg ? 0.5 : 1
                }}
              >
                <option value="">Selecione...</option>
                {users.map(user => (
                  <option key={user.id} value={user.id}>
                    {user.email}
                  </option>
                ))}
              </select>
            </div>

            {/* Type */}
            <div>
              <label style={{ display: "block", marginBottom: "6px", fontSize: "13px", fontWeight: 600 }}>
                Tipo
              </label>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                {NOTIFICATION_TYPES.map(t => (
                  <button
                    key={t.value}
                    onClick={() => setType(t.value)}
                    style={{
                      padding: "8px 12px",
                      borderRadius: "20px",
                      border: type === t.value ? "2px solid var(--accent-action)" : "1px solid var(--border-control)",
                      background: type === t.value ? "var(--accent-soft)" : "var(--surface)",
                      color: "var(--ink)",
                      cursor: "pointer",
                      fontSize: "14px",
                      display: "flex",
                      alignItems: "center",
                      gap: "6px"
                    }}
                  >
                    <Icon name={t.icon} size={16} />
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Priority */}
            <div>
              <label style={{ display: "block", marginBottom: "6px", fontSize: "13px", fontWeight: 600 }}>
                Prioridade
              </label>
              <div style={{ display: "flex", gap: "8px" }}>
                {PRIORITIES.map(p => (
                  <button
                    key={p.value}
                    onClick={() => setPriority(p.value)}
                    style={{
                      padding: "8px 16px",
                      borderRadius: "20px",
                      border: priority === p.value ? "2px solid var(--rsbuild-terracotta)" : "1px solid var(--line)",
                      background: priority === p.value ? "rgba(181, 88, 60, 0.1)" : "var(--bg)",
                      cursor: "pointer",
                      fontSize: "12px",
                      fontWeight: 600,
                      color: p.color
                    }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Title */}
            <div>
              <label style={{ display: "block", marginBottom: "6px", fontSize: "13px", fontWeight: 600 }}>
                Título
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex: Novo recurso disponível"
                maxLength={100}
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: "6px",
                  border: "1px solid var(--line)",
                  background: "var(--bg)",
                  fontSize: "13px"
                }}
              />
            </div>

            {/* Message */}
            <div>
              <label style={{ display: "block", marginBottom: "6px", fontSize: "13px", fontWeight: 600 }}>
                Mensagem
              </label>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Digite sua mensagem..."
                maxLength={500}
                style={{
                  width: "100%",
                  minHeight: "100px",
                  padding: "10px 12px",
                  borderRadius: "6px",
                  border: "1px solid var(--line)",
                  background: "var(--bg)",
                  fontSize: "13px",
                  resize: "vertical"
                }}
              />
              <div style={{ textAlign: "right", fontSize: "12px", color: "var(--muted)", marginTop: "4px" }}>
                {message.length}/500
              </div>
            </div>

            {/* Action URL */}
            <div>
              <label style={{ display: "block", marginBottom: "6px", fontSize: "13px", fontWeight: 600 }}>
                Link de Ação (opcional)
              </label>
              <input
                type="text"
                value={actionUrl}
                onChange={(e) => setActionUrl(e.target.value)}
                placeholder="https://..."
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: "6px",
                  border: "1px solid var(--line)",
                  background: "var(--bg)",
                  fontSize: "13px"
                }}
              />
            </div>

            {/* Action Label */}
            <div>
              <label style={{ display: "block", marginBottom: "6px", fontSize: "13px", fontWeight: 600 }}>
                Label do Botão (opcional)
              </label>
              <input
                type="text"
                value={actionLabel}
                onChange={(e) => setActionLabel(e.target.value)}
                placeholder="Ver mais"
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: "6px",
                  border: "1px solid var(--line)",
                  background: "var(--bg)",
                  fontSize: "13px"
                }}
              />
            </div>

            {/* Expires At */}
            <div>
              <label style={{ display: "block", marginBottom: "6px", fontSize: "13px", fontWeight: 600 }}>
                Expira em (opcional)
              </label>
              <input
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: "6px",
                  border: "1px solid var(--line)",
                  background: "var(--bg)",
                  fontSize: "13px"
                }}
              />
            </div>

            {/* Error */}
            {error && (
              <div style={{
                padding: "12px",
                background: "rgba(220, 38, 38, 0.1)",
                borderRadius: "8px",
                color: "#dc2626",
                fontSize: "13px"
              }}>
                {error}
              </div>
            )}

            {/* Success */}
            {success && (
              <div style={{
                padding: "12px",
                background: "rgba(34, 197, 94, 0.1)",
                borderRadius: "8px",
                color: "#16a34a",
                fontSize: "13px"
              }}>
                ✓ Notificação enviada com sucesso!
              </div>
            )}

            {/* Submit */}
            <button
              onClick={handleSubmit}
              disabled={submitting || !selectedOrg || !selectedUser || !title || !message}
              style={{
                padding: "12px 24px",
                borderRadius: "8px",
                border: "none",
                background: "var(--accent-action)",
                color: "white",
                cursor: submitting || !selectedOrg || !selectedUser || !title || !message ? "not-allowed" : "pointer",
                opacity: submitting || !selectedOrg || !selectedUser || !title || !message ? 0.5 : 1,
                fontSize: "14px",
                fontWeight: 600
              }}
            >
              {submitting ? "Enviando..." : "Enviar Notificação"}
            </button>
          </div>
        </div>

        {/* Preview */}
        <div>
          <h2 style={{ fontSize: "16px", fontWeight: 600, marginBottom: "16px" }}>
            Prévia
          </h2>
          <div
            style={{
              background: "var(--surface)",
              padding: "20px",
              borderRadius: "12px",
              border: "1px solid var(--line)",
              minHeight: "300px"
            }}
          >
            <div style={{ fontSize: "12px", color: "var(--muted)", marginBottom: "16px" }}>
              Como o usuário verá a notificação:
            </div>
            
            <div
              style={{
                padding: "16px",
                background: "var(--bg)",
                borderRadius: "8px",
                border: "1px solid var(--line)"
              }}
            >
              <div style={{ display: "flex", gap: "12px", alignItems: "start" }}>
                <div
                  style={{
                    width: "48px",
                    height: "48px",
                    borderRadius: "50%",
                    background: "linear-gradient(135deg, #2B2C2E 0%, #614943 100%)",
                    border: "2px solid var(--surface)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: "24px",
                    position: "relative"
                  }}
                >
                  <div style={{ display: "flex", gap: "4px" }}>
                    <div style={{ width: "6px", height: "6px", borderRadius: "50%", background: "#fff" }} />
                    <div style={{ width: "6px", height: "6px", borderRadius: "50%", background: "#fff" }} />
                  </div>
                  {priority === "urgent" && (
                    <div
                      style={{
                        position: "absolute",
                        top: "-4px",
                        right: "-4px",
                        width: "16px",
                        height: "16px",
                        borderRadius: "50%",
                        background: "#dc2626",
                        border: "2px solid var(--surface)",
                        fontSize: "12px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        color: "white"
                      }}
                    >
                      !
                    </div>
                  )}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: "14px", marginBottom: "4px" }}>
                    {title || "Título da notificação"}
                  </div>
                  <div style={{ fontSize: "12px", color: "var(--muted)", marginBottom: "8px" }}>
                    {message || "Mensagem da notificação..."}
                  </div>
                  {actionUrl && (
                    <div style={{ fontSize: "12px", color: "var(--rsbuild-terracotta)", fontWeight: 600 }}>
                      {actionLabel || "Ver mais"} →
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div style={{ marginTop: "16px", padding: "12px", background: "rgba(181, 88, 60, 0.05)", borderRadius: "8px", fontSize: "12px", color: "var(--muted)" }}>
              <strong>Nota:</strong> A Rubi muda de expressão e mostra um selo quando há avisos não lidos.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
