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
  },
  // Só o QA por enquanto: produção Nutrir segue casca segurada, sem preset,
  // para não se apresentar como workspace vivo antes do provisionamento.
  // Verde provisório até a identidade oficial do cliente chegar.
  nutrir_qa: {
    bannerUrl: "/brand/rsbuild-logo-primary.svg",
    brandColor: "#1F7A4D",
    brandSoft: "#EAF5EE",
    tagline: "Financeiro · Ciclo 1 — Homologação"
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
  // Preset do slug exato vence o da empresa-mãe (ex.: nutrir_qa sem preset de produção).
  const preset = IDENTITIES[input.slug] ?? IDENTITIES[baseSlug];
  const isQa = input.slug.endsWith("_qa");
  return {
    bannerUrl: input.logoUrl || preset?.bannerUrl || "/brand/rsbuild-logo-primary.svg",
    brandColor: input.brandColor || preset?.brandColor || "#B5583C",
    brandSoft: preset?.brandSoft || "#F9F3F1",
    tagline: input.tagline || preset?.tagline || "Workspace operacional",
    environmentBadge: isQa ? "HOMOLOGAÇÃO · QA" : baseSlug === "rsbuild" ? "CENTRAL RSBUILD" : "OPERACIONAL"
  };
}
