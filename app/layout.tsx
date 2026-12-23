import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./components/ai/assistant-motion.css";
import "./components/ui/ui.css";
import "./responsive-shell.css";
import "./pwa.css";
import "./pwa-install.css";
import "./fluidez.css";
import "./topbar-modern.css";
import "./shell-responsive.css";
import { PwaServiceWorker } from "./components/pwa/pwa-service-worker";
import { PwaInstallPrompt } from "./components/pwa/pwa-install-prompt";

export const metadata: Metadata = {
  applicationName: "RSBUILD OS",
  title: "RSBUILD OS | Central de Operações",
  description: "Ambiente multiempresa da RSBUILD para organizar operações, dados, processos e módulos evolutivos.",
  icons: {
    icon: [
      { url: "/brand/rsbuild-s-white.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [
      { url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  appleWebApp: {
    capable: true,
    title: "RSBUILD",
    statusBarStyle: "black-translucent",
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  themeColor: "#242528",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                var savedTheme = localStorage.getItem('rsbuild_theme');
                if (savedTheme === 'dark' || savedTheme === 'sand') {
                  document.documentElement.setAttribute('data-theme', savedTheme);
                } else {
                  document.documentElement.setAttribute('data-theme', 'sand');
                }
              } catch(e) {}
            `
          }}
        />
      </head>
      <body>
        {children}
        <PwaServiceWorker />
        <PwaInstallPrompt />
      </body>
    </html>
  );
}
