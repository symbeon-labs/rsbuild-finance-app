"use client";

import { RelatoriosDreView } from "@/app/components/finance/relatorios-dre-view";
import type { TorreContext } from "./use-torre-controle";

export function TorreDreTab({ ctx }: { ctx: TorreContext }) {
  const { organizationId, records } = ctx;

  return (
    <RelatoriosDreView
      records={records}
      organizationId={organizationId}
      isLoading={false}
      embedded
    />
  );
}
