"use client";

import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/app/components/ui/rs-icon";
import type { LocalRegistryStatus } from "@/lib/omie/local-registry-status";
import { isOmieProductionReadOnlySlug } from "@/lib/workspace-module-access";
import { RubiPresence } from "@/app/components/ai/rubi-presence";

type LoadError = { detail: string; code: string };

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

export function OmieReadOnlyView({
  organizationId,
  organizationSlug,
  omieReadOnlyEnabled,
  bankMovementsCount,
  bankMovementsLoading = false,
  onOpenReconciliation,
  placement = "entradas",
}: {
  organizationId: string;
  organizationSlug: string;
  omieReadOnlyEnabled?: boolean;
  /** Movimentações bancárias já importadas; sem isso o passo do extrato fica "verificando". */
  bankMovementsCount?: number;
  bankMovementsLoading?: boolean;
  onOpenReconciliation?: () => void;
  placement?: "entradas" | "mesa";
}) {
  const legacyMundo = isOmieProductionReadOnlySlug(organizationSlug);
  const enabled = omieReadOnlyEnabled ?? legacyMundo;
  const [localStatus, setLocalStatus] = useState<LocalRegistryStatus | null>(null);
  const [statusError, setStatusError] = useState<LoadError | null>(null);
  const [statusLoading, setStatusLoading] = useState(enabled);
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
  const titlesReady = Boolean(registry?.hasData);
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
  const importHref = placement === "mesa" ? `?organizationId=${encodeURIComponent(organizationId)}&tab=integracao-omie#extrato-bancario` : "#extrato-bancario";
  const lastSync = localStatus?.lastSync;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <section className="panel" aria-label="Títulos do Omie no registro local" style={{ display: "grid", gap: 12, padding: 16 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 16 }}>Títulos do Omie · registro local</h2>
          <p style={{ margin: "2px 0 0", fontSize: 13, color: "var(--muted)" }}>Registro local dos títulos, sincronizado sem chamar a Omie ao abrir. Títulos e filtro ficam na mesa de conciliação.</p>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 20px", alignItems: "center", fontSize: 14 }}>
          <strong>Próximo passo</strong>
          <span>{titlesReady ? `✓ Registro local com ${registry?.total ?? 0} títulos` : titlesChecking ? "… Lendo registro local" : "○ Títulos: sincronizar"}</span>
          <span>{lastSync ? `✓ Última sincronização ${formatWhen(lastSync.at)}` : "○ Sem sincronização registrada"}</span>
          <span>{statementReady ? `✓ Extrato importado (${bankMovementsCount} movimentações)` : statementKnown ? "○ Extrato: importar" : "… Verificando extrato"}</span>
        </div>
        <ol aria-label="Fluxo de sincronização Omie" style={{ display: "flex", gap: 8, flexWrap: "wrap", listStyle: "none", margin: 0, padding: 0 }}>
          {[
            { label: "Registro local", detail: titlesReady ? `${registry?.total ?? 0} títulos persistidos` : titlesChecking ? "lendo registro" : "sincronizar", state: syncing ? "AGORA" : titlesReady ? "PRONTO" : "AGORA", icon: "database" },
            { label: "Títulos", detail: lastSync ? `último sync ${formatWhen(lastSync.at)}` : "sem sync registrado", state: syncing ? "SINCRONIZANDO" : titlesReady ? "PRONTO" : "PENDENTE", icon: "refresh" },
            { label: "Extrato", detail: statementReady ? `${bankMovementsCount} movimentações` : statementKnown ? "importar OFX" : "verificando", state: statementReady ? "PRONTO" : "PENDENTE", icon: "import" },
            { label: "Conciliar", detail: readyToReconcile ? "mesa pronta" : "aguardando base", state: readyToReconcile ? "AGORA" : "DEPOIS", icon: "reconciliation" },
          ].map((step, index) => (
            <li key={step.label} style={{ display: "flex", alignItems: "center", gap: 8, flex: "1 1 150px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flex: 1, padding: "8px 10px", borderRadius: 12, border: `1px solid ${step.state === "AGORA" || step.state === "SINCRONIZANDO" ? "#c2410c" : "#bbf7d0"}`, background: step.state === "AGORA" || step.state === "SINCRONIZANDO" ? "#fff7ed" : "#f0fdf4" }}>
                <span aria-hidden="true" className={syncing && index < 2 ? "sync-spin-icon" : undefined} style={{ display: "grid", placeItems: "center", width: 28, height: 28, borderRadius: "50%", background: step.state === "PRONTO" ? "#15803d" : "#c2410c", color: "#fff", fontWeight: 700, fontSize: 13 }}>{step.state === "PRONTO" ? "✓" : index + 1}</span>
                <span style={{ display: "grid", minWidth: 0 }}><strong style={{ fontSize: 13 }}>{step.label}</strong><small style={{ color: "var(--muted)" }}>{step.detail}</small></span>
                <strong style={{ marginLeft: "auto", fontSize: 11, color: step.state === "PRONTO" ? "#15803d" : "#c2410c" }}>{step.state}</strong>
              </div>
              {index < 3 && <span aria-hidden="true" style={{ color: "var(--muted)" }}>→</span>}
            </li>
          ))}
        </ol>
        {statusError && !localStatus && <p role="alert" style={{ margin: 0, color: "#991b1b", fontSize: 13 }}>{statusError.detail}</p>}
        {localStatus?.warning && (
          <p role="status" style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>{localStatus.warning}</p>
        )}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {placement === "mesa" && readyToReconcile ? (
            <span role="status" style={{ fontSize: 14, fontWeight: 650 }}>Mesa pronta — títulos e extrato na base.</span>
          ) : readyToReconcile ? (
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
            <a className="primary-button" href={importHref} style={{ minHeight: 48, fontSize: 15, textDecoration: "none" }}>
              <Icon name="import" size={20} /> Importar extrato bancário
            </a>
          )}
          {!(titlesReady && statementKnown && !statementReady) && (
            <a className="secondary-button" href={importHref} style={{ textDecoration: "none" }}>
              <Icon name="import" size={18} /> Importar extrato
            </a>
          )}
          <button type="button" className="secondary-button" onClick={() => syncTitles("incremental")} disabled={syncDisabled} title={syncDisabledReason}>
            <span className={syncing ? "sync-spin-icon" : undefined}><Icon name="refresh" size={18} /></span> {syncing ? "Sincronizando alterações…" : "Sincronizar alterações"}
          </button>
          {placement !== "mesa" && (onOpenReconciliation ? (
            <button type="button" className="secondary-button" onClick={onOpenReconciliation}>
              <Icon name="reconciliation" size={18} /> Ver títulos na mesa
            </button>
          ) : (
            <a className="secondary-button" href={reconciliationHref} style={{ textDecoration: "none" }}>
              <Icon name="reconciliation" size={18} /> Ver títulos na mesa
            </a>
          ))}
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
    </div>
  );
}

