"use client";

import { useMemo, useState } from "react";
import { FinancialRecord, formatCurrency } from "@/lib/finance";
import { Metric, EmptyState, RecordTable } from "./common";
import { CashFlowChart } from "@/app/components/ui/charts";
import { Icon } from "@/app/components/ui/rs-icon";
import {
  DEFAULT_RECENT_FILTERS,
  filterRecentMovements,
  hasActiveRecentFilters,
  recentCategories,
  recentRangeLabel,
  type RecentDirection,
  type RecentMovementFilters,
  type RecentPeriod
} from "@/lib/recent-movements";

interface VisaoGeralViewProps {
  records: FinancialRecord[];
  totals: { incoming: number; outgoing: number; balance: number };
  onNavigateToMovimentacoes: () => void;
  onOpenImport: () => void;
}

export function VisaoGeralView({
  records,
  totals,
  onNavigateToMovimentacoes,
  onOpenImport
}: VisaoGeralViewProps) {
  const [recentFilters, setRecentFilters] = useState<RecentMovementFilters>(DEFAULT_RECENT_FILTERS);
  const categories = useMemo(() => recentCategories(records), [records]);
  const recentCut = useMemo(() => filterRecentMovements(records, recentFilters), [records, recentFilters]);
  const series = useMemo(() => {
    const buckets = new Map<string, { incoming: number; outgoing: number }>();
    for (const record of records) {
      const key = record.date.slice(0, 7);
      const current = buckets.get(key) ?? { incoming: 0, outgoing: 0 };
      if (record.direction === "entrada") current.incoming += Math.abs(record.amount);
      else current.outgoing += Math.abs(record.amount);
      buckets.set(key, current);
    }
    return [...buckets.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([label, value]) => ({ label, incoming: value.incoming, outgoing: value.outgoing }));
  }, [records]);

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">PAINEL FINANCEIRO</div>
          <h1>Caixa</h1>
          <p>Acompanhe a movimentação e a posição financeira da empresa.</p>
        </div>
        <button className="primary-button" onClick={onOpenImport}>
          <span>＋</span> Importar movimentações
        </button>
      </div>

      <div className="metric-grid">
        <Metric
          label="Entradas no período"
          value={formatCurrency(totals.incoming)}
          tone="positive"
          detail={records.length ? "Registros importados nesta sessão" : "Aguardando dados"}
          icon={<Icon name="trending-down" size={16} />}
        />
        <Metric
          label="Saídas no período"
          value={formatCurrency(totals.outgoing)}
          tone="negative"
          detail={records.length ? "Registros importados nesta sessão" : "Aguardando dados"}
          icon={<Icon name="trending-up" size={16} />}
        />
        <Metric
          label="Resultado do período"
          value={formatCurrency(totals.balance)}
          tone="neutral"
          detail="Entradas menos saídas"
          icon={<Icon name="equal" size={16} />}
        />
        <Metric
          label="Movimentações"
          value={String(records.length)}
          tone="neutral"
          detail={records.filter((item) => item.status === "pendente").length + " pendentes de revisão"}
          icon={<Icon name="table" size={16} />}
        />
      </div>

      <div className="dashboard-grid">
        <section className="panel chart-panel">
          <div className="panel-heading">
            <div>
              <h2>Movimentação financeira</h2>
              <p>Consolidação dos registros importados</p>
            </div>
            <span className="subtle-tag">BRL</span>
          </div>
          {records.length ? (
            <CashFlowChart points={series} label="Movimentação financeira por mês" />
          ) : (
            <EmptyState
              icon="⌁"
              title="Ainda não há movimentações"
              text="Importe um extrato bancário para começar a visualizar a posição financeira."
              action="Importar extrato"
              onAction={onOpenImport}
            />
          )}
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Qualidade dos dados</h2>
              <p>Situação dos registros carregados</p>
            </div>
          </div>
          <div className="quality-row">
            <span>Movimentações importadas</span>
            <strong>{records.length}</strong>
          </div>
          <div className="quality-row">
            <span>Pendentes de revisão</span>
            <strong>{records.filter((item) => item.status === "pendente").length}</strong>
          </div>
          <div className="quality-row">
            <span>Fontes identificadas</span>
            <strong>{new Set(records.map((item) => item.source)).size}</strong>
          </div>
          <div className="quality-footnote">
            A classificação e a conciliação serão habilitadas conforme a configuração das fontes.
          </div>
        </section>
      </div>

      <section className="panel recent-panel">
        <div className="panel-heading">
          <div>
            <h2>Movimentações recentes</h2>
            <p>Últimos registros adicionados</p>
          </div>
          <button className="text-button" onClick={onNavigateToMovimentacoes}>
            Ver todas <span>→</span>
          </button>
        </div>
        {records.length ? (
          <>
            <div className="recent-filters" role="group" aria-label="Filtrar movimentações recentes">
              <label>
                <span>Período</span>
                <select value={recentFilters.period} onChange={(e) => setRecentFilters({ ...recentFilters, period: e.target.value as RecentPeriod })}>
                  <option value="todos">Todos</option>
                  <option value="mes-atual">Mês atual</option>
                  <option value="ultimos-30">Últimos 30 dias</option>
                </select>
              </label>
              <label>
                <span>Direção</span>
                <select value={recentFilters.direction} onChange={(e) => setRecentFilters({ ...recentFilters, direction: e.target.value as RecentDirection })}>
                  <option value="todas">Entradas e saídas</option>
                  <option value="entrada">Só entradas</option>
                  <option value="saída">Só saídas</option>
                </select>
              </label>
              <label>
                <span>Categoria</span>
                <select value={recentFilters.category} onChange={(e) => setRecentFilters({ ...recentFilters, category: e.target.value })}>
                  <option value="">Todas</option>
                  {categories.map((category) => <option key={category} value={category}>{category}</option>)}
                </select>
              </label>
              <label className="recent-search">
                <span>Buscar</span>
                <input type="search" value={recentFilters.search} placeholder="Descrição, banco ou categoria"
                  onChange={(e) => setRecentFilters({ ...recentFilters, search: e.target.value })} />
              </label>
              {hasActiveRecentFilters(recentFilters) && (
                <button type="button" className="text-button" onClick={() => setRecentFilters(DEFAULT_RECENT_FILTERS)}>Limpar filtros</button>
              )}
            </div>
            <div className="recent-cut-summary" role="status">
              <span>{recentCut.rows.length} de {records.length} movimentações · mostrando {Math.min(5, recentCut.rows.length)} mais recentes</span>
              <span>Entradas <strong className="positive">{formatCurrency(recentCut.incoming)}</strong></span>
              <span>Saídas <strong className="negative">{formatCurrency(recentCut.outgoing)}</strong></span>
              <span>Saldo do recorte <strong>{formatCurrency(recentCut.balance)}</strong></span>
            </div>
            {recentCut.rows.length ? (
              <RecordTable compact rangeLabel={recentRangeLabel(Math.min(5, recentCut.rows.length), recentCut.rows.length)} records={recentCut.rows.slice(0, 5)} />
            ) : (
              <div className="table-empty">Nenhuma movimentação neste recorte. Limpe os filtros para ver todas.</div>
            )}
          </>
        ) : (
          <div className="table-empty">Os registros aparecerão aqui após a primeira importação.</div>
        )}
      </section>
    </>
  );
}

