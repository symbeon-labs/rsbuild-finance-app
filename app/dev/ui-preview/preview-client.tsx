"use client";

import { useEffect, useState } from "react";
import { Button } from "@/app/components/ui/button";
import { CashFlowChart } from "@/app/components/ui/charts";
import { DataTable } from "@/app/components/ui/data-table";
import { DateField } from "@/app/components/ui/date-field";
import { Dialog } from "@/app/components/ui/dialog";
import { Icon } from "@/app/components/ui/rs-icon";

const rows = [
  { id: "1", date: "18/11/2026", description: "Recebimento de pedido", amount: "R$ 980,00" },
  { id: "2", date: "19/11/2026", description: "Pagamento de fornecedor", amount: "R$ 150,00" },
  { id: "3", date: "20/11/2026", description: "Tarifa bancária", amount: "R$ 12,00" }
];

export function UiPreviewClient() {
  const [theme, setTheme] = useState<"sand" | "dark">("sand");
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("2026-11-18");

  function applyTheme(next: "sand" | "dark") {
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    applyTheme(params.get("theme") === "dark" ? "dark" : "sand");
    if (params.get("dialog") === "1") setOpen(true);
  }, []);

  return (
    <main className="content" style={{ padding: 24, display: "grid", gap: 20 }}>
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
        <div className="dre-upload-zone" style={{ padding: 24 }}>
          <strong>Solte o extrato aqui</strong>
          <p>CSV ou OFX. O arquivo fica neste navegador.</p>
        </div>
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
    </main>
  );
}
