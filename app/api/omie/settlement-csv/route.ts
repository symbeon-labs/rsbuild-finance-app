/**
 * POST /api/omie/settlement-csv — APOSENTADO (lote 1 auditoria 2026-12-28).
 *
 * O CSV legado aceitava matches declarados pelo cliente, sem régua do
 * servidor e sem marca de exportado: importar o CSV e baixar na mesa
 * duplicava a baixa no Omie, e "pronto" não executado virava linha.
 * Retorno Omie nasce só de baixa executada, pela planilha oficial em
 * POST /api/omie/return-spreadsheet (status/origem conferidos no
 * servidor, marca já-exportado por decisão, registro fail-closed).
 */
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST() {
  return NextResponse.json(
    {
      error: "settlement_csv_retired",
      detail:
        "CSV legado de baixas aposentado: ele aceitava matches do cliente sem conferir execução e podia duplicar baixa no Omie. Use Fechamento → Exportar formato Omie, que gera a planilha oficial só de baixas executadas.",
    },
    { status: 410, headers: { "Cache-Control": "private, no-store" } }
  );
}
