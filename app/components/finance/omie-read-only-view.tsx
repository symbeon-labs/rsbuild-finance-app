"use client";

import { useEffect, useState } from "react";
import { DataTable, type DataTableColumn } from "@/app/components/ui/data-table";
import { formatCurrency } from "@/lib/finance";
import type {
  ConnectionView,
  OmieAccountNature,
  OmieAccountView,
  OmieReadStop,
  TitleReport,
  TitlesView,
} from "@/lib/omie/read-only-report";
import { DEFAULT_OMIE_READ_MONTH } from "@/lib/omie/read-only-policy";
import { isOmieProductionReadOnlySlug } from "@/lib/workspace-module-access";

type LoadError = { detail: string; code: string };

const DEFAULT_MONTH = `${DEFAULT_OMIE_READ_MONTH.year}-${String(DEFAULT_OMIE_READ_MONTH.month).padStart(2, "0")}`;

async function readError(response: Response): Promise<LoadError> {
  const body = await response.json().catch(() => null) as { error?: string; detail?: string } | null;
  return {
    code: body?.error ?? `HTTP_${response.status}`,
    detail: body?.detail ?? "Não foi possível consultar o Omie.",
  };
}

function isLoadError(error: unknown): error is LoadError {
  return Boolean(error && typeof error === "object" && "detail" in error && "code" in error);
}

function formatCheckedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "medium" });
}

function incompleteListNote(subject: string, stop: OmieReadStop): string {
  if (stop === "rate_limited") {
    return `A lista de ${subject} parou porque o Omie limitou o consumo. O que aparece abaixo não é o cadastro inteiro.`;
  }
  if (stop === "timeout") {
    return `A lista de ${subject} parou porque o tempo da rota acabou. O que aparece abaixo não é o cadastro inteiro.`;
  }
  return `A lista de ${subject} parou no teto de páginas. O que aparece abaixo não é o cadastro inteiro.`;
}

function statusClass(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized.includes("pago") || normalized.includes("recebido") || normalized.includes("liquidado")) return "fin-status-badge fin-status-badge--conciliado";
  if (normalized.includes("atras") || normalized.includes("cancel")) return "fin-status-badge fin-status-badge--erro";
  return "fin-status-badge fin-status-badge--pendente";
}

const ACCOUNT_NATURE_NOTES: Record<OmieAccountNature, string> = {
  bank: "Conciliáveis por extrato bancário.",
  card_admin: "Conciliação por resumo de vendas, não por agência/conta.",
  cashbox: "Sem agência/conta por natureza.",
  advance: "Sem agência/conta por natureza.",
  credit_book: "Sem agência/conta por natureza.",
  other_financial: "Contas financeiras fora do grupo bancário principal.",
};

function accountColumns(nature: OmieAccountNature): DataTableColumn<OmieAccountView>[] {
  const columns: DataTableColumn<OmieAccountView>[] = [
    { id: "description", header: "Descrição", sortValue: (row) => row.description, cell: (row) => row.description },
  ];
  if (nature === "bank" || nature === "card_admin" || nature === "other_financial") {
    columns.push({
      id: "institution",
      header: "Instituição",
      sortValue: (row) => row.institutionLabel,
      cell: (row) => row.institutionLabel,
    });
  }
  if (nature === "bank" || nature === "other_financial") {
    columns.push(
      {
        id: "branch",
        header: "Agência",
        sortValue: (row) => row.branch,
        cell: (row) => row.branch || "Não informado",
      },
      {
        id: "account",
        header: "Conta",
        sortValue: (row) => row.accountNumber,
        cell: (row) => row.accountNumber || "Não informado",
      }
    );
  }
  columns.push(
    { id: "type", header: "Tipo", sortValue: (row) => row.typeLabel, cell: (row) => row.typeLabel },
    { id: "code", header: "Código Omie", sortValue: (row) => row.code, numeric: true, align: "end", cell: (row) => row.code },
    { id: "status", header: "Situação", sortValue: (row) => (row.inactive ? 1 : 0), cell: (row) => row.inactive ? "Inativa" : "Ativa" }
  );
  return columns;
}

