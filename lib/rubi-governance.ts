/**
 * Governança da Rubi na Central: resumo recolhível, só de registro real
 * (concessões, propostas, Despertar, escalações, auditoria, instâncias,
 * consumo). Cliente vê só o próprio workspace e a função — nome de
 * provedor/modelo nunca entra; a Rubi Central vê o conjunto.
 */

import { capabilityLabel } from "./agent-layer";
import { assessAgentGrant, grantIssueSummary } from "./agent-grant-policy";

export type GovernanceItem = {
  key: "aprovacoes" | "memoria" | "whatsapp" | "privacidade" | "gaps" | "concessoes" | "propostas" | "despertar" | "escalacoes" | "auditoria" | "instancias" | "consumo";
  label: string;
  value: string;
  /** Camada que o item abre ao clicar. */
  layer: string;
  detail: { label: string; value: string }[];
};

export type GovernanceGrant = {
  organization_id: string;
  status?: string | null;
  expires_at?: string | null;
  daily_token_budget?: number | null;
  capabilities?: unknown;
};

export type GovernancePrivacy = {
  available: boolean;
  controllerName?: string | null;
  dpoName?: string | null;
  dpoEmail?: string | null;
};

export type GovernanceAudit = {
  event_type?: string | null;
  occurred_at?: string | null;
  metadata?: Record<string, unknown> | null;
};

const dateFmt = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Bahia" });

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "sem registro";
  const time = Date.parse(iso);
  return Number.isFinite(time) ? dateFmt.format(new Date(time)) : "sem registro";
}

function capabilityNames(capabilities: unknown): string[] {
  if (!Array.isArray(capabilities)) return [];
  return capabilities.filter((c): c is string => typeof c === "string").map(capabilityLabel);
}

