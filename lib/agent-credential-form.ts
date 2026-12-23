export type AgentCredentialProvider = "groq" | "gemini" | "openrouter" | "jev";

export const AGENT_CREDENTIAL_DEFAULT_MODELS: Record<AgentCredentialProvider, string> = {
  groq: "openai/gpt-oss-120b",
  gemini: "gemini-2.5-flash",
  openrouter: "meta-llama/llama-3.3-70b-instruct:free",
  jev: "jev-1.14.0"
};

const KNOWN_DEFAULT_MODELS = new Set(Object.values(AGENT_CREDENTIAL_DEFAULT_MODELS));

/**
 * Trocar de provedor restaura o modelo padrão do novo provedor quando o campo
 * ainda contém um padrão conhecido (ex.: Jev -> Groq volta para
 * openai/gpt-oss-120b). Edição manual fora dos padrões é preservada.
 */
export function nextCredentialModel(input: {
  currentProvider: string;
  nextProvider: string;
  currentModel: string;
}): string {
  const nextDefault = AGENT_CREDENTIAL_DEFAULT_MODELS[input.nextProvider as AgentCredentialProvider];
  if (!nextDefault) return input.currentModel;

  const currentModel = input.currentModel.trim();
  if (!currentModel || KNOWN_DEFAULT_MODELS.has(currentModel)) return nextDefault;
  return input.currentModel;
}

function safeErrorCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim();
  return /^[a-z0-9][a-z0-9_:\-.]{0,79}$/i.test(code) ? code : null;
}

/**
 * Aviso honesto do cadastro de credencial: distingue payload inválido (nada
 * salvo), teste recusado (salvo com erro) e falha ao gravar. Só códigos de
 * erro da API entram no texto — nunca a chave.
 */
export function credentialSaveNotice(status: number, payload: unknown): string {
  const json = payload && typeof payload === "object"
    ? payload as Record<string, unknown>
    : {};
  const credential = json.credential && typeof json.credential === "object"
    ? json.credential as Record<string, unknown>
    : null;
  const error = safeErrorCode(json.error);
  const detail = safeErrorCode(json.detail) ?? safeErrorCode(credential?.lastError);

  if (status >= 200 && status < 300 && json.verified === true) {
    return "Credencial da Rubi salva e verificada no cofre da organização.";
  }

  if (status === 422 || json.verified === false) {
    return `Credencial salva, mas o teste foi recusado${detail ? `: ${detail}` : ""}. Confira a chave e o modelo.`;
  }

  if (status === 400 || error === "invalid_credential_payload") {
    const expectedModel = typeof json.expectedModel === "string" && /^[a-z0-9][a-z0-9_:\-.\/]{0,119}$/i.test(json.expectedModel)
      ? json.expectedModel
      : null;
    return `Não salvou: dados inválidos${detail ? ` (${detail})` : error ? ` (${error})` : ""}.${expectedModel ? ` Modelo esperado: ${expectedModel}.` : " Confira organização, provedor, modelo e chave."}`;
  }

  if (status === 401 || status === 403) {
    return `Não salvou: acesso recusado${error ? ` (${error})` : ""}.`;
  }

  if (status === 429) {
    return `Não salvou: limite de tentativas atingido${error ? ` (${error})` : ""}. Aguarde e tente de novo.`;
  }

  return `Não salvou: falha ao gravar a credencial${error ? ` (${error})` : ` (HTTP ${status})`}.`;
}

/**
 * Proteção de servidor contra o erro Jev -> Groq: se o modelo é o padrão
 * conhecido de outro provedor, a combinação é recusada antes do teste e nada
 * é salvo. Modelo manual fora dos padrões continua permitido.
 */
export function credentialModelProviderMismatch(
  provider: string,
  model: string
): { expectedModel: string; receivedModel: string } | null {
  const expectedModel = AGENT_CREDENTIAL_DEFAULT_MODELS[provider as AgentCredentialProvider];
  if (!expectedModel) return null;
  const receivedModel = model.trim();
  if (!receivedModel || receivedModel === expectedModel) return null;
  if (!KNOWN_DEFAULT_MODELS.has(receivedModel)) return null;
  return { expectedModel, receivedModel };
}
