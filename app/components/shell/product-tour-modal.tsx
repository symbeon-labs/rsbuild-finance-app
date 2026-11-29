"use client";

import { useRef, useState } from "react";
import { useDialogBehavior } from "@/app/components/ui/dialog";
import { NavSection } from "@/app/types/workspace";
import { RsbuildIcon, type RsbuildIconName } from "@/app/components/rsbuild-icons";

type CapabilityStatus = "Disponível" | "Em validação" | "Em desenvolvimento" | "Planejado";

interface TourCapability {
  icon: RsbuildIconName;
  title: string;
  desc: string;
  status: CapabilityStatus;
}

interface TourStep {
  step: number;
  badge: string;
  title: string;
  subtitle: string;
  description: string;
  bullets: TourCapability[];
  userCanDo: string;
  whenToUse: string;
  howToUse: string[];
  whatToCheck: string;
  nextStep: string;
  operationalNote?: string;
  maturity: CapabilityStatus;
  targetSection?: NavSection;
  actionLabel?: string;
  tag: string;
}

const TOUR_STEPS: TourStep[] = [
  {
    step: 1, badge: "VISÃO EXECUTIVA", title: "Torre de Controle da Holding",
    subtitle: "Leia os sinais da operação e priorize o que exige atenção",
    description: "A Torre de Controle organiza indicadores financeiros, logísticos e de controladoria com base nos registros disponíveis na organização ativa. Use a visão para entender o cenário e decidir onde aprofundar a análise.",
    bullets: [
      { icon: "control-tower", title: "Visão por organização", desc: "Os dados exibidos pertencem ao contexto e às fontes disponíveis para a organização selecionada.", status: "Em validação" },
      { icon: "users", title: "Papéis e alçadas de acesso", desc: "As ações disponíveis dependem do perfil e das permissões configuradas.", status: "Disponível" },
      { icon: "analytics", title: "Indicadores executivos", desc: "Indicadores calculados a partir de extratos, títulos, conciliações e comprovantes disponíveis.", status: "Em validação" }
    ],
    userCanDo: "Identifique indicadores sem dados e pontos que merecem investigação.",
    whenToUse: "Use no acompanhamento da operação e antes de reuniões de gestão para localizar desvios, pendências e fontes ainda não alimentadas.",
    howToUse: ["Confirme se a organização selecionada é a que deseja analisar.", "Leia os indicadores e alertas disponíveis.", "Abra o módulo de origem para investigar números ou pendências."],
    whatToCheck: "Confira período, organização e suficiência das fontes. Um painel sem registros não significa necessariamente resultado zero.",
    nextStep: "Alimente ou revise a fonte correspondente — por exemplo, importe extratos ou consulte comprovantes — e retorne à Torre.",
    operationalNote: "Os indicadores dependem da cobertura e da qualidade dos dados. A visão da organização ativa não representa consolidação automática, em tempo real, de todas as empresas da holding.",
    maturity: "Em validação", targetSection: "torre-controle", actionLabel: "Explorar Torre de Controle", tag: "Gestão & Controladoria"
  },
  {
    step: 2, badge: "FINANÇAS", title: "Finanças & Ingestão de Extratos",
    subtitle: "Transforme arquivos bancários em movimentações consultáveis",
    description: "A área de Importações lê arquivos OFX ou CSV, apresenta os registros reconhecidos e permite revisar os dados antes de adicioná-los à organização.",
    bullets: [
      { icon: "finance", title: "Importação OFX/CSV", desc: "Prévia dos registros e identificação da estrutura do arquivo antes da confirmação.", status: "Disponível" },
      { icon: "search", title: "Consulta de movimentações", desc: "Consulta dos registros importados com busca e filtros por período e natureza.", status: "Disponível" },
      { icon: "analytics", title: "Visão gerencial", desc: "Entradas, saídas e saldo calculados a partir dos registros disponíveis.", status: "Disponível" }
    ],
    userCanDo: "Importe um extrato, revise a prévia e confirme somente quando os dados estiverem coerentes.",
    whenToUse: "Use quando receber o extrato bancário e precisar atualizar a base de movimentações para consulta e conciliação.",
    howToUse: ["Acesse Importações e selecione um arquivo CSV ou OFX de até 10 MB.", "Confira a quantidade de registros, banco, conta e estrutura identificada.", "Se necessário, vincule a uma conta bancária da organização; esse vínculo é opcional.", "Revise erros e registros da prévia. Cancele e corrija o arquivo se encontrar inconsistências.", "Confirme a importação e consulte os registros em Movimentações."],
    whatToCheck: "Compare datas, descrições, valores, entradas/saídas, conta e quantidade de registros com o extrato original. Verifique também a organização ativa.",
    nextStep: "Com as movimentações conferidas, avance para Conciliação se também tiver importado os títulos ou movimentos de referência do ERP.",
    operationalNote: "Importar um extrato adiciona movimentações à base; isso não significa que títulos foram conciliados ou baixados no ERP. A leitura depende da estrutura e da qualidade do arquivo.",
    maturity: "Disponível", targetSection: "importacoes", actionLabel: "Importar extrato", tag: "Finanças & Tesouraria"
  },
  {
    step: 3, badge: "RECONCILIAÇÃO", title: "Reconciliação & Baixas",
    subtitle: "Compare movimentos bancários e referências do ERP antes de decidir",
    description: "A mesa de conciliação compara movimentações bancárias com movimentos ou títulos importados, apresenta possíveis correspondências e permite revisar divergências. A decisão deve ser consciente e rastreável.",
    bullets: [
      { icon: "matching", title: "Correspondência assistida", desc: "Sugestões para relacionar um movimento bancário a um registro de referência.", status: "Em validação" },
      { icon: "audit", title: "Análise de divergências", desc: "Revisão de valores, datas e diferenças antes de confirmar ou desfazer uma relação.", status: "Em validação" },
      { icon: "document", title: "Exportação de lote", desc: "Geração de arquivo para conferência e eventual utilização no sistema de origem.", status: "Em validação" }
    ],
    userCanDo: "Selecione um movimento, examine os candidatos e só confirme uma correspondência quando houver evidência suficiente.",
    whenToUse: "Use depois de importar extratos bancários e movimentos ou títulos que servirão de referência para a conferência.",
    howToUse: ["Carregue os movimentos ou títulos de referência do ERP, quando necessário.", "Abra os pendentes e selecione uma movimentação bancária.", "Compare candidato, valor, data e identificação; sugestão não é confirmação automática.", "Se a correspondência for manual ou divergente, registre a justificativa solicitada e confirme somente se tiver autorização.", "Revise o resultado nas abas de conciliados e pendentes; exporte arquivo quando precisar levá-lo ao sistema de origem."],
    whatToCheck: "Confirme se os dois registros representam a mesma operação. Investigue diferenças de valor, tarifas, datas, pagamentos agrupados e transferências internas. Respeite as permissões do seu perfil.",
    nextStep: "Revise as decisões e, se necessário, exporte o arquivo para conferência ou importação manual no ERP.",
    operationalNote: "A conciliação não executa baixa diretamente no ERP nem sincroniza automaticamente com ele. Exportações geram arquivos para conferência e eventual importação manual.",
    maturity: "Em validação", targetSection: "conciliacao", actionLabel: "Abrir Conciliação", tag: "Reconciliação ERP"
  },
  {
    step: 4, badge: "LOGÍSTICA", title: "Logística & Comprovantes de Entrega",
    subtitle: "Organize evidências, revise pedidos e acompanhe pendências",
    description: "O módulo reúne o protocolo de comprovantes de entrega e a interpretação assistida de pedidos. A informação estruturada facilita a revisão operacional, mas não substitui a conferência humana.",
    bullets: [
      { icon: "delivery", title: "Comprovantes e canhotos", desc: "Importação de CSV, consulta dos registros e atualização de informações de entrega.", status: "Em validação" },
      { icon: "alert", title: "Pendências documentais", desc: "Indicadores de cobertura e registros que precisam de conferência.", status: "Em validação" },
      { icon: "document", title: "Interpretação de pedidos", desc: "Leitura assistida de mensagens com prévia estruturada para revisão.", status: "Em validação" }
    ],
    userCanDo: "Importe comprovantes ou cole uma mensagem de pedido, revise os dados interpretados e só então confirme a ação disponível.",
    whenToUse: "Use para acompanhar documentação de entregas e organizar pedidos recebidos por mensagem antes de encaminhar a operação.",
    howToUse: ["Em Canhotos, importe o CSV de comprovantes da organização ativa.", "Revise os registros, metadados do recebedor e pendências exibidas.", "Atualize a confirmação de recebimento somente após conferência operacional.", "Em Pedidos, cole a mensagem recebida e execute a interpretação.", "Confira cliente, itens, quantidades, caixas e valores na prévia antes de confirmar ou registrar o pedido."],
    whatToCheck: "Verifique organização, documento fiscal, destinatário, datas e dados do recebedor. Na interpretação de pedidos, confira produtos, quantidades, unidades e valores.",
    nextStep: "Use os registros revisados para acompanhar pendências e consulte a Torre de Controle para observar os indicadores logísticos disponíveis.",
    operationalNote: "Os comprovantes importados são persistidos no banco da organização ativa, mas a tela não autentica assinaturas nem comprova a entrega por conta própria. Indicadores de cobertura representam metadados, não autenticidade da evidência. A interpretação de mensagens exige revisão humana.",
    maturity: "Em validação", targetSection: "canhotos", actionLabel: "Consultar Comprovantes", tag: "Expedição & Logística"
  },
  {
    step: 5, badge: "AUDITORIA & GOVERNANÇA", title: "RS Guardião",
    subtitle: "Transforme sinais e registros em pontos de revisão",
    description: "O RS Guardião apoia a leitura de indicadores e a supervisão de ações por meio das informações disponíveis no workspace. Use os diagnósticos como orientação para investigar, não como decisão automática.",
    bullets: [
      { icon: "guardian", title: "Diagnóstico operacional", desc: "Indicadores calculados a partir das fontes disponíveis, com composição dependente dos dados.", status: "Em validação" },
      { icon: "audit", title: "Rastreabilidade de ações", desc: "Consulta de eventos registrados, como importações, alterações e decisões.", status: "Em validação" },
      { icon: "approval", title: "Supervisão humana", desc: "Ações críticas continuam sujeitas à revisão e às permissões do usuário.", status: "Disponível" }
    ],
    userCanDo: "Investigue alertas, identifique a origem do dado e encaminhe cada pendência ao responsável adequado.",
    whenToUse: "Use em revisões de controle interno, ao investigar divergências ou quando precisar entender quem realizou uma ação registrada.",
    howToUse: ["Observe quais fontes contribuíram para os indicadores.", "Identifique alertas ou resultados que precisam de explicação.", "Acesse a trilha de auditoria e filtre por tipo ou pesquise registros.", "Confira data, responsável, entidade e detalhes disponíveis no evento.", "Encaminhe a pendência para revisão humana; não execute ações críticas apenas com base no indicador."],
    whatToCheck: "Verifique cobertura suficiente de dados, organização e período do evento e se seu perfil possui autorização para a ação seguinte.",
    nextStep: "Registre a conclusão no processo operacional adequado e volte ao painel para acompanhar os dados após a correção.",
    operationalNote: "Os indicadores são experimentais e dependem da cobertura e da qualidade dos dados. O painel não certifica conformidade contábil, fiscal ou jurídica e não substitui auditoria profissional.",
    maturity: "Em validação", targetSection: "torre-controle", actionLabel: "Ver Painel de Governança", tag: "Auditoria & Governança"
  }
];
interface ProductTourModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateToSection?: (section: NavSection) => void;
}

