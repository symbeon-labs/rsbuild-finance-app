"use client";

import { useCallback, useEffect, useState } from "react";
import { DataTable } from "@/app/components/ui/data-table";
import { Icon, type IconName } from "@/app/components/ui/rs-icon";
import { formatCurrency } from "@/lib/finance";
import type { TitleReport, TitlesView } from "@/lib/omie/read-only-report";
import type { LocalRegistryStatus } from "@/lib/omie/local-registry-status";
import { DEFAULT_OMIE_READ_MONTH } from "@/lib/omie/read-only-policy";
import { isOmieProductionReadOnlySlug } from "@/lib/workspace-module-access";
import { RubiPresence } from "@/app/components/ai/rubi-presence";

type LoadError = { detail: string; code: string };

const DEFAULT_MONTH = `${DEFAULT_OMIE_READ_MONTH.year}-${String(DEFAULT_OMIE_READ_MONTH.month).padStart(2, "0")}`;

/**
 * Entradas lê o registro local permanente. Abrir a tela nunca chama a
 * API Omie: estado é último sync registrado + contagens do banco.
 * A Omie só entra no botão de sincronizar, e aí só o incremental.
 */

async function readError(response: Response): Promise<LoadError> {
  const body = await response.json().catch(() => null) as { error?: string; detail?: string } | null;
  return {
    code: body?.error ?? `HTTP_${response.status}`,
    detail: body?.detail ?? "Não foi possível ler o registro local.",
  };
}

function isLoadError(error: unknown): error is LoadError {
  return Boolean(error && typeof error === "object" && "detail" in error && "code" in error);
}

function formatWhen(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function statusClass(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized.includes("pago") || normalized.includes("recebido") || normalized.includes("liquidado") || normalized.includes("baixado")) return "fin-status-badge fin-status-badge--conciliado";
  if (normalized.includes("atras") || normalized.includes("cancel")) return "fin-status-badge fin-status-badge--erro";
  return "fin-status-badge fin-status-badge--pendente";
}

// Cache curto do estado local: reabrir a tela não refaz nem a leitura do
// banco. Sincronizar invalida. Nada aqui chama a Omie.
const LOCAL_CACHE_TTL_MS = 5 * 60 * 1000;

function readLocalCache<T>(key: string): T | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; data?: T };
    if (!parsed.savedAt || Date.now() - parsed.savedAt > LOCAL_CACHE_TTL_MS) return null;
    return parsed.data ?? null;
  } catch {
    return null;
  }
}

function writeLocalCache<T>(key: string, data: T) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data }));
  } catch {
    // Cache é otimização; falha de storage não bloqueia a tela.
  }
}

function clearLocalCache(organizationId: string) {
  try {
    const prefix = `omie-local:${organizationId}:`;
    for (let index = window.sessionStorage.length - 1; index >= 0; index -= 1) {
      const key = window.sessionStorage.key(index);
      if (key?.startsWith(prefix)) window.sessionStorage.removeItem(key);
    }
  } catch {
    // idem
  }
}

type FlowStepState = "done" | "current" | "pending";

const FLOW_STATE_LABEL: Record<FlowStepState, string> = {
  done: "Pronto",
  current: "Agora",
  pending: "Depois",
};