function inactiveAccountColumns(): DataTableColumn<OmieAccountView>[] {
  return [
    { id: "description", header: "Descrição", sortValue: (row) => row.description, cell: (row) => row.description },
    { id: "nature", header: "Natureza", sortValue: (row) => row.natureOrder, cell: (row) => row.natureLabel },
    { id: "institution", header: "Instituição", sortValue: (row) => row.institutionLabel, cell: (row) => row.institutionLabel },
    {
      id: "branch",
      header: "Agência",
      sortValue: (row) => row.branch,
      cell: (row) => row.bankDetailsApplicable ? row.branch || "Não informado" : "Não se aplica",
    },
    {
      id: "account",
      header: "Conta",
      sortValue: (row) => row.accountNumber,
      cell: (row) => row.bankDetailsApplicable ? row.accountNumber || "Não informado" : "Não se aplica",
    },
    { id: "type", header: "Tipo", sortValue: (row) => row.typeLabel, cell: (row) => row.typeLabel },
    { id: "code", header: "Código Omie", sortValue: (row) => row.code, numeric: true, align: "end", cell: (row) => row.code },
  ];
}

function outsideCrosswalkSummary(accounts: OmieAccountView[]): string {
  const counts = new Map<string, number>();
  for (const account of accounts) {
    counts.set(account.natureLabel, (counts.get(account.natureLabel) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([label, count]) => `${count} ${label.toLocaleLowerCase("pt-BR")}`)
    .join(" · ");
}

const OMIE_READ_CACHE_TTL_MS = 30 * 60 * 1000;

function readOmieCache<T>(key: string): T | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; data?: T };
    if (!parsed.savedAt || Date.now() - parsed.savedAt > OMIE_READ_CACHE_TTL_MS) return null;
    return parsed.data ?? null;
  } catch {
    return null;
  }
}

function writeOmieCache<T>(key: string, data: T) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data }));
  } catch {
    // Cache é otimização de consumo; falha de storage não bloqueia a tela.
  }
}

function clearOmieCache(organizationId: string) {
  try {
    const prefix = `omie-read:${organizationId}:`;
    for (let index = window.sessionStorage.length - 1; index >= 0; index -= 1) {
      const key = window.sessionStorage.key(index);
      if (key?.startsWith(prefix)) window.sessionStorage.removeItem(key);
    }
  } catch {
    // idem
  }
}

