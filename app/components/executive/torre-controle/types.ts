import type { FinancialRecord } from "@/lib/finance";
import type { ReceivableTitle, ReconciliationMatch } from "@/lib/reconciliation";
import type { DeliveryProof, DeliveryMetrics, ProtestoEvaluation } from "@/lib/delivery";
import type { ParsedWhatsAppOrder } from "@/lib/orders";
import type { TorreOpsStats } from "@/lib/torre-rubi";

export interface TorreControleViewProps {
  organizationId?: string;
  organizationSlug?: string;
  companyName?: string;
  isDirector?: boolean;
  canManageIntegration?: boolean;
  currentUserEmail?: string;
  isPlatformAdministrator?: boolean;
  records: FinancialRecord[];
  totals: { incoming: number; outgoing: number; balance: number };
  titles: ReceivableTitle[];
  matches: ReconciliationMatch[];
  proofs: DeliveryProof[];
  deliveryMetrics: DeliveryMetrics;
  evaluations: ProtestoEvaluation[];
  orders: ParsedWhatsAppOrder[];
  hubAcaiMetrics: {
    totalOrders: number;
    totalBoxes: number;
    totalRevenue: number;
    hrOccupancy: number;
  };
  /** Fonte única da Central (motor da mesa + registro): Torre não recalcula. */
  opsStats?: TorreOpsStats;
  opsStatsLoading?: boolean;
  hasSprintZone?: boolean; // Zona das Sprints apenas para RSBUILD
  onNavigateToTab: (tab: any, accountId?: string) => void;
}

export type TorreSubTab = "estrategia" | "fluxo" | "controladoria" | "sincronizacao" | "dre";
export type SeverityFilter = "all" | "high" | "medium" | "info";