export function ProductTourModal({
  isOpen,
  onClose,
  onNavigateToSection
}: ProductTourModalProps) {
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogBehavior(isOpen, onClose, dialogRef);

  if (!isOpen) return null;

  const currentStep = TOUR_STEPS[currentStepIndex];
  const isFirst = currentStepIndex === 0;
  const isLast = currentStepIndex === TOUR_STEPS.length - 1;

  function handleNext() {
    if (isLast) {
      handleComplete();
    } else {
      setCurrentStepIndex((prev) => prev + 1);
    }
  }

  function handlePrev() {
    if (!isFirst) {
      setCurrentStepIndex((prev) => prev - 1);
    }
  }

  function handleComplete() {
    try {
      localStorage.setItem("rsbuild_tour_completed_v1", "true");
    } catch {
      // Ignora erro de localStorage em modo privado
    }
    onClose();
  }

  function handleGoToSection() {
    if (currentStep.targetSection && onNavigateToSection) {
      onNavigateToSection(currentStep.targetSection);
    }
    handleComplete();
  }

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="rsbuild-tour-overlay"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        background: "rgba(10, 11, 14, 0.78)",
        backdropFilter: "blur(6px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "20px"
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="tour-modal-title"
    >
      <div
        className="rsbuild-tour-dialog"
        style={{
          width: "100%",
          maxWidth: "680px",
          background: "var(--surface, #18191C)",
          border: "1px solid var(--line, #2E3036)",
          borderRadius: "14px",
          boxShadow: "0 24px 64px rgba(0,0,0,0.45), 0 0 0 1px rgba(181, 88, 60, 0.25)",
          color: "var(--ink, #F4F1EA)",
          overflow: "hidden",
          animation: "tourModalFadeIn 0.22s ease-out"
        }}
      >
        {/* Barra de Progresso Superior */}
        <div style={{ height: "4px", background: "rgba(255,255,255,0.08)", width: "100%", display: "flex" }}>
          {TOUR_STEPS.map((s, idx) => (
            <div
              key={s.step}
              style={{
                flex: 1,
                background:
                  idx <= currentStepIndex
                    ? "var(--rsbuild-terracotta, #B5583C)"
                    : "transparent",
                transition: "background 0.3s ease"
              }}
            />
          ))}
        </div>

        {/* Header do Card */}
        <div
          className="rsbuild-tour-header"
          style={{
            padding: "20px 24px 14px",
            borderBottom: "1px solid var(--line, #2E3036)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: "12px"
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
              <span
                style={{
                  fontSize: "12px",
                  fontWeight: 700,
                  letterSpacing: "0.08em",
                  color: "var(--rsbuild-terracotta, #B5583C)",
                  background: "rgba(181, 88, 60, 0.12)",
                  padding: "2px 8px",
                  borderRadius: "4px",
                  border: "1px solid rgba(181, 88, 60, 0.3)"
                }}
              >
                {currentStep.badge}
              </span>
              <span style={{ fontSize: "12px", color: "var(--muted, #77716B)" }}>
                Passo {currentStep.step} de {TOUR_STEPS.length} · {currentStep.tag}
              </span>
            </div>
            <h2
              className="rsbuild-tour-title"
              id="tour-modal-title"
              style={{
                margin: 0,
                fontSize: "22px",
                fontWeight: 600,
                color: "var(--ink, #F4F1EA)",
                letterSpacing: "-0.01em"
              }}
            >
              {currentStep.title}
            </h2>
            <p
              className="rsbuild-tour-subtitle"
              style={{
                margin: "4px 0 0",
                fontSize: "14px",
                color: "var(--muted, #77716B)",
                lineHeight: "1.4"
              }}
            >
              {currentStep.subtitle}
            </p>
          </div>

          <button
            className="rsbuild-tour-close"
            onClick={handleComplete}
            style={{
              background: "transparent",
              border: "none",
              color: "var(--muted, #9B9A97)",
              fontSize: "18px",
              cursor: "pointer",
              padding: "4px 8px",
              borderRadius: "4px",
              lineHeight: 1
            }}
            title="Fechar guia"
            aria-label="Fechar guia"
          >
            ✕
          </button>
        </div>

        {/* Corpo do Conteúdo */}
        <div style={{ padding: "20px 24px" }}>
          <p
            className="rsbuild-tour-description"
            style={{
              fontSize: "14px",
              lineHeight: "1.6",
              color: "var(--ink, #2B2C2E)",
              margin: "0 0 16px"
            }}
          >
            {currentStep.description}
          </p>

          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "12px" }}>
            <span style={{ fontSize: "12px", fontWeight: 700, letterSpacing: "0.06em", color: "var(--muted, #77716B)" }}>
              MATURIDADE DO MÓDULO
            </span>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                border: "1px solid rgba(181, 88, 60, 0.35)",
                background: "rgba(181, 88, 60, 0.10)",
                color: "var(--rsbuild-terracotta, #B5583C)",
                borderRadius: "999px",
                padding: "3px 9px",
                fontSize: "12px",
                fontWeight: 700
              }}
            >
              {currentStep.maturity}
            </span>
          </div>

          <div className="rsbuild-tour-guidance" style={{ marginBottom: "14px", padding: "13px", borderRadius: "8px", background: "rgba(255,255,255,0.025)", border: "1px solid var(--line, #2E3036)" }}>
            <strong style={{ display: "block", fontSize: "12px", color: "var(--ink, #2B2C2E)", marginBottom: "4px" }}>Quando usar</strong>
            <span style={{ display: "block", fontSize: "13px", lineHeight: "1.55", color: "var(--muted, #77716B)" }}>{currentStep.whenToUse}</span>
            <strong style={{ display: "block", fontSize: "12px", color: "var(--ink, #2B2C2E)", margin: "12px 0 5px" }}>Como executar</strong>
            <ol style={{ margin: 0, paddingLeft: "18px", fontSize: "13px", lineHeight: "1.65", color: "var(--muted, #77716B)" }}>
              {currentStep.howToUse.map((item, index) => <li key={index}>{item}</li>)}
            </ol>
            <strong style={{ display: "block", fontSize: "12px", color: "var(--ink, #2B2C2E)", margin: "12px 0 4px" }}>O que conferir</strong>
            <span style={{ display: "block", fontSize: "13px", lineHeight: "1.55", color: "var(--muted, #77716B)" }}>{currentStep.whatToCheck}</span>
            <strong style={{ display: "block", fontSize: "12px", color: "var(--ink, #2B2C2E)", margin: "12px 0 4px" }}>Próxima etapa</strong>
            <span style={{ display: "block", fontSize: "13px", lineHeight: "1.55", color: "var(--muted, #77716B)" }}>{currentStep.nextStep}</span>
          </div>

          {/* Grid de Destaques / Bullets */}
          <div
            style={{
              display: "grid",
              gap: "10px",
              background: "var(--surface-raised, rgba(255,255,255,0.03))",
              padding: "14px",
              borderRadius: "10px",
              border: "1px solid var(--line, #2E3036)"
            }}
          >
            {currentStep.bullets.map((b, i) => (
              <div key={i} className="rsbuild-tour-capability" style={{ display: "flex", gap: "10px", alignItems: "flex-start" }}>
                <span className="rsbuild-tour-capability-icon" style={{ display: "inline-flex", width: "30px", height: "30px", alignItems: "center", justifyContent: "center", marginTop: "1px" }}><RsbuildIcon name={b.icon} size={25} tone="primary" /></span>
                <div style={{ fontSize: "13px", lineHeight: "1.5" }}>
                  <div className="rsbuild-tour-capability-heading" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                    <strong className="rsbuild-tour-capability-title" style={{ color: "var(--ink, #F4F1EA)" }}>{b.title}</strong>
                    <span
                      style={{
                        fontSize: "12px",
                        fontWeight: 700,
                        padding: "2px 6px",
                        borderRadius: "999px",
                        border: "1px solid var(--line, #2E3036)",
                        color: b.status === "Disponível" ? "var(--green, #16A34A)" : "var(--muted, #9B9A97)"
                      }}
                    >
                      {b.status.toUpperCase()}
                    </span>
                  </div>
                  <span className="rsbuild-tour-capability-description" style={{ color: "var(--muted, #9B9A97)" }}>{b.desc}</span>
                </div>
              </div>
            ))}
          </div>
          {currentStep.operationalNote && (
            <div
              role="note"
              className="rsbuild-tour-note"
              style={{
                marginTop: "12px",
                padding: "10px 12px",
                borderRadius: "8px",
                border: "1px solid rgba(217, 204, 181, 0.18)",
                background: "rgba(217, 204, 181, 0.045)",
                color: "var(--muted, #B8B3AA)",
                fontSize: "12px",
                lineHeight: "1.45"
              }}
            >
              <strong style={{ color: "var(--ink-secondary, #D5D2CB)" }}>Nota operacional: </strong>
              {currentStep.operationalNote}
            </div>
          )}
        </div>

        {/* Footer com Navegação e Ações */}
        <div
          className="rsbuild-tour-footer"
          style={{
            padding: "14px 24px 18px",
            borderTop: "1px solid var(--line, #2E3036)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px"
          }}
        >
          <button
            className="rsbuild-tour-skip"
            type="button"
            onClick={handleComplete}
            style={{
              background: "transparent",
              border: "none",
              color: "var(--muted, #9B9A97)",
              fontSize: "12px",
              cursor: "pointer",
              textDecoration: "underline"
            }}
          >
            Pular introdução
          </button>

          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            {currentStep.actionLabel && currentStep.targetSection && (
              <button
                className="rsbuild-tour-action"
                type="button"
                onClick={handleGoToSection}
                style={{
                  background: "transparent",
                  border: "1px solid var(--line, #2E3036)",
                  color: "var(--ink, #F4F1EA)",
                  padding: "7px 12px",
                  borderRadius: "6px",
                  fontSize: "12px",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "6px"
                }}
              >
                <span>🚀</span>
                <span>{currentStep.actionLabel}</span>
              </button>
            )}

            {!isFirst && (
              <button
                className="rsbuild-tour-secondary"
                type="button"
                onClick={handlePrev}
                style={{
                  background: "var(--surface-raised, rgba(255,255,255,0.06))",
                  border: "1px solid var(--line, #2E3036)",
                  color: "var(--ink, #F4F1EA)",
                  padding: "7px 14px",
                  borderRadius: "6px",
                  fontSize: "12px",
                  cursor: "pointer"
                }}
              >
                Anterior
              </button>
            )}

            <button
              className="rsbuild-tour-primary"
              type="button"
              onClick={handleNext}
              style={{
                background: "var(--rsbuild-terracotta, #B5583C)",
                border: "none",
                color: "#FFFFFF",
                padding: "7px 18px",
                borderRadius: "6px",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
                boxShadow: "0 2px 8px rgba(181, 88, 60, 0.4)"
              }}
            >
              {isLast ? "Concluir Guia ✓" : "Próximo →"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
