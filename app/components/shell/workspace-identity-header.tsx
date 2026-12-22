"use client";

import { resolveWorkspaceIdentity } from "@/lib/workspace-identity";

type Props = {
  slug: string;
  name: string;
  logoUrl?: string;
  brandColor?: string;
  tagline?: string;
  headline?: string;
};

/** Apresentação da empresa no topo da Central: banner, nome e cor, uma vez só. */
export function WorkspaceIdentityHeader({ slug, name, logoUrl, brandColor, tagline, headline }: Props) {
  const identity = resolveWorkspaceIdentity({ slug, logoUrl, brandColor, tagline });
  return (
    <header
      className="workspace-identity-header"
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 18,
        padding: "18px 22px",
        borderRadius: 18,
        background: `linear-gradient(120deg, ${identity.brandSoft}, var(--surface) 62%)`,
        border: "1px solid var(--line)",
        borderLeft: `5px solid ${identity.brandColor}`,
        boxShadow: "0 12px 34px rgba(0,0,0,.07)"
      }}
    >
      <span
        style={{
          display: "grid",
          placeItems: "center",
          flex: "0 1 240px",
          minWidth: 150,
          minHeight: 64,
          padding: "8px 14px",
          borderRadius: 14,
          background: "#fff",
          border: "1px solid var(--line)",
          overflow: "hidden"
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={identity.bannerUrl}
          alt={name}
          style={{ display: "block", width: "100%", maxHeight: 72, objectFit: "contain" }}
          onError={(event) => {
            const fallback = resolveWorkspaceIdentity({ slug }).bannerUrl;
            if (!event.currentTarget.src.endsWith(fallback)) event.currentTarget.src = fallback;
          }}
        />
      </span>
      <span style={{ display: "grid", gap: 3, flex: "1 1 260px", minWidth: 0 }}>
        <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: ".7px", color: identity.brandColor }}>
          {identity.tagline.toUpperCase()}
        </span>
        <h1 id="workspace-launcher-title" style={{ margin: 0, color: "var(--ink)", fontSize: "clamp(22px,2.5vw,28px)", lineHeight: 1.18 }}>
          {name}
        </h1>
        {headline && <span style={{ color: "var(--muted)", fontSize: 13.5, lineHeight: 1.5 }}>{headline}</span>}
      </span>
      <span
        className="status-pill"
        style={{ fontSize: 12, whiteSpace: "nowrap", color: identity.brandColor, borderColor: identity.brandColor }}
      >
        {identity.environmentBadge}
      </span>
    </header>
  );
}
