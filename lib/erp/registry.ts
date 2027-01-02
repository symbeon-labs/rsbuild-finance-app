import {
  checkErpAdapterDeclaration,
  type ErpAdapterDeclaration,
} from "./contract";
import { OMIE_ERP_ADAPTER } from "./omie-adapter";

/**
 * Registro de adaptadores ERP certificados contra o contrato vigente.
 * ERP novo entra aqui somente com declaração conforme; a suíte de
 * conformidade reprova declaração fora do contrato antes de produção.
 */
export const ERP_ADAPTERS: readonly ErpAdapterDeclaration[] = [OMIE_ERP_ADAPTER];

export function findErpAdapter(adapterId: string): ErpAdapterDeclaration | null {
  return ERP_ADAPTERS.find((adapter) => adapter.adapterId === adapterId) ?? null;
}

export function assertErpRegistryConforms(): void {
  for (const adapter of ERP_ADAPTERS) {
    const issues = checkErpAdapterDeclaration(adapter);
    if (issues.length > 0) {
      throw new Error(
        `Adaptador ERP ${adapter.adapterId} fora do contrato: ${issues
          .map((issue) => issue.code)
          .join(", ")}`
      );
    }
  }
}
