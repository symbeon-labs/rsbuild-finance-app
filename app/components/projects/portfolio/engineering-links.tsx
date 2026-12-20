"use client";

import { useEffect, useState } from "react";

export type EngineeringLink = {
  id: string;
  project_id: string;
  url: string;
  link_type: string;
  title: string;
  description: string;
  tags: string[];
  created_at: string;
  updated_at: string;
};

const LINK_TYPE_LABELS: Record<string, string> = {
  github: "GitHub",
  drive: "Google Drive",
  notion: "Notion",
  figma: "Figma",
  confluence: "Confluence",
  jira: "Jira",
  linear: "Linear",
  miro: "Miro",
  docs: "Documentação",
  other: "Outro"
};

const LINK_TYPE_COLORS: Record<string, string> = {
  github: "#24292f",
  drive: "#4285f4",
  notion: "#000000",
  figma: "#f24e1e",
  confluence: "#1868db",
  jira: "#0052cc",
  linear: "#5e6ad2",
  miro: "#050038",
  docs: "#6b7280",
  other: "#9ca3af"
};

export function EngineeringLinksPanel({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const [links, setLinks] = useState<EngineeringLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingLink, setEditingLink] = useState<EngineeringLink | null>(null);
  const [saving, setSaving] = useState(false);

  // Form state
  const [formUrl, setFormUrl] = useState("");
  const [formType, setFormType] = useState("github");
  const [formTitle, setFormTitle] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formTags, setFormTags] = useState("");

  const loadLinks = async () => {
    try {
      setLoading(true);
      const res = await fetch(`/api/engineering-links?projectId=${projectId}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Falha ao carregar links");
      const data = await res.json();
      setLinks(data.links ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro desconhecido");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLinks();
  }, [projectId]);

  const resetForm = () => {
    setFormUrl("");
    setFormType("github");
    setFormTitle("");
    setFormDescription("");
    setFormTags("");
    setEditingLink(null);
    setShowForm(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formUrl || !formTitle) return;

    setSaving(true);
    try {
      const tags = formTags.split(",").map((t) => t.trim()).filter(Boolean);
      const body = {
        projectId,
        url: formUrl,
        linkType: formType,
        title: formTitle,
        description: formDescription,
        tags
      };

      const url = editingLink ? `/api/engineering-links/${editingLink.id}` : "/api/engineering-links";
      const method = editingLink ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editingLink ? { ...body, projectId: undefined } : body)
      });

      if (!res.ok) throw new Error("Falha ao salvar link");
      await loadLinks();
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (linkId: string) => {
    if (!confirm("Remover este link?")) return;
    try {
      const res = await fetch(`/api/engineering-links/${linkId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Falha ao remover link");
      await loadLinks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao remover");
    }
  };

  const startEdit = (link: EngineeringLink) => {
    setEditingLink(link);
    setFormUrl(link.url);
    setFormType(link.link_type);
    setFormTitle(link.title);
    setFormDescription(link.description);
    setFormTags(link.tags.join(", "));
    setShowForm(true);
  };

  if (loading) return <div className="panel">Carregando links de engenharia...</div>;
  if (error) return <div className="notice" role="alert">{error}</div>;

  return (
    <div className="panel" style={{ marginTop: "20px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
        <div>
          <div className="eyebrow">ENGENHARIA</div>
          <h3 style={{ margin: "4px 0 0" }}>Repositório de Links</h3>
          <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--muted)" }}>
            Fontes de dados, documentação e interfaces do projeto
          </p>
        </div>
        {canEdit && (
          <button
            className="primary-button"
            type="button"
            onClick={() => { resetForm(); setShowForm(true); }}
          >
            ＋ Adicionar link
          </button>
        )}
      </div>

      {showForm && canEdit && (
        <form onSubmit={handleSubmit} className="panel" style={{ marginBottom: "16px", padding: "16px", background: "var(--surface-raised, rgba(0,0,0,0.02))" }}>
          <h4 style={{ margin: "0 0 12px" }}>{editingLink ? "Editar link" : "Novo link"}</h4>
          <div style={{ display: "grid", gap: "12px" }}>
            <div>
              <label style={{ fontSize: "12px", fontWeight: 600, display: "block", marginBottom: "4px" }}>URL *</label>
              <input
                type="url"
                required
                value={formUrl}
                onChange={(e) => setFormUrl(e.target.value)}
                placeholder="https://github.com/org/repo"
                style={{ width: "100%" }}
              />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: "12px" }}>
              <div>
                <label style={{ fontSize: "12px", fontWeight: 600, display: "block", marginBottom: "4px" }}>Tipo *</label>
                <select
                  value={formType}
                  onChange={(e) => setFormType(e.target.value)}
                  style={{ width: "100%" }}
                >
                  {Object.entries(LINK_TYPE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ fontSize: "12px", fontWeight: 600, display: "block", marginBottom: "4px" }}>Título *</label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Nome descritivo do link"
                  style={{ width: "100%" }}
                />
              </div>
            </div>
            <div>
              <label style={{ fontSize: "12px", fontWeight: 600, display: "block", marginBottom: "4px" }}>Descrição</label>
              <textarea
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                placeholder="Contexto ou propósito do link"
                rows={2}
                style={{ width: "100%" }}
              />
            </div>
            <div>
              <label style={{ fontSize: "12px", fontWeight: 600, display: "block", marginBottom: "4px" }}>Tags (separadas por vírgula)</label>
              <input
                type="text"
                value={formTags}
                onChange={(e) => setFormTags(e.target.value)}
                placeholder="api, frontend, docs"
                style={{ width: "100%" }}
              />
            </div>
            <div style={{ display: "flex", gap: "8px" }}>
              <button className="primary-button" type="submit" disabled={saving}>
                {saving ? "Salvando..." : editingLink ? "Atualizar" : "Adicionar"}
              </button>
              <button className="secondary-button" type="button" onClick={resetForm}>
                Cancelar
              </button>
            </div>
          </div>
        </form>
      )}

      {links.length === 0 ? (
        <div className="table-empty">Nenhum link cadastrado. Adicione repositórios, documentação e interfaces do projeto.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {links.map((link) => (
            <div
              key={link.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "12px",
                padding: "12px",
                border: "1px solid var(--line)",
                borderRadius: "8px",
                background: "var(--surface)"
              }}
            >
              <div
                style={{
                  width: "40px",
                  height: "40px",
                  borderRadius: "8px",
                  background: LINK_TYPE_COLORS[link.link_type] || LINK_TYPE_COLORS.other,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#fff",
                  fontWeight: 700,
                  fontSize: "12px",
                  flexShrink: 0
                }}
              >
                {LINK_TYPE_LABELS[link.link_type]?.slice(0, 2).toUpperCase() || "??"}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ fontWeight: 600, color: "var(--foreground)", textDecoration: "none" }}
                  >
                    {link.title}
                  </a>
                  <span
                    style={{
                      fontSize: "12.5px",
                      fontWeight: 600,
                      padding: "2px 8px",
                      borderRadius: "4px",
                      background: "var(--surface-raised, rgba(0,0,0,0.04))",
                      color: "var(--muted)"
                    }}
                  >
                    {LINK_TYPE_LABELS[link.link_type] || link.link_type}
                  </span>
                </div>
                {link.description && (
                  <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {link.description}
                  </p>
                )}
                {link.tags.length > 0 && (
                  <div style={{ display: "flex", gap: "4px", marginTop: "6px", flexWrap: "wrap" }}>
                    {link.tags.map((tag) => (
                      <span
                        key={tag}
                        style={{
                          fontSize: "12.5px",
                          padding: "2px 6px",
                          borderRadius: "4px",
                          background: "var(--surface-raised, rgba(0,0,0,0.04))",
                          color: "var(--muted)"
                        }}
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              {canEdit && (
                <div style={{ display: "flex", gap: "6px", flexShrink: 0 }}>
                  <button
                    className="secondary-button"
                    type="button"
                    onClick={() => startEdit(link)}
                    style={{ padding: "6px 12px", fontSize: "12px" }}
                  >
                    Editar
                  </button>
                  <button
                    className="secondary-button"
                    type="button"
                    onClick={() => handleDelete(link.id)}
                    style={{ padding: "6px 12px", fontSize: "12px", color: "#DC2626" }}
                  >
                    Remover
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
