"use client";

import { useState } from "react";
import { AIPetButton } from "@/app/components/ai/ai-pet-button";
import { Sidebar } from "@/app/components/shell/sidebar";
import type { ModuleType, NavSection } from "@/app/types/workspace";

const SCREENS: { id: NavSection; title: string; note: string }[] = [
  { id: "workspace", title: "Início", note: "Resumo do workspace operacional." },
  { id: "visao-geral", title: "Financeiro", note: "Indicadores e livro caixa." },
  { id: "baixas", title: "Conciliação", note: "Mesa de revisão de títulos." },
  { id: "auditoria", title: "Auditoria", note: "Trilha e governança." }
];

export function ShellPreview() {
  const [module, setModule] = useState<ModuleType>("finance");
  const [section, setSection] = useState<NavSection>("workspace");
  const screen = SCREENS.find((item) => item.id === section) ?? SCREENS[0];

  return (
    <main className="app-shell">
      <Sidebar
        companyName="Mundo do Sabor QA"
        companyLogoUrl="/brand-assets/mundo-sabor-banner.webp"
        activeModule={module}
        section={section}
        enabledModules={{ finance: true, reconciliation: true, logistics: false, audit: true }}
        currentOrgId="mundo_sabor_qa"
        onSelectModule={setModule}
        onSelectSection={setSection}
        onOpenConfig={() => undefined}
        onSignOut={async () => undefined}
      />
      <section className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <div className="breadcrumb">Boa noite, Neo</div>
            <strong>Mundo do Sabor QA / {screen.title}</strong>
          </div>
          <div className="topbar-right">
            <button type="button" className="secondary-button">Claro</button>
            <button type="button" className="secondary-button">Limpar sessão</button>
            <button type="button" className="primary-button">Workspaces</button>
          </div>
        </header>
        <div className="holding-context-band">
          <div>Workspace operacional de <strong>Mundo do Sabor QA</strong></div>
          <button type="button" className="text-button">Voltar à Central de Controle RSBUILD</button>
        </div>
        <div className="content">
          {SCREENS.map((item) => (
            <section key={item.id} className="panel" aria-label={item.title} hidden={item.id !== section}>
              <div className="page-heading">
                <div>
                  <h1>{item.title}</h1>
                  <p>{item.note} Prévia local da casca, sem dados de organização.</p>
                </div>
              </div>
              <p>O conteúdo desta tela permanece dentro da área principal. A Rubi fica no canto da janela e não cobre o retorno à central.</p>
            </section>
          ))}
        </div>
      </section>
      <AIPetButton currentSection={section} />
    </main>
  );
}
