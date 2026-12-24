/**
 * Navegação da Torre de Controle pelo processo real.
 *
 * A barra antiga (Visão executiva · Fluxo 7–60d · Controladoria &
 * Trilha · Evidências & ERP · Resultado de Caixa) duplicava os núcleos
 * do instrumento da Torre e virou aba obsoleta. No lugar entra a trilha
 * do trabalho — Entradas → Conciliar → Fechamento → Auditoria — cada
 * passo levando à camada onde o humano age, com estado da mesma fonte
 * única da Central (opsStats). Sem leitura, nenhum número inventado:
 * o passo mostra "lendo…" e continua navegável.
 */
import type { TorreOpsStats } from "./torre-rubi";

export type TorreProcessStep = {
  id: "entradas" | "conciliar" | "fechamento" | "auditoria";
  label: string;
  icon: "integration" | "reconciliation" | "import" | "audit";
  target: string;
  /** Estado honesto do passo; null enquanto a leitura não chegou. */
  status: string | null;
  /** Destaque quando o passo pede ação humana agora. */
  attention: boolean;
};

const fmt = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0).toLocaleString("pt-BR");

export function torreProcessNav(
  opsStats: TorreOpsStats | undefined,
  auditAlerts: number | undefined
): TorreProcessStep[] {
  return [
    {
      id: "entradas",
      label: "Entradas",
      icon: "integration",
      target: "integracao-omie",
      status: opsStats ? `${fmt(opsStats.movementsCount)} movimentos no registro` : null,
      attention: false
    },
    {
      id: "conciliar",
      label: "Conciliar",
      icon: "reconciliation",
      target: "conciliacao",
      status: opsStats ? `${fmt(opsStats.pendingReviewCount)} aguardando revisão` : null,
      attention: Boolean(opsStats && opsStats.pendingReviewCount > 0)
    },
    {
      id: "fechamento",
      label: "Fechamento",
      icon: "import",
      target: "ciclo-mensal",
      status: opsStats ? `${fmt(opsStats.readyToSettleCount)} prontos para baixa` : null,
      attention: Boolean(opsStats && opsStats.readyToSettleCount > 0)
    },
    {
      id: "auditoria",
      label: "Auditoria",
      icon: "audit",
      target: "auditoria",
      status: typeof auditAlerts === "number" ? `${fmt(auditAlerts)} alerta(s) na trilha` : null,
      attention: Boolean(auditAlerts && auditAlerts > 0)
    }
  ];
}