/** Passo do fluxo como botão/chip reconhecível: ícone próprio, número, estado em texto. */
function FlowStepChip({
  step,
  state,
  icon,
  label,
  detail,
  href,
  onClick,
  disabled,
  disabledReason,
}: {
  step: number;
  state: FlowStepState;
  icon: IconName;
  label: string;
  detail: string;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  disabledReason?: string;
}) {
  const content = (
    <>
      <span className="flow-step-badge" aria-hidden="true">
        {state === "done" ? <Icon name="check" size={16} /> : step}
      </span>
      <span className="flow-step-icon" aria-hidden="true"><Icon name={icon} size={22} /></span>
      <span className="flow-step-text">
        <span className="flow-step-label">{label}</span>
        <span className="flow-step-detail">{detail}</span>
      </span>
      <span className="flow-step-state">{FLOW_STATE_LABEL[state]}</span>
    </>
  );
  const className = `flow-step flow-step--${state}`;
  const ariaLabel = `Passo ${step} de 4: ${label} — ${detail} (${FLOW_STATE_LABEL[state].toLocaleLowerCase("pt-BR")})`;
  if (href && !disabled) {
    return (
      <a className={className} href={href} onClick={onClick} aria-label={ariaLabel} aria-current={state === "current" ? "step" : undefined}>
        {content}
      </a>
    );
  }
  return (
    <button
      type="button"
      className={className}
      onClick={onClick}
      disabled={disabled}
      title={disabled ? disabledReason : undefined}
      aria-label={ariaLabel}
      aria-current={state === "current" ? "step" : undefined}
    >
      {content}
    </button>
  );
}

