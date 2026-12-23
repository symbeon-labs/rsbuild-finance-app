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
        background: `linear-gradient(120deg, ${identity.brandSoft}, var(--surface) 62%)`,
        borderLeft: `5px solid ${identity.brandColor}`
      }}
    >
      <span className="workspace-identity-banner">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={identity.bannerUrl}
          alt={name}
          onError={(event) => {
            const fallback = resolveWorkspaceIdentity({ slug }).bannerUrl;
            if (!event.currentTarget.src.endsWith(fallback)) event.currentTarget.src = fallback;
          }}
        />
      </span>
      <span className="workspace-identity-copy">
        <span className="workspace-identity-tagline" style={{ color: identity.brandColor }}>
          {identity.tagline.toUpperCase()}
        </span>
        <h1 id="workspace-launcher-title">{name}</h1>
        {headline && <span className="workspace-identity-headline">{headline}</span>}
      </span>
      <span
        className="status-pill workspace-identity-badge"
        style={{ color: identity.brandColor, borderColor: identity.brandColor }}
      >
        {identity.environmentBadge}
      </span>
    </header>
  );
}
