import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "RSBUILD OS — Central de Operações",
    short_name: "RSBUILD",
    description: "Ambiente multiempresa da RSBUILD para organizar operações, dados, processos e módulos evolutivos.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "any",
    lang: "pt-BR",
    dir: "ltr",
    categories: ["business", "productivity", "finance"],
    background_color: "#1a1b1e",
    theme_color: "#242528",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/brand/rsbuild-s-white.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
