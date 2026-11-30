"use client";

import { useEffect, useState } from "react";
import { Button } from "@/app/components/ui/button";
import { CashFlowChart } from "@/app/components/ui/charts";
import { DataTable } from "@/app/components/ui/data-table";
import { DateField } from "@/app/components/ui/date-field";
import { Dialog } from "@/app/components/ui/dialog";
import { Icon } from "@/app/components/ui/rs-icon";
import { TorreControleView } from "@/app/components/executive/torre-controle-view";
import { MovimentacoesView } from "@/app/components/finance/movimentacoes-view";
import { OperacoesLoteView } from "@/app/components/finance/operacoes-lote-view";
import { ConciliacaoView } from "@/app/components/finance/conciliacao-view";
import type { FinancialRecord, OmieRecord } from "@/lib/finance";
import type { ReceivableTitle, ReconciliationMatch } from "@/lib/reconciliation";
import type { DeliveryMetrics } from "@/lib/delivery";

const rows = [
  { id: "1", date: "18/11/2026", description: "Recebimento de pedido", amount: "R$ 980,00" },
  { id: "2", date: "19/11/2026", description: "Pagamento de fornecedor", amount: "R$ 150,00" },
  { id: "3", date: "20/11/2026", description: "Tarifa bancária", amount: "R$ 12,00" }
];

const demoRecords: FinancialRecord[] = [
  {
    id: "rec-entrada",
    date: "2026-11-18",
    description: "Recebimento de pedido fictício",
    amount: 980,
    direction: "entrada",
    category: "Vendas",
    source: "OFX Itaú",
    status: "pendente",
    bankName: "Itaú",
    accountId: "1234-5",
    importBatchId: "lote-demo"
  },
  {
    id: "rec-saida",
    date: "2026-11-19",
    description: "Pagamento de fornecedor fictício",
    amount: 150,
    direction: "saída",
    category: "Fornecedores",
    source: "OFX Itaú",
    status: "conciliado",
    bankName: "Itaú",
    accountId: "1234-5"
  },
  {
    id: "rec-bnb",
    date: "2026-11-12",
    description: "Liberação de financiamento BNB",
    amount: 400,
    direction: "entrada",
    category: "Financiamento",
    source: "OFX BNB",
    status: "pendente",
    bankName: "BNB"
  },
  {
    id: "rec-xp",
    date: "2026-11-10",
    description: "Aplicação reserva XP",
    amount: 220,
    direction: "entrada",
    category: "Reserva",
    source: "OFX XP",
    status: "pendente",
    bankName: "XP Investimentos"
  }
];

const demoTitle: ReceivableTitle = {
  id: "tit-pagar",
  documentNumber: "NF-9001",
  customerName: "Fornecedor Demonstração",
  amount: 320,
  dueDate: "2026-11-25",
  category: "payable",
  status: "pendente"
};

const demoMatch: ReconciliationMatch = {
  title: { ...demoTitle, id: "tit-receber", category: "Venda", customerName: "Cliente Demonstração", amount: 980 },
  statementRecord: demoRecords[0],
  confidence: "exato",
  amountDifference: 0,
  suggestedStatus: "pronto_para_baixa",
  notes: ["Correspondência fictícia para a prévia."]
};

const demoOmie: OmieRecord[] = [
  {
    id: "omie-1",
    date: "2026-11-18",
    description: "Pedido fictício no Omie",
    amount: 980,
    direction: "entrada",
    documentNumber: "NF-9002"
  }
];

const emptyDelivery: DeliveryMetrics = {
  totalInvoices: 0,
  totalAmount: 0,
  provenCount: 0,
  provenAmount: 0,
  pendingDeliveryCount: 0,
  pendingDeliveryAmount: 0,
  rejectedCount: 0,
  rejectedAmount: 0,
  lostCount: 0,
  lostAmount: 0,
  coverageRate: 0,
  atRiskProtestAmount: 80
};

const SCREENS = [
  { id: "biblioteca", label: "Biblioteca" },
  { id: "torre", label: "Torre" },
  { id: "lancamentos", label: "Lançamentos" },
  { id: "lote", label: "Lote" },
  { id: "conciliacao", label: "Conciliação" },
  { id: "rubi", label: "Rubi" }
] as const;

type ScreenId = (typeof SCREENS)[number]["id"];