export function buildGovernanceSummary(input: {
  organizationId: string;
  isCentral: boolean;
  grants: GovernanceGrant[];
  proposals: {
    status?: string | null; requested_at?: string | null;
    title?: string | null; action_type?: string | null;
    decided_at?: string | null; decided_by_name?: string | null;
    executed_at?: string | null;
  }[];
  audit: GovernanceAudit[];
  instances: { total: number; workspaces: string[]; scope: "central" | "workspace" };
  /** Decisões de conciliação aprovadas por humanos neste workspace. */
  reconciliationApprovals?: {
    totalItems: number;
    recent: { occurred_at?: string | null; actor_name?: string | null; label: string; items: number }[];
  };
  now?: Date;
  /** Caixinha: bastidor deste workspace (não o conjunto Central). */
  backstage?: boolean;
  /** Contagens reais dedicadas (janela de auditoria não decide número). */
  realCounts?: { pendingProposals?: number; auditTotal?: number; escalations?: number; omieCalls?: number; syncs?: number; lastWakeAt?: string | null; lastCheckAt?: string | null; centralWakeAt?: string | null; centralPending?: number };
  /** Memória Viva: contagens reais das fontes append-only do workspace. */
  memory?: { total: number; decisions: number; proposals: number; observations: number; recent: { occurred_at?: string | null; label: string }[] };
  /** WhatsApp: estado sem segredo; cliente só vê o cadeado. */
  whatsapp?: { locked: boolean; connected: boolean; piecesPresent: number; piecesTotal: number };
  /** DPO real do workspace; ausência é dita, nunca presumida. */
  privacy?: GovernancePrivacy;
}): GovernanceItem[] {
  const now = input.now ?? new Date();
  // Cliente: só concessões do próprio workspace. Central: o conjunto.
  const grants = input.isCentral && !input.backstage
    ? input.grants
    : input.grants.filter((g) => g.organization_id === input.organizationId);
  const activeGrants = grants.filter((g) => assessAgentGrant(g, now).operational);
  const irregularGrants = grants.filter((g) => g.status === "active" && !assessAgentGrant(g, now).operational);
  const irregularSummary = [...new Set(irregularGrants.map((g) => grantIssueSummary(g, now)).filter(Boolean))].join("; ");
  const capabilities = [...new Set(activeGrants.flatMap((g) => capabilityNames(g.capabilities)))];
  const nextExpiry = activeGrants
    .map((g) => g.expires_at)
    .filter((e): e is string => Boolean(e))
    .sort()[0];

  const pendingCount = input.realCounts?.pendingProposals;
  const pending = input.proposals.filter((p) => (p.status ?? "pending") === "pending");
  const oldestPending = pending.map((p) => p.requested_at).filter(Boolean).sort()[0] ?? null;

  const wakes = input.audit.filter((a) => String(a.event_type ?? "").endsWith(".wake"));
  const lastWake = wakes[0] ?? (input.realCounts?.lastWakeAt ? { occurred_at: input.realCounts.lastWakeAt, metadata: {} } : null);
  const routineChecks = input.audit.filter((a) => a.event_type === "rubi.routine.check");
  const lastCheckAt = [lastWake?.occurred_at, routineChecks[0]?.occurred_at, input.realCounts?.lastCheckAt]
    .filter((v): v is string => Boolean(v)).sort().at(-1) ?? null;
  const mem = input.memory;
  const memoria: GovernanceItem = {
    key: "memoria",
    label: "Memória Viva",
    value: mem && mem.total ? `${mem.total} registros neste workspace` : "sem registro ainda",
    layer: "Memória Viva",
    detail: mem && mem.total ? [
      { label: "Decisões registradas", value: String(mem.decisions) },
      { label: "Propostas registradas", value: String(mem.proposals) },
      { label: "Observações da Rubi", value: String(mem.observations) },
      ...mem.recent.slice(0, 5).map((r) => ({ label: fmtDate(r.occurred_at), value: r.label })),
      { label: "Escopo", value: "Só registros deste workspace; não soma a Rubi Central nem outras empresas" },
      { label: "Regra", value: "Aprendizado vira regra só com revisão humana" }
    ] : [{ label: "Memória", value: "Nenhum registro ainda neste workspace" }]
  };
  const wa = input.whatsapp;
  const whatsappItem: GovernanceItem = {
    key: "whatsapp",
    label: "Rubi no WhatsApp",
    value: !wa || wa.locked ? "🔒 em desenvolvimento" : wa.connected ? "conectado" : `em desenvolvimento · ${wa.piecesPresent}/${wa.piecesTotal} peças`,
    layer: "WhatsApp",
    detail: !wa || wa.locked
      ? [{ label: "Estado", value: "Em desenvolvimento — ainda não liberado para a sua empresa" }]
      : [
          { label: "Conexão", value: wa.connected ? "peças completas" : `${wa.piecesPresent} de ${wa.piecesTotal} peças presentes` },
          { label: "Regra", value: "Por lá a Rubi lê, responde e arquiva OFX/foto; baixa e confirmação continuam na plataforma" },
          { label: "Próximo passo", value: wa.connected ? "Homologar no QA com celular piloto e opt-in" : "Completar as peças no ambiente seguro e homologar no QA" }
        ]
  };
  const escalations = input.audit.filter((a) => String(a.event_type ?? "").includes("escalation"));
  const syncs = input.audit.filter((a) => a.event_type === "integration.omie_titles_synced");
  const omieCalls = syncs.reduce((sum, a) => {
    const calls = (a.metadata?.omieCalls as { calls?: unknown } | null)?.calls;
    return sum + (typeof calls === "number" ? calls : 0);
  }, 0);
  const decisions = input.audit.filter((a) => a.metadata?.consultedIntelligences === true).length;

  const STATUS_LABEL: Record<string, string> = {
    approved: "aprovada", rejected: "rejeitada", executed: "executada", expired: "expirada", pending: "aguardando decisão"
  };
  const decided = input.proposals
    .filter((p) => p.decided_at || ["approved", "rejected", "executed"].includes(p.status ?? ""))
    .sort((a, b) => Date.parse(b.decided_at ?? "") - Date.parse(a.decided_at ?? ""));
  const recon = input.reconciliationApprovals;
  const reconTotal = recon?.totalItems ?? 0;
  const approvalTotal = decided.length + reconTotal;
  const approvals: GovernanceItem = {
    key: "aprovacoes",
    label: "Histórico de aprovações",
    value: approvalTotal ? `${approvalTotal} registrada${approvalTotal > 1 ? "s" : ""} neste workspace` : "nenhuma ainda",
    layer: "Histórico de aprovações",
    detail: approvalTotal
      ? [
          ...(reconTotal ? [{ label: "Conciliação", value: `${reconTotal} decisão(ões) aprovada(s) por humanos neste workspace` }] : []),
          ...(recon?.recent ?? []).slice(0, 5).map((r) => ({
            label: `conciliação · ${fmtDate(r.occurred_at)}`,
            value: `${r.label} (${r.items} item(ns)) — por ${r.actor_name ?? "pessoa da equipe"}`
          })),
          ...decided.slice(0, 5).map((p) => ({
            label: `${STATUS_LABEL[p.status ?? "pending"] ?? p.status} · ${fmtDate(p.decided_at)}`,
            value: `${p.title ?? "Proposta da Rubi"} — por ${p.decided_by_name ?? "pessoa da equipe"}${p.status === "approved" && !p.executed_at ? " · aprovado, ainda não executado" : ""}`
          })),
          { label: "Regra", value: "Aprovado não executa sozinho; quem propõe não confirma" }
        ]
      : [{ label: "Histórico", value: "Nenhuma aprovação registrada ainda" }]
  };

  if (!input.isCentral) {
    // Cliente: linguagem simples e funcional, só o próprio workspace.
    // Sem bastidor, sem escalação interna, sem provedor/modelo.
    return [
      approvals,
      {
        key: "propostas",
        label: "Aguardando sua decisão",
        value: String(pendingCount ?? pending.length),
        layer: "Proposta",
        detail: [
          { label: "Aguardando você", value: String(pendingCount ?? pending.length) },
          ...(oldestPending ? [{ label: "Mais antiga desde", value: fmtDate(oldestPending) }] : []),
          { label: "Como funciona", value: "A Rubi propõe, você decide; nada acontece sem sua aprovação" }
        ]
      },
      memoria,
      {
        key: "concessoes",
        label: "O que a Rubi pode fazer aqui",
        value: activeGrants.length ? "ativo" : "em espera",
        layer: "Permissões",
        detail: [
          { label: "Escopo", value: "Só este workspace" },
          { label: "Permissões", value: capabilities.length ? capabilities.join(" · ") : "nenhuma operacional neste workspace" },
          { label: "Validade", value: nextExpiry ? `até ${fmtDate(nextExpiry)}` : "sem validade operacional registrada" },
          ...(irregularGrants.length ? [{ label: "Regularização necessária", value: `${irregularGrants.length} concessão(ões) em espera: ${irregularSummary}. Sem validade e teto diário, a Rubi não opera.` }] : [])
        ]
      },
      {
        key: "privacidade",
        label: "Privacidade e LGPD",
        value: input.privacy?.dpoEmail ? "DPO configurado" : "DPO a configurar",
        layer: "Privacidade",
        detail: [
          { label: "Escopo", value: "Só deste workspace; nunca aparece em outra empresa" },
          { label: "Controlador", value: input.privacy?.controllerName || "não configurado neste workspace" },
          { label: "Encarregado (DPO)", value: input.privacy?.dpoEmail
            ? `${input.privacy.dpoName ? `${input.privacy.dpoName} · ` : ""}${input.privacy.dpoEmail}`
            : input.privacy && !input.privacy.available
              ? "Configuração ainda indisponível neste ambiente; nenhum contato presumido"
              : "Não configurado — proprietário ou administrador cadastra em Agentes · Privacidade e LGPD" },
          { label: "Direitos do titular", value: "Acesso, correção, portabilidade e revogação de consentimento, com prazo de resposta de 15 dias" },
          { label: "Regra", value: "A Rubi propõe, você aprova; nada é apagado sozinho" }
        ]
      },
      {
        key: "despertar",
        label: "Última verificação da Rubi",
        value: lastCheckAt ? fmtDate(lastCheckAt) : "sem registro",
        layer: "Verificação",
        detail: [
          { label: "Última verificação", value: fmtDate(lastCheckAt) },
          { label: "O que ela faz", value: "Observa e propõe; você aprova antes de qualquer ação" }
        ]
      },
      whatsappItem
    ];
  }

  const gaps: { gap: string; next: string }[] = [];
  if (input.backstage && !lastWake) gaps.push({ gap: `Rubi deste workspace sem Despertar registrado${input.realCounts?.centralWakeAt ? `; Rubi Central despertou ${fmtDate(input.realCounts.centralWakeAt)}` : ""}`, next: "Conectar Decisão e depois Conversa deste workspace, com credenciais próprias no cofre" });
  if (input.backstage && (pendingCount ?? pending.length) === 0 && (input.realCounts?.centralPending ?? 0) > 0) gaps.push({ gap: `${input.realCounts?.centralPending} proposta(s) aguardando na Rubi Central, nenhuma neste workspace`, next: "Decidir as propostas na Central; workspace entra no ciclo ao conectar a inteligência" });
  if (irregularGrants.length) gaps.push({ gap: `${irregularGrants.length} concessão(ões) ativa(s) sem limite completo: ${irregularSummary}`, next: "Regularizar validade e teto diário em Agentes · Concessões; até lá ficam em espera e não executam" });
  if (!input.privacy?.dpoEmail) gaps.push({ gap: input.privacy && !input.privacy.available ? "Configuração de privacidade indisponível neste ambiente; DPO sem contato verificável" : "DPO sem contato configurado neste workspace", next: "Cadastrar controlador, nome e e-mail do DPO em Agentes · Privacidade e LGPD" });
  if (activeGrants.length && !lastWake) gaps.push({ gap: "Concessão ativa sem Despertar: instância concedida ainda sem inteligência operando", next: "Atribuir Decisão/Conversa à concessão e despertar uma vez para registrar" });
  if ((input.realCounts?.syncs ?? syncs.length) > 0 && (input.realCounts?.omieCalls ?? omieCalls) === 0) gaps.push({ gap: "Sincronizações sem consumo registrado: chamadas ao ERP não contadas nos syncs antigos", next: "Nada a refazer: syncs novos já contam; conferir no próximo sync pelo botão" });
  if (mem && mem.total === 0) gaps.push({ gap: "Memória Viva sem registro neste workspace", next: "Primeira decisão ou proposta registrada já alimenta a memória" });
  if (wa && !wa.locked && !wa.connected) gaps.push({ gap: `WhatsApp com ${wa.piecesPresent}/${wa.piecesTotal} peças da conexão`, next: "Completar as peças no ambiente seguro; cliente segue no cadeado" });
  return [
    approvals,
    memoria,
    {
      key: "concessoes",
      label: "Concessões",
      value: activeGrants.length ? `${activeGrants.length} ativa${activeGrants.length > 1 ? "s" : ""}` : "nenhuma ativa",
      layer: "Concessões",
      detail: [
        { label: "Camada", value: "Concessões" },
        { label: "Capacidades concedidas", value: capabilities.length ? capabilities.join(" · ") : "nenhuma registrada" },
        { label: "Escopo", value: input.backstage ? "Só concessões deste workspace" : "Conjunto de workspaces sob governança da Rubi Central" },
        { label: "Validade", value: nextExpiry ? `até ${fmtDate(nextExpiry)}` : "sem validade operacional registrada" },
        ...(irregularGrants.length ? [{ label: "Em espera por limite", value: `${irregularGrants.length} concessão(ões): ${irregularSummary}` }] : []),
        { label: "Regra", value: "Sem validade futura e teto diário não opera; concessão não executa sozinha; aprovado ≠ executado" }
      ]
    },
    {
      key: "propostas",
      label: "Propostas aguardando",
      value: String(pendingCount ?? pending.length),
      layer: "Proposta",
      detail: [
        { label: "Camada", value: "Proposta · Memória Viva" },
        { label: "Escopo", value: input.backstage ? "Só propostas deste workspace" : "Propostas da Rubi Central" },
        { label: "Aguardando humano", value: String(pendingCount ?? pending.length) },
        ...(oldestPending ? [{ label: "Mais antiga desde", value: fmtDate(oldestPending) }] : []),
        { label: "Regra", value: "Quem propõe não confirma" }
      ]
    },
    {
      key: "despertar",
      label: "Despertar",
      value: lastWake ? fmtDate(lastWake.occurred_at) : input.realCounts?.centralWakeAt ? "só na Central" : "sem registro",
      layer: "Auditoria",
      detail: [
        { label: "Camada", value: "Auditoria" },
        { label: "Último Despertar", value: fmtDate(lastWake?.occurred_at) },
        { label: "Origem", value: lastWake?.metadata?.origin === "cron" ? "programado" : lastWake ? "manual" : "sem registro neste workspace" },
        ...(!lastWake && input.realCounts?.centralWakeAt ? [{ label: "Rubi Central", value: `despertou ${fmtDate(input.realCounts.centralWakeAt)}` }, { label: "Próximo passo", value: "Conectar Decisão/Conversa deste workspace" }] : []),
        { label: "Última verificação de rotina", value: fmtDate(lastCheckAt) },
        { label: "Execução", value: "Observa e propõe; nada executado sozinho" }
      ]
    },
    {
      key: "escalacoes",
      label: "Escalações",
      value: String(input.realCounts?.escalations ?? escalations.length),
      layer: "Auditoria",
      detail: [
        { label: "Camada", value: "Auditoria" },
        { label: "Registradas", value: String(input.realCounts?.escalations ?? escalations.length) },
        ...(escalations[0] ? [{ label: "Última em", value: fmtDate(escalations[0].occurred_at) }] : []),
        { label: "Destino", value: "Rubi Central" }
      ]
    },
    {
      key: "auditoria",
      label: "Auditoria",
      value: `${input.realCounts?.auditTotal ?? input.audit.length} registros neste workspace`,
      layer: "Auditoria",
      detail: [
        { label: "Camada", value: "Auditoria" },
        { label: "Registros no workspace", value: String(input.realCounts?.auditTotal ?? input.audit.length) },
        { label: "Consultas à Decisão", value: String(decisions) },
        { label: "Escopo", value: "Só eventos deste workspace" },
        { label: "Fonte", value: "Registro real do workspace; nada simulado" }
      ]
    },
    {
      key: "instancias",
      label: "Instâncias",
      value: input.instances.scope === "workspace"
        ? (input.instances.total ? "Operacional" : "Em espera")
        : String(input.instances.total),
      layer: "Concessões",
      detail: [
        { label: "Camada", value: "Concessões" },
        {
          label: input.instances.scope === "workspace" ? "Neste workspace" : "Workspaces operacionais",
          value: input.instances.workspaces.length ? input.instances.workspaces.join(" · ") : "nenhum com concessão válida"
        }
      ]
    },
    {
      key: "gaps",
      label: "Gaps apontados pela Decisão",
      value: gaps.length ? `${gaps.length} gap(s)` : "nenhum gap",
      layer: "Auditoria",
      detail: gaps.length ? gaps.flatMap((g) => [{ label: "Gap", value: g.gap }, { label: "Próximo passo", value: g.next }]) : [{ label: "Decisão", value: "Mostrado confere com o registro deste workspace" }]
    },
    {
      key: "privacidade",
      label: "Privacidade e LGPD",
      value: "inventário ativo",
      layer: "Privacidade",
      detail: [
        { label: "Camada", value: "Privacidade" },
        { label: "Inventário", value: "Categorias, base legal, minimização e retenção registrados" },
        { label: "Titular", value: "Solicitações com prazo de 15 dias; eliminação governada, nunca automática" },
        { label: "Incidentes", value: "Registro com prazo de comunicação de 3 dias úteis" },
        { label: "Protocolo", value: "Regras visíveis na governança; Decisão propõe, humano aprova, auditoria registra" }
      ]
    },
    whatsappItem,
    {
      key: "consumo",
      label: "Consumo",
      value: `${input.realCounts?.omieCalls ?? omieCalls} chamadas ao ERP`,
      layer: "Auditoria",
      detail: [
        { label: "Camada", value: "Auditoria" },
        { label: "Chamadas ao ERP registradas", value: String(input.realCounts?.omieCalls ?? omieCalls) },
        { label: "Sincronizações", value: String(input.realCounts?.syncs ?? syncs.length) },
        { label: "Regra", value: "Abrir tela não chama o ERP; só o botão sincronizar" }
      ]
    }
  ];
}
