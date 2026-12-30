"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useDialogBehavior } from "@/app/components/ui/dialog";
import { DateField } from "@/app/components/ui/date-field";
import { FinancialRecord } from "@/lib/finance";
import { EmptyState, RecordTable } from "./common";
import { generateFinancialRecordsExcel, downloadExcelFile } from "@/lib/export";
import { ExportMenu, type ExportFormat } from "./export-menu";
import { generateErpCsv, type ErpFormat } from "@/lib/erp-export";
import { ErpExportSettings } from "./erp-export-settings";
import { GuideBalloon } from "@/app/components/guide/guide-balloon";
import { getGuide } from "@/lib/guides";
import { PageHelpBanner } from "@/app/components/shell/page-help-banner";
import { categoryLabel, countUncategorized, isUncategorizedCategory, UNCATEGORIZED_LABEL } from "@/lib/category-label";

interface MovimentacoesViewProps {
  records: FinancialRecord[];
  onOpenImport: () => void;
  onExportOmie: () => void;
  organizationId?: string;
  /** Conta vinda da Torre (?account=): abre Lançamentos já filtrado nela. */
  initialAccountId?: string;
  /** Limpar também remove ?account= da URL, senão recarregar refiltra. */
  onClearAccount?: () => void;
}

export function MovimentacoesView({
  records,
  onOpenImport,
  onExportOmie,
  organizationId = "",
  initialAccountId,
  onClearAccount
}: MovimentacoesViewProps) {
  const [accountId, setAccountId] = useState<string | undefined>(initialAccountId);
  useEffect(() => { setAccountId(initialAccountId); }, [initialAccountId]);
  const [query, setQuery] = useState("");
  const [direction, setDirection] = useState("all");
  const [category, setCategory] = useState("all");
  const [institution, setInstitution] = useState("all");
  const [status, setStatus] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [selectedDay, setSelectedDay] = useState("all");
  const [calendarMonth, setCalendarMonth] = useState(() => new Date().toISOString().slice(0, 7));

  const recordsByDay = useMemo(() => {
    const counts = new Map<string, number>();
    records.forEach((record) => {
      if (record.date) counts.set(record.date, (counts.get(record.date) ?? 0) + 1);
    });
    return counts;
  }, [records]);
  const calendarCells = useMemo(() => {
    const parts = calendarMonth.split("-").map(Number);
    const firstWeekday = new Date(parts[0], parts[1] - 1, 1).getDay();
    const daysInMonth = new Date(parts[0], parts[1], 0).getDate();
    return [...Array.from({ length: firstWeekday }, () => null), ...Array.from({ length: daysInMonth }, (_, index) => calendarMonth + "-" + String(index + 1).padStart(2, "0"))];
  }, [calendarMonth]);
  function shiftCalendarMonth(offset: number) {
    const parts = calendarMonth.split("-").map(Number);
    const next = new Date(parts[0], parts[1] - 1 + offset, 1);
    setCalendarMonth(next.getFullYear() + "-" + String(next.getMonth() + 1).padStart(2, "0"));
  }
  const [showErpSettings, setShowErpSettings] = useState(false);
  const erpDialogRef = useRef<HTMLDivElement>(null);
  useDialogBehavior(showErpSettings, () => setShowErpSettings(false), erpDialogRef);

  const categories = useMemo(
    () => [...new Set(records.map((record) => categoryLabel(record.category)).filter((label) => label !== UNCATEGORIZED_LABEL))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [records]
  );
  const uncategorizedCount = useMemo(() => countUncategorized(records), [records]);
  const institutions = useMemo(
    () => [...new Set(records.map((record) => record.bankName || record.source).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [records]
  );
  const availableDays = useMemo(
    () => [...new Set(records.map((record) => record.date).filter((date): date is string => Boolean(date)))].sort((a, b) => b.localeCompare(a)),
    [records]
  );

  const filteredRecords = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("pt-BR");
    return records.filter((record) => {
      const searchable = [
        record.description,
        record.category,
        record.source,
        record.bankName ?? "",
        record.sourceRecordId ?? "",
        record.importBatchId ?? ""
      ].join(" ").toLocaleLowerCase("pt-BR");
      return (
        (!accountId || record.accountId === accountId) &&
        (!q || searchable.includes(q)) &&
        (direction === "all" || record.direction === direction) &&
        (category === "all" || (category === "__sem_categoria__" ? isUncategorizedCategory(record.category) : categoryLabel(record.category) === category)) &&
        (institution === "all" || (record.bankName || record.source) === institution) &&
        (status === "all" || record.status === status) &&
        (selectedDay === "all" || record.date === selectedDay) &&
        (!dateFrom || record.date >= dateFrom) &&
        (!dateTo || record.date <= dateTo)
      );
    });
  }, [records, accountId, query, direction, category, institution, status, dateFrom, dateTo, selectedDay]);

  function clearFilters() {
    // Igual ao chip da conta: sem remover ?account= da URL, recarregar refiltra.
    if (accountId || initialAccountId) onClearAccount?.();
    setAccountId(undefined);
    setQuery("");
    setDirection("all");
    setCategory("all");
    setInstitution("all");
    setStatus("all");
    setDateFrom("");
    setDateTo("");
    setSelectedDay("all");
  }

  async function onExportFormat(format:ExportFormat,erpFormat?:ErpFormat) {
    if (!filteredRecords.length) return;
    
    if(format==="excel"){
      const data=await generateFinancialRecordsExcel(filteredRecords,"Movimentações Financeiras","período selecionado");
      downloadExcelFile(data,`movimentacoes-${new Date().toISOString().slice(0,10)}.xlsx`);
    } else if(format==="csv"&&erpFormat){
      const csv=generateErpCsv(filteredRecords,{format:erpFormat,organizationId:"",organizationName:"Movimentações Financeiras",periodLabel:"período selecionado"});
      const blob=new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"});
      const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`movimentacoes-${erpFormat}-${new Date().toISOString().slice(0,10)}.csv`;a.click();URL.revokeObjectURL(url);
    } else if(format==="ofx"){
      // OFX já existe via onExportOmie
      onExportOmie();
    }
  }

  const hasActiveFilters = Boolean(
    accountId || query || direction !== "all" || category !== "all" || institution !== "all" ||
    status !== "all" || dateFrom || dateTo || selectedDay !== "all"
  );

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">LANÇAMENTOS</div>
          <h1>Lançamentos</h1>
          <p>Consulte e filtre os registros financeiros por coluna.</p>
        </div>
        <div className="movements-heading-actions">
          <ExportMenu target="movimentacoes" onExport={onExportFormat} disabled={!filteredRecords.length} organizationId={organizationId} />
          {organizationId && (
            <button
              className="secondary-button"
              onClick={() => setShowErpSettings(true)}
              title="Configurar exportação ERP"
            >
              ⚙️ Configurar ERP
            </button>
          )}
          {records.length > 0 && (
            <button
              className="secondary-button"
              onClick={onExportOmie}
              title="Exportar lote padronizado para conciliação no Omie"
            >
              📥 Exportar OFX (Omie)
            </button>
          )}
          <button className="primary-button" onClick={onOpenImport}>
            ＋ Importar arquivo
          </button>
        </div>
      </div>

      <PageHelpBanner
        storageKey="movimentacoes"
        title="Guia Operacional: Consulta e Gestão de Movimentações"
        tips={[
          "Utilize os filtros combinados de instituição, categoria e período para refinar os lançamentos financeiros.",
          "Consulte o código de rastreabilidade pericial completo em cada linha (ID RSBUILD, FITID bancário e Lote).",
          "Movimentações com status 'pendente' aguardam conciliação bancária contra os títulos do ERP.",
          "Exporte o lote padronizado em OFX ou Excel para conciliação contábil externa ou Omie."
        ]}
      />

      <section className="panel movements-panel">
        <div className="table-toolbar movements-toolbar">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar descrição, origem, FITID ou lote..."
            aria-label="Buscar movimentações"
          />
          <span className="movements-count" aria-live="polite">{filteredRecords.length} de {records.length} registro(s)</span>
          {accountId && (
            <span className="subtle-tag">
              Conta: {records.find((record) => record.accountId === accountId)?.accountLabel || records.find((record) => record.accountId === accountId)?.bankName || "selecionada"}
              {" "}<button type="button" className="text-button" onClick={() => { setAccountId(undefined); onClearAccount?.(); }}>limpar</button>
            </span>
          )}
        </div>

        {records.length > 0 && (
          <>
            <section className="movement-calendar" aria-label="Calendário de movimentações">
              <div className="movement-calendar-header">
                <div className="movement-calendar-intro">
                  <span className="movement-calendar-kicker">VISÃO DIÁRIA</span>
                  <strong>Movimentações por dia</strong>
                  <span>Escolha uma data para visualizar os lançamentos do extrato.</span>
                </div>
                <div className="movement-calendar-navigation">
                  <button type="button" aria-label="Mês anterior" onClick={() => shiftCalendarMonth(-1)}>‹</button>
                  <strong>{new Date(Number(calendarMonth.slice(0, 4)), Number(calendarMonth.slice(5, 7)) - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</strong>
                  <button type="button" aria-label="Próximo mês" onClick={() => shiftCalendarMonth(1)}>›</button>
                  <button type="button" className="movement-calendar-today" onClick={() => { const now = new Date(); setCalendarMonth(now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0")); setSelectedDay("all"); }}>Hoje</button>
                </div>
              </div>
              <div className="movement-calendar-body">
                <div className="movement-calendar-grid movement-calendar-weekdays">
                  {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((day) => <span key={day}>{day}</span>)}
                </div>
                <div className="movement-calendar-grid">
                  {calendarCells.map((day, index) => {
                    const count = day ? recordsByDay.get(day) ?? 0 : 0;
                    const isSelected = day === selectedDay;
                    const isToday = day === new Date().getFullYear() + "-" + String(new Date().getMonth() + 1).padStart(2, "0") + "-" + String(new Date().getDate()).padStart(2, "0");
                    return day ? (
                      <button key={day} type="button" disabled={!count} className={"movement-calendar-day" + (count ? " has-records" : " is-empty") + (isSelected ? " selected" : "") + (isToday ? " is-today" : "")} aria-pressed={isSelected} aria-label={Number(day.slice(-2)) + " de " + calendarMonth + ", " + count + " lançamento(s)"} title={count ? count + " lançamento(s)" : "Sem movimentações"} onClick={() => setSelectedDay(isSelected ? "all" : day)}>
                        <span className="movement-calendar-day-number">{Number(day.slice(-2))}</span>
                        {count > 0 && <span className="movement-calendar-count">{count}</span>}
                      </button>
                    ) : <span className="movement-calendar-empty-cell" key={"empty-" + index} />;
                  })}
                </div>
              </div>
              <div className="movement-calendar-footer">
                <div className="movement-calendar-legend"><span className="movement-calendar-legend-dot" /> Dias com movimentações</div>
                <div className="movement-calendar-selection">
                  <span>{selectedDay === "all" ? "Todos os dias" : "Dia " + selectedDay.split("-").reverse().join("/")}</span>
                  <strong>{selectedDay === "all" ? records.length : recordsByDay.get(selectedDay) ?? 0} lançamento(s)</strong>
                  {selectedDay !== "all" && <button type="button" onClick={() => setSelectedDay("all")}>Limpar seleção</button>}
                </div>
              </div>
            </section>
            <div className="movement-filters" aria-label="Filtros das movimentações">
            <div className="movement-filters-heading">
              <div>
                <strong>Refinar movimentações</strong>
                <span>Combine os critérios para localizar lançamentos</span>
              </div>
              {hasActiveFilters && (
                <button type="button" className="text-button movement-clear" onClick={clearFilters}>Limpar filtros</button>
              )}
            </div>
            <label className="movement-filter-field">
              Instituição / origem
              <select value={institution} onChange={(event) => setInstitution(event.target.value)}>
                <option value="all">Todas</option>
                {institutions.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label className="movement-filter-field">
              Categoria
              <select value={category} onChange={(event) => setCategory(event.target.value)}>
                <option value="all">Todas</option>
                {uncategorizedCount > 0 && <option value="__sem_categoria__">{UNCATEGORIZED_LABEL} ({uncategorizedCount})</option>}
                {categories.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label className="movement-filter-field">
              Movimento
              <select value={direction} onChange={(event) => setDirection(event.target.value)}>
                <option value="all">Entradas e saídas</option>
                <option value="entrada">Entradas</option>
                <option value="saída">Saídas</option>
              </select>
            </label>
            <label className="movement-filter-field">
              Status
              <select value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="all">Todos</option>
                <option value="pendente">Pendente</option>
                <option value="conciliado">Conciliado</option>
              </select>
            </label>
            <label className="movement-filter-field">
              Dia do extrato
              <select value={selectedDay} onChange={(event) => setSelectedDay(event.target.value)}>
                <option value="all">Todos os dias</option>
                {availableDays.map((day) => <option key={day} value={day}>{day.split("-").reverse().join("/")}</option>)}
              </select>
            </label>
            <label className="movement-filter-field">
              Data inicial
              <DateField label="Data inicial" value={dateFrom} onChange={setDateFrom} />
            </label>
            <label className="movement-filter-field">
              Data final
              <DateField label="Data final" value={dateTo} onChange={setDateTo} />
            </label>
            </div>
          </>
        )}

        {filteredRecords.length ? (
          <RecordTable records={[...filteredRecords].sort((a, b) => b.date.localeCompare(a.date))} />
        ) : records.length > 0 ? (
          <EmptyState
            icon="⌕"
            title="Nenhuma movimentação encontrada"
            text="Não há registros que correspondam aos filtros selecionados."
          />
        ) : (
          <EmptyState
            icon="⇄"
            title="Nenhuma movimentação encontrada"
            text="Carregue um extrato CSV ou OFX para consultar os lançamentos."
            action="Importar arquivo"
            onAction={onOpenImport}
          />
        )}
      </section>

      {showErpSettings && organizationId && (
        <div className="modal-overlay" style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 }}>
          <div ref={erpDialogRef} role="dialog" aria-modal="true" aria-label="Exportação ERP" tabIndex={-1} style={{ background: "var(--surface)", borderRadius: "12px", maxWidth: "90vw", maxHeight: "90vh", overflow: "auto", boxShadow: "0 8px 32px rgba(0,0,0,0.2)" }}>
            <ErpExportSettings organizationId={organizationId} onClose={() => setShowErpSettings(false)} />
          </div>
        </div>
      )}

      {/* Guide Balloon */}
      {getGuide("movimentacoes") && (
        <GuideBalloon
          guideId="movimentacoes"
          steps={getGuide("movimentacoes")!.steps}
        />
      )}
    </>
  );
}