export function UiPreviewClient() {
  const [theme, setTheme] = useState<"sand" | "dark">("sand");
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("2026-11-18");
  const [screen, setScreen] = useState<ScreenId>("biblioteca");

  function applyTheme(next: "sand" | "dark") {
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    applyTheme(params.get("theme") === "dark" ? "dark" : "sand");
    if (params.get("dialog") === "1") setOpen(true);
    const requested = params.get("tela");
    if (SCREENS.some((item) => item.id === requested)) setScreen(requested as ScreenId);
  }, []);

  return (
    <main className="content" style={{ padding: 24, display: "grid", gap: 20 }}>
      <nav aria-label="Telas da prévia" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {SCREENS.map((item) => (
          <a key={item.id} href={`/dev/ui-preview?tela=${item.id}`} className={screen === item.id ? "primary-button" : "secondary-button"}>
            {item.label}
          </a>
        ))}
      </nav>

      {screen === "biblioteca" && (
        <>
          <header className="page-heading">
            <div>
              <div className="eyebrow">PRÉVIA LOCAL</div>
              <h1>Biblioteca de interface</h1>
              <p>Dados fictícios para conferir diálogo, contraste, tabela, gráfico e data. Nenhum ambiente de produção é consultado.</p>
            </div>
            <Button variant="secondary" onClick={() => applyTheme(theme === "sand" ? "dark" : "sand")}>
              <Icon name={theme === "dark" ? "moon" : "sun"} size={16} />
              {theme === "dark" ? "Escuro" : "Claro"}
            </Button>
          </header>
          <section className="panel" style={{ display: "grid", gap: 12, padding: 16 }}>
            <h2>Ações</h2>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Button onClick={() => setOpen(true)}>Abrir diálogo</Button>
              <Button variant="secondary">Secundário</Button>
              <Button variant="destructive">Destrutivo</Button>
            </div>
            <DateField label="Data do lançamento" value={date} onChange={setDate} />
          </section>
          <CashFlowChart
            label="Movimentação fictícia"
            points={[
              { label: "2026-09", incoming: 1200, outgoing: 400 },
              { label: "2026-10", incoming: 980, outgoing: 610 },
              { label: "2026-11", incoming: 1400, outgoing: 220 }
            ]}
          />
          <DataTable
            caption="Lançamentos fictícios"
            rows={rows}
            rowKey={(row) => row.id}
            columns={[
              { id: "date", header: "Data", sortValue: (row) => row.date, cell: (row) => row.date },
              { id: "description", header: "Descrição", sortValue: (row) => row.description, cell: (row) => row.description },
              { id: "amount", header: "Valor", numeric: true, align: "end", sortValue: (row) => row.amount, cell: (row) => row.amount }
            ]}
          />
          <Dialog open={open} onClose={() => setOpen(false)} title="Configurações do workspace">
            <p>Escape fecha este diálogo e devolve o foco ao botão que o abriu.</p>
            <div className="rs-dialog-actions">
              <Button variant="secondary" onClick={() => setOpen(false)}>Fechar</Button>
            </div>
          </Dialog>
        </>
      )}

      {screen === "torre" && (
        <TorreControleView
          companyName="Organização demonstração"
          records={demoRecords}
          totals={{ incoming: 1600, outgoing: 150, balance: 1450 }}
          titles={[demoTitle]}
          matches={[demoMatch]}
          proofs={[]}
          deliveryMetrics={emptyDelivery}
          evaluations={[]}
          orders={[]}
          hubAcaiMetrics={{ totalOrders: 0, totalBoxes: 0, totalRevenue: 0, hrOccupancy: 0 }}
          onNavigateToTab={() => undefined}
        />
      )}

      {screen === "lancamentos" && (
        <MovimentacoesView records={demoRecords} onOpenImport={() => undefined} onExportOmie={() => undefined} />
      )}

      {screen === "lote" && (
        <OperacoesLoteView records={demoRecords} onOpenReconciliation={() => undefined} canOpenReconciliation />
      )}

      {screen === "conciliacao" && (
        <ConciliacaoView
          bankRecords={demoRecords}
          omieRecords={demoOmie}
          author="Prévia local"
          onRecordsUpdated={() => undefined}
        />
      )}

      {screen === "rubi" && (
        <section className="panel" style={{ display: "grid", gap: 12, padding: 16 }}>
          <div className="eyebrow">ASSISTENTE</div>
          <h1>Notificações da Rubi</h1>
          <p>O movimento e o desenho escuro da Rubi continuam no PR #207, que ainda não entrou no main. Esta prévia não chama o Supabase.</p>
          <p>
            <span className="rs-rubi-badge" style={{ display: "inline-flex", minWidth: 20, height: 20, padding: "0 6px", borderRadius: 10, background: "#dc2626", color: "#fff", fontSize: 12, fontWeight: 700, alignItems: "center", justifyContent: "center" }}>2</span>
            {" "}avisos não lidos. O selo usa a classe <code>rs-rubi-badge</code>.
          </p>
        </section>
      )}
    </main>
  );
}
