/**
 * Conversa da Rubi mãe: redige o resumo curto da proposta a partir da ação
 * candidata + contagens anonimizadas. Nunca decide, nunca executa, nunca
 * bloqueia a proposta — qualquer falha volta ao resumo determinístico.
 * Provedor/modelo nunca aparecem no texto nem na resposta ao cliente.
 */
import { generateProviderTurn, type ProviderSpec } from "./providers";
import { JEV_GOVERNANCE_ACTION_LABEL, type DeterministicGovernanceSummary, type JevGovernanceProposal } from "./jev-governance";
import { deterministicGovernanceAction } from "./jev-governance";

const FORBIDDEN = /\b(groq|jev|gemini|openrouter|llm|gpt|modelo|provedor|api[_ -]?key|token)\b|https?:\/\/|@|R\$|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i;

/**
 * Números do texto redigido conferidos deterministicamente contra os fatos
 * (lote 5): todo número em algarismos precisa existir nos fatos — número
 * puro alterado/inventado reprova a redação inteira e volta o fallback.
 * Formatos aceitos: inteiro, milhar com ponto, decimal com vírgula, %.
 */
export function conversationNumbersMatchFacts(text: string, facts: unknown): boolean {
  const allowed = new Set<number>();
  const collect = (value: unknown) => {
    if (typeof value === "number" && Number.isFinite(value)) {
      allowed.add(value);
      allowed.add(Math.round(value));
      if (value > 0 && value < 1) allowed.add(Math.round(value * 100));
    } else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === "object") Object.values(value).forEach(collect);
  };
  collect(facts);
  const found = text.match(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/g) ?? [];
  return found.every((token) => {
    const parsed = Number(token.replace(/\./g, "").replace(",", "."));
    return Number.isFinite(parsed) && allowed.has(parsed);
  });
}

export function sanitizeConversationSummary(text: string | null | undefined): string | null {
  if (!text) return null;
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length < 30 || clean.length > 420) return null;
  if (FORBIDDEN.test(clean)) return null;
  return clean;
}

export async function redactMotherProposalSummary(input: {
  /** Só a credencial verificada de Conversa da mãe; outro provedor não entra. */
  spec: ProviderSpec | null;
  candidate: JevGovernanceProposal;
  deterministic: DeterministicGovernanceSummary;
  fallback: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<{ summary: string; redactedByConversation: boolean }> {
  const fallback = { summary: input.fallback, redactedByConversation: false };
  if (!input.spec || input.spec.provider !== "groq") return fallback;

  const deterministicAction = deterministicGovernanceAction(input.deterministic);
  const facts = {
    acao_candidata: JEV_GOVERNANCE_ACTION_LABEL[input.candidate.action],
    confianca_pct: Math.round(input.candidate.confidence * 100),
    confianca_baixa: input.candidate.lowConfidence,
    prioridade: input.candidate.priority,
    risco: input.candidate.governanceRisk,
    acao_obvia_pelo_fato: JEV_GOVERNANCE_ACTION_LABEL[deterministicAction],
    diverge_do_fato: deterministicAction !== input.candidate.action,
    contagens: input.deterministic
  };

  try {
    const turn = await generateProviderTurn({
      spec: input.spec,
      system:
        "Você redige, em português brasileiro, um resumo curto (2 a 3 frases, até 380 caracteres) de uma proposta de revisão de governança para a pessoa decidir. Use somente os fatos JSON recebidos: ação, confiança e contagens. Não invente números, não cite nomes de empresas/pessoas, não cite tecnologia, provedor ou modelo, não prometa execução. Se a confiança for baixa, diga que é uma proposta de revisão para a pessoa decidir. Se divergir do fato, avise. Termine deixando claro que aprovar não executa ação externa. Responda só o resumo, sem título.",
      turns: [{ role: "user", text: JSON.stringify(facts) }],
      tools: [],
      signal: input.signal ?? AbortSignal.timeout(12_000),
      fetchImpl: input.fetchImpl,
      maxOutputTokens: 220
    });
    const clean = sanitizeConversationSummary(turn?.text);
    if (!clean || !conversationNumbersMatchFacts(clean, facts)) return fallback;
    return { summary: clean, redactedByConversation: true };
  } catch {
    return fallback;
  }
}
