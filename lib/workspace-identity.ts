export type WorkspaceIdentity = {
  bannerUrl: string;
  brandColor: string;
  brandSoft: string;
  tagline: string;
  environmentBadge: string;
};

const IDENTITIES: Record<string, Omit<WorkspaceIdentity, "environmentBadge">> = {
  mundo_sabor: {
    bannerUrl: "/brand-assets/mundo-sabor-banner.webp",
    brandColor: "#E56A2F",
    brandSoft: "#FFF1E9",
    tagline: "Indústria & Atacado de Alimentos"
  },
  hub_acai: {
    bannerUrl: "/brand-assets/hub-acai-banner.webp",
    brandColor: "#7C3AED",
    brandSoft: "#F5F3FF",
    tagline: "Distribuição de Polpas & Sorvetes"
  },
  rsbuild: {
    bannerUrl: "/brand/rsbuild-logo-primary.svg",
    brandColor: "#B5583C",
    brandSoft: "#F9F3F1",
    tagline: "Central de controle e governança"
  }
};

/** Identidade de apresentação do workspace: personalização salva vence o preset. */
export function resolveWorkspaceIdentity(input: {
  slug: string;
  logoUrl?: string;
  brandColor?: string;
  tagline?: string;
}): WorkspaceIdentity {
  const baseSlug = input.slug.replace(/_qa$/, "");
  const preset = IDENTITIES[baseSlug];
  const isQa = input.slug.endsWith("_qa");
  return {
    bannerUrl: input.logoUrl || preset?.bannerUrl || "/brand/rsbuild-logo-primary.svg",
    brandColor: input.brandColor || preset?.brandColor || "#B5583C",
    brandSoft: preset?.brandSoft || "#F9F3F1",
    tagline: input.tagline || preset?.tagline || "Workspace operacional",
    environmentBadge: isQa ? "HOMOLOGAÇÃO · QA" : baseSlug === "rsbuild" ? "CENTRAL RSBUILD" : "OPERACIONAL"
  };
}