export function OmieReadOnlyView({
  organizationId,
  organizationSlug,
  omieReadOnlyEnabled,
}: {
  organizationId: string;
  organizationSlug: string;
  omieReadOnlyEnabled?: boolean;
}) {
  const legacyMundo = isOmieProductionReadOnlySlug(organizationSlug);
  const enabled = omieReadOnlyEnabled ?? legacyMundo;
  const [connection, setConnection] = useState<ConnectionView | null>(null);
  const [connectionError, setConnectionError] = useState<LoadError | null>(null);
  const [connectionLoading, setConnectionLoading] = useState(enabled);
  const [monthValue, setMonthValue] = useState(DEFAULT_MONTH);
  const [titles, setTitles] = useState<TitlesView | null>(null);
  const [titlesError, setTitlesError] = useState<LoadError | null>(null);
  const [titlesLoading, setTitlesLoading] = useState(false);
  const [direction, setDirection] = useState<"pagar" | "receber">("pagar");
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  async function syncTitles(mode: "incremental" | "full" | "history" = "incremental") {
    setSyncing(true);
    setSyncMessage(null);
    try {
      const callSync = async (payload: Record<string, unknown>) => {
        const response = await fetch("/api/omie/sync-titles", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ organizationId, ...payload }),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(
            data?.detail ||
              (response.status === 504 || response.status === 502
                ? `A sincronização excedeu o tempo limite do servidor (HTTP ${response.status}). Tente de novo; o que já entrou no registro local é mantido.`
                : `Não foi possível sincronizar os títulos (HTTP ${response.status}).`)
          );
        }
        return data;
      };
      let data: any;
      if (mode === "history") {
        // Blocos lado x mês: o período inteiro numa chamada estoura 60s.
        const weeks = [["01/11/2026","07/11/2026"],["08/11/2026","14/11/2026"],["15/11/2026","21/11/2026"],["22/11/2026","30/11/2026"],["01/12/2026","07/12/2026"],["08/12/2026","14/12/2026"],["15/12/2026","21/12/2026"],["22/12/2026","31/12/2026"]] as const;
        const chunks = weeks.flatMap(([from,to]) => [
          { side: "payable", from, to, label: `pagos ${from} a ${to}` },
          { side: "receivable", from, to, label: `recebidos ${from} a ${to}` },
        ]);
        let paid = 0;
        let received = 0;
        for (const [index, chunk] of chunks.entries()) {
          setSyncMessage(`Sincronizando histórico de baixas (${index + 1}/${chunks.length}): ${chunk.label}…`);
          const part = await callSync({ mode, side: chunk.side, from: chunk.from, to: chunk.to });
          paid += part.payables?.synced ?? 0;
          received += part.receivables?.synced ?? 0;
        }
        data = { mode, period: { de: "01/11/2026", ate: "31/12/2026" }, payables: { synced: paid }, receivables: { synced: received } };
      } else {
        data = await callSync({ mode });
      }
      const coverage = (side: { coverage?: { counterpartyCodes: number; counterpartyNamesResolved: number; counterpartyDocsResolved: number; partialTitles: number; partialBalancesResolved: number } }) =>
        side.coverage
          ? ` Contraparte ${side.coverage.counterpartyNamesResolved}/${side.coverage.counterpartyCodes}, documento ${side.coverage.counterpartyDocsResolved}/${side.coverage.counterpartyCodes}, parciais com saldo ${side.coverage.partialBalancesResolved}/${side.coverage.partialTitles}.`
          : "";
      clearOmieCache(organizationId);
      setSyncMessage(
        data.mode === "history"
          ? `Histórico de baixas do Omie sincronizado (${data.period.de} a ${data.period.ate}): ${data.payables.synced} pagos e ${data.receivables.synced} recebidos. O extrato passado agora confere contra esses títulos.`
          : data.mode === "incremental"
          ? `Registro local atualizado com os títulos novos/alterados do Omie: ${data.payables.synced} a pagar e ${data.receivables.synced} a receber.${coverage(data.payables)}${coverage(data.receivables)}`
          : `Sincronização completa do Omie: ${data.payables.synced} a pagar e ${data.receivables.synced} a receber.${coverage(data.payables)}${coverage(data.receivables)} A conciliação já usa esses títulos; só o extrato bancário precisa ser importado.`
      );
    } catch (error) {
      setSyncMessage(error instanceof Error ? error.message : "Não foi possível sincronizar os títulos.");
    } finally {
      setSyncing(false);
    }
  }

  useEffect(() => {
    if (!enabled) return;
    const cacheKey = `omie-read:${organizationId}:status`;
    const cached = readOmieCache<ConnectionView>(cacheKey);
    if (cached) {
      setConnection(cached);
      setConnectionError(null);
      setConnectionLoading(false);
      return;
    }
    const controller = new AbortController();
    setConnectionLoading(true);
    setConnectionError(null);
    fetch(`/api/omie/read-only?organizationId=${encodeURIComponent(organizationId)}&resource=status`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw await readError(response);
        return response.json() as Promise<ConnectionView>;
      })
      .then((data) => {
        writeOmieCache(cacheKey, data);
        if (!controller.signal.aborted) setConnection(data);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setConnection(null);
        setConnectionError(isLoadError(error)
          ? error
          : { code: "omie_read_only_failed", detail: "Não foi possível verificar a conexão com o Omie." });
      })
      .finally(() => {
        if (!controller.signal.aborted) setConnectionLoading(false);
      });
    return () => controller.abort();
  }, [enabled, organizationId]);

  useEffect(() => {
    if (!enabled || !connection) return;
    const parsed = /^(\d{4})-(\d{2})$/.exec(monthValue);
    if (!parsed) return;
    const year = parsed[1];
    const month = String(Number(parsed[2]));
    const cacheKey = `omie-read:${organizationId}:titles:${year}-${month}`;
    const cached = readOmieCache<TitlesView>(cacheKey);
    if (cached) {
      setTitles(cached);
      setTitlesError(null);
      setTitlesLoading(false);
      return;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);
    setTitles(null);
    setTitlesLoading(true);
    setTitlesError(null);
    fetch(`/api/omie/read-only?organizationId=${encodeURIComponent(organizationId)}&resource=titles&year=${year}&month=${month}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw await readError(response);
        return response.json() as Promise<TitlesView>;
      })
      .then((data) => {
        writeOmieCache(cacheKey, data);
        if (!controller.signal.aborted) setTitles(data);
      })
      .catch((error: unknown) => {
        setTitles(null);
        setTitlesError(isLoadError(error)
          ? error
          : { code: "omie_read_only_failed", detail: "Os títulos do mês demoraram demais. Tente de novo ou sincronize as alterações." });
      })
      .finally(() => {
        clearTimeout(timeout);
        setTitlesLoading(false);
      });
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [enabled, connection, organizationId, monthValue]);

  if (!enabled) {
    return (
      <section className="panel">
        <div className="page-heading">
          <div>
            <div className="eyebrow">CONCILIAÇÃO · INTEGRAÇÃO OMIE</div>
            <h1>Integração Omie</h1>
          </div>
        </div>
        <p role="status">
          {legacyMundo
            ? "A consulta ao Omie de produção está disponível apenas no workspace operacional do Mundo do Sabor. Nenhum outro tenant recebe essas credenciais."
            : "A consulta ao Omie desta organização ainda não está disponível. A chave de outra empresa não é usada."}
        </p>
      </section>
    );
  }

  const missingEnv = connectionError?.code === "omie_env_not_configured";
  const activeAccounts = connection?.accounts.filter((account) => !account.inactive) ?? [];
  const inactiveAccounts = connection?.accounts.filter((account) => account.inactive) ?? [];
  const activeAccountGroups = [...new Map(
    activeAccounts.map((account) => [account.nature, {
      nature: account.nature,
      label: account.natureLabel,
      order: account.natureOrder,
      accounts: activeAccounts.filter((item) => item.nature === account.nature),
    }])
  ).values()].sort((left, right) => left.order - right.order);
  const statementReconciliableCount = activeAccounts.filter((account) => account.statementReconciliable).length;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="page-heading">
        <div>
          <h1>Entradas</h1>
          <p>Primeiro os dois lados: títulos do Omie e extrato bancário.</p>
        </div>
        <div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
            <button type="button" className="primary-button" onClick={() => syncTitles("incremental")} disabled={syncing || !connection}>
              {syncing ? "Sincronizando..." : "Sincronizar alterações"}
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => syncTitles("full")}
              disabled={syncing || !connection}
              title="Lê todos os títulos abertos. Use só para reconciliar o registro local."
            >
              Sincronização completa
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => syncTitles("history")}
              disabled={syncing || !connection}
              title="Traz os títulos já liquidados na Omie para conferir contra o extrato passado."
            >
              Histórico de baixas
            </button>
          </div>
          {syncMessage && <p role="status" style={{ marginTop: 8 }}>{syncMessage}</p>}
        </div>
      </div>

      <nav aria-label="Fluxo da conciliação" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontSize: 13 }}>
        <span><strong>1 · Percepção</strong> {connection ? "conectado" : connectionError ? "sem conexão" : "verificando"}</span>
        <span aria-hidden="true">→</span>
        <span><strong>2 · Títulos</strong> sincronizar alterações</span>
        <span aria-hidden="true">→</span>
        <a href="#extrato-bancario"><strong>3 · Extrato</strong> importar abaixo</a>
        <span aria-hidden="true">→</span>
        <a href={`?organizationId=${encodeURIComponent(organizationId)}&tab=conciliacao`}><strong>4 · Conciliar</strong> mesa única</a>
      </nav>

      <section
        className="panel"
        aria-live="polite"
        style={{
          borderColor: missingEnv ? "#b45309" : connectionError ? "#b91c1c" : connection ? "#047857" : "var(--line)",
          borderWidth: 1,
          borderStyle: "solid",
        }}
      >
        <div className="panel-heading">
          <div>
            <h2>{connection ? "Conectado" : connectionError ? "Sem conexão" : "Verificando conexão"}</h2>
            <p>{connection ? "Percepção: o que o Omie enxerga agora." : "Percepção indisponível nesta leitura."}</p>
          </div>
        </div>
        {connectionLoading && <p role="status">Verificando…</p>}
        {connectionError && (
          <p role="alert" style={{ margin: 0, color: missingEnv ? "#9a3412" : "#991b1b" }}>
            {connectionError.detail}
          </p>
        )}
        {connection && (
          <p style={{ margin: 0, fontSize: 14 }}>
            <strong>{connection.company?.tradeName || connection.company?.legalName || "Empresa não informada"}</strong>
            {" · "}{connection.crosswalk.matched.length} contas casadas
            {" · "}{statementReconciliableCount} conciliáveis por extrato
            {" · "}checagem em {formatCheckedAt(connection.checkedAt)}
          </p>
        )}
        {connection?.companiesStop && <p role="alert">{incompleteListNote("empresas", connection.companiesStop)}</p>}
        {connection?.accountsStop && (
          <p role="alert">
            {incompleteListNote("contas correntes", connection.accountsStop)} O cruzamento usa só as contas já lidas.
          </p>
        )}
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Títulos do mês</h2>
            <p>Do registro local, por vencimento.</p>
          </div>
          <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
            Mês
            <input
              type="month"
              value={monthValue}
              min="2000-01"
              max="2100-12"
              onChange={(event) => {
                const next = event.target.value;
                setMonthValue(next);
                setTitles(null);
                setTitlesError(null);
                setTitlesLoading(/^\d{4}-\d{2}$/.test(next));
              }}
              aria-label="Mês dos títulos"
              style={{ height: 36, border: "1px solid var(--line)", borderRadius: 6, padding: "0 10px", background: "var(--bg)", color: "var(--ink)" }}
            />
          </label>
        </div>
        {titlesLoading && <p role="status">Carregando títulos…</p>}
        {titlesError && !titlesLoading && <p role="alert">{titlesError.detail}</p>}
        {titles && !titlesLoading && (
          <>
            <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
              <button type="button" className={direction === "pagar" ? "primary-button" : "secondary-button"} aria-pressed={direction === "pagar"} onClick={() => setDirection("pagar")}>A pagar</button>
              <button type="button" className={direction === "receber" ? "primary-button" : "secondary-button"} aria-pressed={direction === "receber"} onClick={() => setDirection("receber")}>A receber</button>
            </div>
            <TitleSide report={direction === "pagar" ? titles.payables : titles.receivables} />
          </>
        )}
      </section>

      {connection && (
        <details className="panel">
          <summary style={{ cursor: "pointer", fontWeight: 600 }}>Contas e cruzamento</summary>
          <div style={{ display: "grid", gap: 16, marginTop: 16 }}>
          <section>
            <div className="panel-heading">
              <div>
                <h2>Contas Omie por natureza</h2>
                <p>Caixinhas, adiantamentos e administradoras não têm agência/conta.</p>
              </div>
            </div>
            <div style={{ display: "grid", gap: 22 }}>
              {activeAccountGroups.map((group) => (
                <div key={group.nature}>
                  <h3 style={{ fontSize: 14, marginBottom: 4 }}>{group.label} · {group.accounts.length}</h3>
                  <p style={{ color: "var(--muted)", fontSize: 13, marginTop: 0 }}>{ACCOUNT_NATURE_NOTES[group.nature]}</p>
                  <DataTable
                    caption={`${group.label} ativas do Omie`}
                    rows={group.accounts}
                    rowKey={(row) => String(row.code)}
                    emptyLabel="Nenhuma conta ativa nesta natureza."
                    initialPageSize={50}
                    columns={accountColumns(group.nature)}
                  />
                </div>
              ))}
              {inactiveAccounts.length > 0 && (
                <div>
                  <h3 style={{ fontSize: 14, marginBottom: 4 }}>Inativas · {inactiveAccounts.length}</h3>
                  <p style={{ color: "var(--muted)", fontSize: 13, marginTop: 0 }}>Fora da operação e do cruzamento atual.</p>
                  <DataTable
                    caption="Contas inativas do Omie"
                    rows={inactiveAccounts}
                    rowKey={(row) => String(row.code)}
                    emptyLabel="Nenhuma conta inativa."
                    initialPageSize={50}
                    columns={inactiveAccountColumns()}
                  />
                </div>
              )}
            </div>
          </section>

          <section>
            <div className="panel-heading">
              <div>
                <h2>Cruzamento com as contas do RSBUILD</h2>
                <p>Só contas bancárias entram. Nada é criado ou alterado.</p>
              </div>
            </div>
            <div style={{ display: "grid", gap: 18 }}>
              <div>
                <h3 style={{ fontSize: 14 }}>Casadas</h3>
                <DataTable
                  caption="Contas presentes no Omie e no RSBUILD"
                  rows={connection.crosswalk.matched}
                  rowKey={(row) => `${row.omie.code}-${row.rsbuild.id}`}
                  emptyLabel="Nenhuma conta bancária ativa do Omie coincidiu com o cadastro do RSBUILD."
                  columns={[
                    { id: "omie", header: "Omie", sortValue: (row) => row.omie.description, cell: (row) => row.omie.description },
                    { id: "rsbuild", header: "RSBUILD", sortValue: (row) => row.rsbuild.name, cell: (row) => row.rsbuild.name },
                    { id: "bank", header: "Instituição", sortValue: (row) => row.omie.institutionLabel, cell: (row) => row.omie.institutionLabel },
                    { id: "branch", header: "Agência", sortValue: (row) => row.omie.branch, cell: (row) => row.omie.branch || "Não informado" },
                    { id: "account", header: "Conta", sortValue: (row) => row.omie.accountNumber, cell: (row) => row.omie.accountNumber || "Não informado" },
                    { id: "note", header: "Observação", cell: (row) => row.branchMismatch ? "Agências diferentes" : row.rsbuild.isActive ? "Ativa no RSBUILD" : "Inativa no RSBUILD" },
                  ]}
                />
              </div>
              <div>
                <h3 style={{ fontSize: 14 }}>Bancárias só no Omie</h3>
                <DataTable
                  caption="Contas bancárias ativas que existem apenas no Omie"
                  rows={connection.crosswalk.onlyOmie}
                  rowKey={(row) => `omie-${row.code}`}
                  emptyLabel="Toda conta bancária ativa do Omie tem correspondente no RSBUILD."
                  columns={[
                    { id: "description", header: "Descrição", sortValue: (row) => row.description, cell: (row) => row.description },
                    { id: "nature", header: "Natureza", sortValue: (row) => row.natureOrder, cell: (row) => row.natureLabel },
                    { id: "bank", header: "Instituição", sortValue: (row) => row.institutionLabel, cell: (row) => row.institutionLabel },
                    { id: "branch", header: "Agência", sortValue: (row) => row.branch, cell: (row) => row.branch || "Não informado" },
                    { id: "account", header: "Conta", sortValue: (row) => row.accountNumber, cell: (row) => row.accountNumber || "Não informado" },
                  ]}
                />
              </div>
              <div>
                <h3 style={{ fontSize: 14 }}>Só no RSBUILD</h3>
                <DataTable
                  caption="Contas cadastradas que não casaram com uma conta bancária ativa do Omie"
                  rows={connection.crosswalk.onlyRsbuild}
                  rowKey={(row) => row.id}
                  emptyLabel="Todas as contas do RSBUILD casaram com uma conta bancária ativa do Omie."
                  columns={[
                    { id: "name", header: "Conta", sortValue: (row) => row.name, cell: (row) => row.name },
                    { id: "institution", header: "Instituição", sortValue: (row) => row.institution ?? "", cell: (row) => row.institution || "—" },
                    { id: "bank", header: "Banco", sortValue: (row) => row.bankCode ?? "", cell: (row) => row.bankCode || "—" },
                    { id: "branch", header: "Agência", cell: (row) => row.branchId || "—" },
                    { id: "account", header: "Conta", sortValue: (row) => row.accountNumber ?? "", cell: (row) => row.accountNumber || "—" },
                    { id: "active", header: "Situação", cell: (row) => row.isActive ? "Ativa" : "Inativa" },
                  ]}
                />
              </div>
              {connection.crosswalk.outsideCrosswalk.length > 0 && (
                <p style={{ color: "var(--muted)", fontSize: 13, margin: 0 }}>
                  Fora do cruzamento bancário por natureza: {outsideCrosswalkSummary(connection.crosswalk.outsideCrosswalk)}.
                </p>
              )}
            </div>
          </section>
          </div>
        </details>
      )}
    </div>
  );
}

function TitleSide({ report }: { report: TitleReport }) {
  const label = report.direction === "pagar" ? "a pagar" : "a receber";
  if (report.unavailable) {
    const reason = report.unavailable === "rate_limited"
      ? "o Omie limitou o consumo nesta consulta"
      : "o tempo da rota acabou antes desta consulta";
    return (
      <p role="alert">
        Os títulos {label} não foram lidos porque {reason}. Não há total deste lado para mostrar.
      </p>
    );
  }
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="metric-grid">
        <article className="metric-card">
          <span>Títulos</span>
          <strong className="metric-value">{report.count}</strong>
          <span className="metric-detail">de {report.reportedTotal} no mês</span>
        </article>
        <article className="metric-card">
          <span>Total</span>
          <strong className="metric-value">{formatCurrency(report.total)}</strong>
          <span className="metric-detail">a {label}</span>
        </article>
      </div>
      {(report.truncated || report.listLimited) && (
        <p role="status">
          {report.truncated
            ? `A leitura parou em ${report.pagesFetched} páginas. O resumo cobre os títulos carregados. O Omie informa ${report.reportedTotal} no período.`
            : `Mostrando ${report.titles.length} de ${report.count} títulos carregados no mês.`}
        </p>
      )}
      {report.byStatus.length > 0 && (
        <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>
          {report.byStatus.map((row) => `${row.status} ${row.count}`).join(" · ")}
        </p>
      )}
      <DataTable
        caption={`Títulos ${label} do mês`}
        rows={report.titles}
        rowKey={(row) => `${row.id}-${row.documentNumber}-${row.dueDate}`}
        emptyLabel="Nenhum título carregado neste mês."
        columns={[
          { id: "counterparty", header: "Cliente / Fornecedor", sortValue: (row) => row.counterpartyName ?? "", cell: (row) => row.counterpartyName || "—" },
          { id: "document", header: "Documento", sortValue: (row) => row.documentNumber, cell: (row) => row.documentNumber },
          { id: "due", header: "Vencimento", sortValue: (row) => row.dueDate, cell: (row) => row.dueDate ? new Date(`${row.dueDate}T12:00:00`).toLocaleDateString("pt-BR") : "—" },
          { id: "status", header: "Status", sortValue: (row) => row.status, cell: (row) => <span className={statusClass(row.status)}>{{paid:"Pago",open:"Em aberto",baixado:"Baixado",pendente:"Pendente",cancelado:"Cancelado",parcial:"Parcial"}[row.status] ?? row.status}</span> },
          { id: "amount", header: "Valor", sortValue: (row) => row.amount, numeric: true, align: "end", cell: (row) => formatCurrency(row.amount) },
        ]}
      />
    </div>
  );
}