export function OmieReadOnlyView({
  organizationId,
  organizationSlug,
  omieReadOnlyEnabled,
  bankMovementsCount,
  bankMovementsLoading = false,
  onOpenReconciliation,
}: {
  organizationId: string;
  organizationSlug: string;
  omieReadOnlyEnabled?: boolean;
  /** Movimentações bancárias já importadas; sem isso o passo do extrato fica "verificando". */
  bankMovementsCount?: number;
  bankMovementsLoading?: boolean;
  onOpenReconciliation?: () => void;
}) {
  const legacyMundo = isOmieProductionReadOnlySlug(organizationSlug);
  const enabled = omieReadOnlyEnabled ?? legacyMundo;
  const [localStatus, setLocalStatus] = useState<LocalRegistryStatus | null>(null);
  const [statusError, setStatusError] = useState<LoadError | null>(null);
  const [statusLoading, setStatusLoading] = useState(enabled);
  const [monthValue, setMonthValue] = useState(DEFAULT_MONTH);
  const [titles, setTitles] = useState<TitlesView | null>(null);
  const [titlesError, setTitlesError] = useState<LoadError | null>(null);
  const [titlesLoading, setTitlesLoading] = useState(false);
  const [direction, setDirection] = useState<"pagar" | "receber">("pagar");
  const [titleSearch, setTitleSearch] = useState("");
  const [titleStatus, setTitleStatus] = useState("all");
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  // Progresso real do incremental: etapa nasce do ciclo da requisição e
  // das contagens que voltaram — nunca percentual inventado.
  const [syncStage, setSyncStage] = useState<{ phase: "checking" | "fetching" | "done" | "error"; detail: string } | null>(null);

  const loadLocalStatus = useCallback(async (force = false) => {
    const cacheKey = `omie-local:${organizationId}:status`;
    if (!force) {
      const cached = readLocalCache<LocalRegistryStatus>(cacheKey);
      if (cached) {
        setLocalStatus(cached);
        setStatusError(null);
        setStatusLoading(false);
        return;
      }
    }
    setStatusLoading(true);
    try {
      const response = await fetch(`/api/omie/read-only?organizationId=${encodeURIComponent(organizationId)}&resource=status`);
      if (!response.ok) throw await readError(response);
      const data = await response.json() as LocalRegistryStatus;
      writeLocalCache(cacheKey, data);
      setLocalStatus(data);
      setStatusError(null);
    } catch (error) {
      setStatusError(isLoadError(error)
        ? error
        : { code: "local_registry_unavailable", detail: "Não foi possível ler o registro local agora." });
    } finally {
      setStatusLoading(false);
    }
  }, [organizationId]);

  useEffect(() => {
    if (!enabled) return;
    void loadLocalStatus(refreshKey > 0);
  }, [enabled, loadLocalStatus, refreshKey]);

  useEffect(() => {
    if (!enabled) return;
    const parsed = /^(\d{4})-(\d{2})$/.exec(monthValue);
    if (!parsed) return;
    const year = parsed[1];
    const month = String(Number(parsed[2]));
    const cacheKey = `omie-local:${organizationId}:titles:${year}-${month}`;
    if (refreshKey === 0) {
      const cached = readLocalCache<TitlesView>(cacheKey);
      if (cached) {
        setTitles(cached);
        setTitlesError(null);
        setTitlesLoading(false);
        return;
      }
    }
    const controller = new AbortController();
    setTitlesLoading(true);
    setTitlesError(null);
    fetch(`/api/omie/read-only?organizationId=${encodeURIComponent(organizationId)}&resource=titles&year=${year}&month=${month}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw await readError(response);
        return response.json() as Promise<TitlesView>;
      })
      .then((data) => {
        writeLocalCache(cacheKey, data);
        if (!controller.signal.aborted) setTitles(data);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setTitlesError(isLoadError(error)
          ? error
          : { code: "local_titles_unavailable", detail: "Não foi possível ler os títulos do registro local." });
      })
      .finally(() => {
        if (!controller.signal.aborted) setTitlesLoading(false);
      });
    return () => controller.abort();
  }, [enabled, organizationId, monthValue, refreshKey]);

  async function syncTitles(mode: "incremental" | "full" | "history" = "incremental") {
    setSyncing(true);
    setSyncMessage(null);
    setSyncStage({
      phase: "checking",
      detail: mode === "incremental"
        ? "Verificando alterações desde a última sincronização — só o que não temos."
        : mode === "full"
          ? "Relendo todos os títulos abertos (caso específico)."
          : "Trazendo o histórico de baixas em blocos.",
    });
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
          setSyncStage({ phase: "fetching", detail: `Trazendo histórico (${index + 1}/${chunks.length}): ${chunk.label}…` });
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
      clearLocalCache(organizationId);
      setRefreshKey((key) => key + 1);
      setSyncStage({
        phase: "done",
        detail: `Registro atualizado: ${data.payables.synced} a pagar e ${data.receivables.synced} a receber nesta leitura. Resultado registrado no terminal da Rubi.`,
      });
      setSyncMessage(
        data.mode === "history"
          ? `Histórico de baixas do Omie sincronizado (${data.period.de} a ${data.period.ate}): ${data.payables.synced} pagos e ${data.receivables.synced} recebidos. O extrato passado agora confere contra esses títulos.`
          : data.mode === "incremental"
          ? `Registro local atualizado com os títulos novos/alterados do Omie: ${data.payables.synced} a pagar e ${data.receivables.synced} a receber.${coverage(data.payables)}${coverage(data.receivables)}`
          : `Sincronização completa do Omie: ${data.payables.synced} a pagar e ${data.receivables.synced} a receber.${coverage(data.payables)}${coverage(data.receivables)} A conciliação já usa esses títulos; só o extrato bancário precisa ser importado.`
      );
    } catch (error) {
      setSyncStage({ phase: "error", detail: "A sincronização não concluiu; o registro local segue válido. Tentativa registrada no terminal da Rubi." });
      setSyncMessage(error instanceof Error ? error.message : "Não foi possível sincronizar os títulos.");
      // Falha também é registro: recarrega o estado local para o aviso e o
      // backoff aparecerem sem chamar a Omie de novo.
      clearLocalCache(organizationId);
      setRefreshKey((key) => key + 1);
    } finally {
      setSyncing(false);
    }
  }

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

  const registry = localStatus?.registry;
  const titlesCount = titles ? titles.payables.count + titles.receivables.count : 0;
  const titlesReady = Boolean(registry?.hasData) || titlesCount > 0;
  const titlesChecking = statusLoading && !localStatus;
  const statementKnown = typeof bankMovementsCount === "number" && !bankMovementsLoading;
  const statementReady = statementKnown && (bankMovementsCount ?? 0) > 0;
  // Mesa e extrato nunca bloqueiam por estado da Omie: o registro local
  // persistido é o que concilia.
  const readyToReconcile = titlesReady && statementReady;
  const backoffUntil = localStatus?.syncAllowedAt ? new Date(localStatus.syncAllowedAt) : null;
  const inBackoff = Boolean(backoffUntil && backoffUntil.getTime() > Date.now());
  const credentialsConfigured = localStatus?.credentialsConfigured ?? false;
  const syncDisabledReason = syncing
    ? "Sincronização em andamento"
    : inBackoff
      ? `Omie limitou o consumo; sincronize após ${formatWhen(localStatus!.syncAllowedAt!)}`
      : !credentialsConfigured
        ? "Disponível quando as credenciais Omie estiverem configuradas"
        : undefined;
  const syncDisabled = syncing || inBackoff || !credentialsConfigured;
  const reconciliationHref = `?organizationId=${encodeURIComponent(organizationId)}&tab=conciliacao`;
  const lastSync = localStatus?.lastSync;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="page-heading" style={{ marginBottom: 0 }}>
        <div>
          <h1>Títulos do Omie</h1>
          <p>Registro local dos títulos, sincronizado sem chamar a Omie ao abrir.</p>
        </div>
      </div>

      <section className="panel" aria-label="Próximo passo para conciliar" style={{ display: "grid", gap: 12, padding: 16 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 20px", alignItems: "center", fontSize: 14 }}>
          <strong>Próximo passo</strong>
          <span>{titlesReady ? `✓ Registro local com ${registry?.total ?? titlesCount} títulos` : titlesChecking ? "… Lendo registro local" : "○ Títulos: sincronizar"}</span>
          <span>{lastSync ? `✓ Última sincronização ${formatWhen(lastSync.at)}` : "○ Sem sincronização registrada"}</span>
          <span>{statementReady ? `✓ Extrato importado (${bankMovementsCount} movimentações)` : statementKnown ? "○ Extrato: importar" : "… Verificando extrato"}</span>
        </div>
        {localStatus?.warning && (
          <p role="status" style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>{localStatus.warning}</p>
        )}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {readyToReconcile ? (
            onOpenReconciliation ? (
              <button type="button" className="primary-button" onClick={onOpenReconciliation} style={{ minHeight: 48, fontSize: 15 }}>
                <Icon name="reconciliation" size={20} /> Conciliar agora — ir para a mesa <Icon name="arrow-right" size={18} />
              </button>
            ) : (
              <a className="primary-button" href={reconciliationHref} style={{ minHeight: 48, fontSize: 15, textDecoration: "none" }}>
                <Icon name="reconciliation" size={20} /> Conciliar agora — ir para a mesa <Icon name="arrow-right" size={18} />
              </a>
            )
          ) : !titlesReady ? (
            <button type="button" className="primary-button" onClick={() => syncTitles("incremental")} disabled={syncDisabled || titlesChecking} title={titlesChecking ? "Aguarde a leitura do registro local" : syncDisabledReason} style={{ minHeight: 48, fontSize: 15 }}>
              <Icon name="refresh" size={20} /> {syncing ? "Sincronizando títulos…" : titlesChecking ? "Lendo registro local…" : "Sincronizar títulos do Omie"}
            </button>
          ) : !statementKnown ? (
            <button type="button" className="primary-button" disabled title="Aguarde a leitura das movimentações já importadas" style={{ minHeight: 48, fontSize: 15 }}>
              <Icon name="import" size={20} /> Verificando extrato importado…
            </button>
          ) : (
            <a className="primary-button" href="#extrato-bancario" style={{ minHeight: 48, fontSize: 15, textDecoration: "none" }}>
              <Icon name="import" size={20} /> Importar extrato bancário
            </a>
          )}
          {!(titlesReady && statementKnown && !statementReady) && (
            <a className="secondary-button" href="#extrato-bancario" style={{ textDecoration: "none" }}>
              <Icon name="import" size={18} /> Importar extrato
            </a>
          )}
          <button type="button" className="secondary-button" onClick={() => syncTitles("incremental")} disabled={syncDisabled} title={syncDisabledReason}>
            <span className={syncing ? "sync-spin-icon" : undefined}><Icon name="refresh" size={18} /></span> {syncing ? "Sincronizando alterações…" : "Sincronizar alterações"}
          </button>
          <details style={{ flexBasis: "100%" }}>
            <summary className="disclosure-summary">Outras sincronizações (casos específicos)</summary>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 8 }}>
              <span style={{ fontSize: 13, color: "var(--muted)", flexBasis: "100%" }}>
                No dia a dia, use <strong>Sincronizar alterações</strong> (só o que mudou no Omie). As opções abaixo são para reconciliar o registro ou conferir o passado.
              </span>
              <button
                type="button"
                className="secondary-button"
                onClick={() => syncTitles("full")}
                disabled={syncDisabled}
                title={syncDisabledReason ?? "Lê todos os títulos abertos. Use só para reconciliar o registro local."}
              >
                Sincronização completa — relê todos os títulos abertos
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => syncTitles("history")}
                disabled={syncDisabled}
                title={syncDisabledReason ?? "Traz os títulos já liquidados na Omie para conferir contra o extrato passado."}
              >
                Histórico de baixas — títulos já liquidados no Omie
              </button>
            </div>
          </details>
        </div>
        {syncStage && (
          <div role="status" aria-live="polite" style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <RubiPresence size={56} state={syncStage.phase === "done" ? "concluido" : syncStage.phase === "error" ? "erro" : syncStage.phase === "fetching" ? "sincronizando" : "aprendendo"} />
            <div style={{ display: "grid", gap: 4, flex: 1, minWidth: 0 }}>
              <strong style={{ fontSize: 14 }}>
                {syncStage.phase === "done" ? "Rubi aprendeu o que mudou" : syncStage.phase === "error" ? "Rubi registrou a tentativa" : "Rubi aprendendo — atualizando só o que não temos"}
              </strong>
              <span style={{ fontSize: 13, color: "var(--muted)" }}>{syncStage.detail}</span>
              {syncing && (
                <span className="sync-packets" aria-hidden="true">
                  <span className="sync-packet" /><span className="sync-packet" /><span className="sync-packet" />
                </span>
              )}
              <span style={{ fontSize: 12, color: "var(--muted)" }}>
                {syncStage.phase === "checking" ? "1 · Verificando alterações" : syncStage.phase === "fetching" ? "2 · Trazendo novos/alterados" : syncStage.phase === "done" ? "3 · Registro atualizado" : "Registro local preservado"}
              </span>
            </div>
          </div>
        )}
        {syncMessage && <p role="status" style={{ margin: 0 }}>{syncMessage}</p>}
      </section>

      <nav className="flow-steps" aria-label="Fluxo da conciliação">
        <FlowStepChip
          step={1}
          state={titlesReady ? "done" : "current"}
          icon="integration"
          label="Registro local"
          detail={titlesReady ? `${registry?.total ?? titlesCount} títulos persistidos` : titlesChecking ? "lendo…" : "sincronizar para registrar"}
          href="#registro-local"
        />
        <span className="flow-step-arrow" aria-hidden="true"><Icon name="arrow-right" size={18} /></span>
        <FlowStepChip
          step={2}
          state={titlesReady ? "done" : "pending"}
          icon="refresh"
          label="Títulos"
          detail={titlesReady ? (titlesCount ? `${titlesCount} no mês` : "no registro") : syncing ? "sincronizando…" : "sincronizar alterações"}
          onClick={() => syncTitles("incremental")}
          disabled={syncDisabled}
          disabledReason={syncDisabledReason}
        />
        <span className="flow-step-arrow" aria-hidden="true"><Icon name="arrow-right" size={18} /></span>
        <FlowStepChip
          step={3}
          state={statementReady ? "done" : titlesReady ? "current" : "pending"}
          icon="import"
          label="Extrato"
          detail={statementReady ? `${bankMovementsCount} movimentações` : statementKnown ? "importar acima" : "verificando…"}
          href="#extrato-bancario"
        />
        <span className="flow-step-arrow" aria-hidden="true"><Icon name="arrow-right" size={18} /></span>
        <FlowStepChip
          step={4}
          state={readyToReconcile ? "current" : "pending"}
          icon="reconciliation"
          label="Conciliar"
          detail={readyToReconcile ? "mesa pronta" : "mesa única"}
          href={onOpenReconciliation ? undefined : reconciliationHref}
          onClick={onOpenReconciliation}
        />
      </nav>

      <section id="registro-local" className="panel" aria-live="polite">
        <div className="panel-heading">
          <div>
            <h2>{titlesReady ? "Registro local atualizado" : "Registro local"}</h2>
            <p>Dados persistidos da última sincronização. Abrir esta tela não chama a Omie.</p>
          </div>
        </div>
        {statusLoading && !localStatus && <p role="status">Lendo registro local…</p>}
        {statusError && !localStatus && (
          <p role="alert" style={{ margin: 0, color: "#991b1b" }}>{statusError.detail}</p>
        )}
        {localStatus && (
          <div style={{ display: "grid", gap: 6, fontSize: 14 }}>
            <p style={{ margin: 0 }}>
              <strong>{registry?.total ?? 0} títulos no registro</strong>
              {" · "}{registry?.payables ?? 0} a pagar
              {" · "}{registry?.receivables ?? 0} a receber
            </p>
            <p style={{ margin: 0, color: "var(--muted)" }}>
              {lastSync
                ? `Última sincronização em ${formatWhen(lastSync.at)}${lastSync.mode ? ` (${lastSync.mode === "full" ? "completa" : "alterações"})` : ""}${lastSync.payablesSynced !== null ? ` · ${lastSync.payablesSynced} a pagar e ${lastSync.receivablesSynced ?? 0} a receber naquela leitura` : ""}.`
                : "Nenhuma sincronização registrada ainda."}
              {localStatus.consumption.lastSyncCalls !== null
                ? ` Consumo daquela sincronização: ${localStatus.consumption.lastSyncCalls} chamadas à Omie.`
                : ""}
            </p>
            {localStatus.lastFailure && (
              <p role="status" style={{ margin: 0, color: "#9a3412" }}>
                {localStatus.lastFailure.rateLimited
                  ? `Última tentativa limitada pela Omie em ${formatWhen(localStatus.lastFailure.at)}${inBackoff ? `; próxima sincronização após ${formatWhen(localStatus.syncAllowedAt!)}` : ""}. Nada disso bloqueia a mesa nem o extrato.`
                  : `Última tentativa não concluiu em ${formatWhen(localStatus.lastFailure.at)}. Nada disso bloqueia a mesa nem o extrato.`}
              </p>
            )}
          </div>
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
              style={{ minHeight: 44, fontSize: 16, border: "1px solid var(--border-control)", borderRadius: 8, padding: "0 10px", background: "var(--bg)", color: "var(--ink)" }}
            />
          </label>
        </div>
        {titlesLoading && <p role="status">Carregando títulos…</p>}
        {titlesError && !titlesLoading && <p role="alert">{titlesError.detail}</p>}
        {titles && !titlesLoading && (
          <>
            <div style={{ display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap", alignItems: "center" }} role="group" aria-label="Filtro de títulos">
              <button type="button" className={direction === "pagar" ? "primary-button" : "secondary-button"} aria-pressed={direction === "pagar"} onClick={() => { setDirection("pagar"); setTitleStatus("all"); }}>A pagar</button>
              <button type="button" className={direction === "receber" ? "primary-button" : "secondary-button"} aria-pressed={direction === "receber"} onClick={() => { setDirection("receber"); setTitleStatus("all"); }}>A receber</button>
              <input type="search" value={titleSearch} onChange={(e) => setTitleSearch(e.target.value)} placeholder="Buscar cliente, fornecedor ou documento" aria-label="Buscar títulos" style={{ flex: "1 1 220px", minHeight: 44, fontSize: 16, border: "1px solid var(--border-control)", borderRadius: 8, padding: "0 10px", background: "var(--bg)", color: "var(--ink)" }} />
              <select value={titleStatus} onChange={(e) => setTitleStatus(e.target.value)} aria-label="Status dos títulos" style={{ minHeight: 44, fontSize: 16, border: "1px solid var(--border-control)", borderRadius: 8, padding: "0 10px", background: "var(--bg)", color: "var(--ink)" }}>
                <option value="all">Todos os status</option>
                {(direction === "pagar" ? titles.payables : titles.receivables).byStatus.map((row) => (
                  <option key={row.status} value={row.status}>{statusLabel(row.status)} ({row.count})</option>
                ))}
              </select>
            </div>
            <TitleSide report={direction === "pagar" ? titles.payables : titles.receivables} search={titleSearch} status={titleStatus} />
          </>
        )}
      </section>
    </div>
  );
}

const STATUS_LABELS: Record<string, string> = { paid: "Pago", open: "Em aberto", baixado: "Baixado", pendente: "Pendente", cancelado: "Cancelado", parcial: "Parcial" };
function statusLabel(status: string) { return STATUS_LABELS[status] ?? status; }

function TitleSide({ report, search, status }: { report: TitleReport; search: string; status: string }) {
  const label = report.direction === "pagar" ? "a pagar" : "a receber";
  if (report.unavailable) {
    return (
      <p role="alert">
        Os títulos {label} não estão no registro local deste mês. Sincronize as alterações para atualizar.
      </p>
    );
  }
  const term = search.trim().toLocaleLowerCase("pt-BR");
  const filtered = report.titles.filter((row) =>
    (status === "all" || row.status === status) &&
    (!term || (row.counterpartyName ?? "").toLocaleLowerCase("pt-BR").includes(term) || row.documentNumber.toLocaleLowerCase("pt-BR").includes(term))
  );
  const filtering = Boolean(term) || status !== "all";
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <p style={{ margin: 0, fontSize: 14 }}>
        <strong>{report.count} títulos {label}</strong> · <strong>{formatCurrency(report.total)}</strong>
        {report.byStatus.length > 0 && <span style={{ color: "var(--muted)" }}> · {report.byStatus.map((row) => `${statusLabel(row.status)} ${row.count}`).join(" · ")}</span>}
      </p>
      <details open={filtering}>
        <summary className="disclosure-summary">
          {filtering ? `${filtered.length} título(s) no filtro` : `Ver títulos (${report.titles.length}${report.truncated || report.listLimited ? ` de ${report.count}` : ""})`}
        </summary>
        <div style={{ marginTop: 8 }}>
          <DataTable
            caption={`Títulos ${label} do mês`}
            rows={filtered}
            rowKey={(row) => `${row.id}-${row.documentNumber}-${row.dueDate}`}
            emptyLabel="Nenhum título neste filtro."
            columns={[
              { id: "counterparty", header: "Cliente / Fornecedor", sortValue: (row) => row.counterpartyName ?? "", cell: (row) => row.counterpartyName || "—" },
              { id: "document", header: "Documento", sortValue: (row) => row.documentNumber, cell: (row) => row.documentNumber },
              { id: "due", header: "Vencimento", sortValue: (row) => row.dueDate, cell: (row) => row.dueDate ? new Date(`${row.dueDate}T12:00:00`).toLocaleDateString("pt-BR") : "—" },
              { id: "status", header: "Status", sortValue: (row) => row.status, cell: (row) => <span className={statusClass(row.status)}>{statusLabel(row.status)}</span> },
              { id: "amount", header: "Valor", sortValue: (row) => row.amount, numeric: true, align: "end", cell: (row) => formatCurrency(row.amount) },
            ]}
          />
        </div>
      </details>
    </div>
  );
}
