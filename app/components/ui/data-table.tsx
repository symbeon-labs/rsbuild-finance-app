"use client";

import { useMemo, useState, type ReactNode } from "react";

export interface DataTableColumn<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  sortValue?: (row: T) => string | number;
  numeric?: boolean;
  align?: "start" | "end";
}

interface DataTableProps<T> {
  caption: string;
  rows: T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T) => string;
  pageSizeOptions?: number[];
  initialPageSize?: number;
  emptyLabel?: string;
  /** Rodapé esquerdo quando a tabela mostra uma fatia de um recorte maior. */
  rangeLabel?: string;
}

type SortState = { id: string; direction: "ascending" | "descending" };

export function DataTable<T>({
  caption,
  rows,
  columns,
  rowKey,
  pageSizeOptions = [20, 50, 100],
  initialPageSize = 20,
  emptyLabel = "Nenhum registro neste recorte.",
  rangeLabel
}: DataTableProps<T>) {
  const [sort, setSort] = useState<SortState | null>(null);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(initialPageSize);

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const column = columns.find((item) => item.id === sort.id);
    if (!column?.sortValue) return rows;
    const copy = [...rows];
    copy.sort((a, b) => {
      const left = column.sortValue!(a);
      const right = column.sortValue!(b);
      const result = typeof left === "number" && typeof right === "number"
        ? left - right
        : String(left).localeCompare(String(right), "pt-BR");
      return sort.direction === "ascending" ? result : -result;
    });
    return copy;
  }, [rows, columns, sort]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const start = sorted.length === 0 ? 0 : safePage * pageSize;
  const visible = sorted.slice(start, start + pageSize);
  const from = sorted.length === 0 ? 0 : start + 1;
  const to = Math.min(start + pageSize, sorted.length);

  function toggleSort(column: DataTableColumn<T>) {
    if (!column.sortValue) return;
    setPage(0);
    setSort((current) => {
      if (current?.id !== column.id) return { id: column.id, direction: "ascending" };
      if (current.direction === "ascending") return { id: column.id, direction: "descending" };
      return null;
    });
  }

  return (
    <div className="rs-datatable">
      <div className="table-wrap rs-datatable-scroll">
        <table className="data-table rs-datatable-table">
          <caption className="rs-datatable-caption">{caption}</caption>
          <thead>
            <tr>
              {columns.map((column) => {
                const active = sort?.id === column.id ? sort.direction : undefined;
                return (
                  <th
                    key={column.id}
                    scope="col"
                    aria-sort={column.sortValue ? active ?? "none" : undefined}
                    className={column.align === "end" || column.numeric ? "align-right" : undefined}
                  >
                    {column.sortValue ? (
                      <button type="button" className="rs-datatable-sort" onClick={() => toggleSort(column)}>
                        {column.header}
                        <span aria-hidden="true">{active === "ascending" ? "↑" : active === "descending" ? "↓" : "↕"}</span>
                      </button>
                    ) : column.header}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={columns.length}>{emptyLabel}</td>
              </tr>
            ) : visible.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((column) => (
                  <td
                    key={column.id}
                    data-label={column.header}
                    data-numeric={column.numeric ? "true" : undefined}
                    className={column.align === "end" || column.numeric ? "align-right" : undefined}
                  >
                    {column.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="rs-datatable-cards" aria-label={caption}>
        {visible.length === 0 ? <p className="rs-datatable-empty">{emptyLabel}</p> : visible.map((row) => (
          <article key={rowKey(row)} className="rs-datatable-card">
            {columns.map((column) => (
              <div key={column.id} className="rs-datatable-card-row">
                <span>{column.header}</span>
                <strong>{column.cell(row)}</strong>
              </div>
            ))}
          </article>
        ))}
      </div>
      <div className="rs-datatable-pager">
        <span>{rangeLabel ?? (sorted.length === 0 ? "0 registros" : `${from}–${to} de ${sorted.length}`)}</span>
        <label>
          Linhas
          <select
            value={pageSize}
            aria-label="Linhas por página"
            onChange={(event) => {
              setPageSize(Number(event.target.value));
              setPage(0);
            }}
          >
            {pageSizeOptions.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
        <div className="rs-datatable-pager-nav">
          <button type="button" className="secondary-button" disabled={safePage === 0} title={safePage === 0 ? "Você já está na primeira página" : undefined} onClick={() => setPage(safePage - 1)}>Anterior</button>
          <button type="button" className="secondary-button" disabled={safePage >= pageCount - 1} title={safePage >= pageCount - 1 ? "Você já está na última página" : undefined} onClick={() => setPage(safePage + 1)}>Próxima</button>
        </div>
      </div>
    </div>
  );
}
