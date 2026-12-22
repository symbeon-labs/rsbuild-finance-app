import { classifyMovementNature } from "./movement-nature";

/**
 * Amarração conceitual da administradora de cartão (SafraPay, Rede...).
 *
 * Administradora NÃO é conta corrente: não tem agência/conta nem extrato
 * próprio para cruzar. O par dela é o RESUMO DE VENDAS que cai no extrato
 * da conta bancária de destino, mais a TARIFA da operação. Por isso o
 * vínculo nasce do movimento (resumo/tarifa identificados na descrição) e
 * aponta para a conta Omie de natureza administradora (tipo AC) — nunca
 * para uma conta corrente fictícia criada para "fechar" o cruzamento.
 *
 * Caixinha (CX), adiantamento (AD) e crediário (CN) seguem a mesma regra
 * pelo outro lado: sem par bancário POR NATUREZA. Ausência de agência/conta
 * nelas não é divergência nem pendência de cadastro.
 */

export type CardAdministrator = {
  /** Identidade estável da administradora, independente do extrato. */
  id: string;
  name: string;
  /**
   * Código da instituição como aparece no cadastro Omie/bank_fee_schedules
   * (ex.: SafraPay 886). Null quando não há código conhecido — nunca inventar.
   */
  institutionCode: string | null;
  /** Como o movimento foi amarrado: resumo de vendas ou tarifa da operação. */
  via: "resumo_vendas" | "tarifa";
};

type AdministratorRule = {
  id: string;
  name: string;
  institutionCode: string | null;
  /** Token da administradora na descrição normalizada. */
  token: RegExp;
};

/**
 * Só administradoras com evidência no extrato/cadastro real. Rede aparece
 * sem código: o código dela no Omie ainda não foi confirmado, e código
 * chutado amarraria o movimento na conta errada.
 */
const ADMINISTRATORS: AdministratorRule[] = [
  { id: "safrapay", name: "SafraPay", institutionCode: "886", token: /\bSAFRAPAY\b/ },
  { id: "rede", name: "Rede", institutionCode: null, token: /\bREDE\b/ }
];

function normalize(description: string): string {
  return (description ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Identifica a administradora de um movimento de extrato.
 *
 * Só resumo de vendas e tarifa amarram: "PIX RECEBIDO SAFRAPAY ..." é PIX
 * de cliente (casa título a título) e retorna null, mesmo citando a
 * administradora. Tarifa de conta do Banco Safra (sem SAFRAPAY) também
 * não é administradora.
 */
export function identifyCardAdministrator(
  description: string | null | undefined
): CardAdministrator | null {
  const text = description ?? "";
  const nature = classifyMovementNature(text);
  if (nature !== "resumo_cartao" && nature !== "tarifa_bancaria") return null;
  const d = normalize(text);
  const rule = ADMINISTRATORS.find((item) => item.token.test(d));
  if (!rule) return null;
  return {
    id: rule.id,
    name: rule.name,
    institutionCode: rule.institutionCode,
    via: nature === "resumo_cartao" ? "resumo_vendas" : "tarifa"
  };
}

/** Administradora conhecida pelo código do cadastro Omie (tipo AC). */
export function cardAdministratorByInstitutionCode(
  institutionCode: string | null | undefined
): Omit<CardAdministrator, "via"> | null {
  const code = (institutionCode ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (!code) return null;
  const rule = ADMINISTRATORS.find(
    (item) => item.institutionCode != null && item.institutionCode === code
  );
  return rule ? { id: rule.id, name: rule.name, institutionCode: rule.institutionCode } : null;
}

/** Administradora citada na descrição de uma conta Omie tipo AC. */
export function cardAdministratorFromAccount(input: {
  description: string;
  bankCode?: string | null;
}): Omit<CardAdministrator, "via"> | null {
  const byCode = cardAdministratorByInstitutionCode(input.bankCode);
  if (byCode) return byCode;
  const d = normalize(input.description);
  const rule = ADMINISTRATORS.find((item) => item.token.test(d));
  return rule ? { id: rule.id, name: rule.name, institutionCode: rule.institutionCode } : null;
}

export type OmieAccountNatureLike =
  | "bank"
  | "card_admin"
  | "cashbox"
  | "advance"
  | "credit_book"
  | "other_financial";

export type AccountNatureBinding = {
  nature: OmieAccountNatureLike;
  /**
   * Como a conta se amarra na conciliação:
   * - extrato_bancario: par é o extrato da conta (agência/conta);
   * - resumo_administradora: par é o resumo de vendas + tarifa no extrato
   *   da conta de destino;
   * - sem_par_bancario: não existe par bancário por natureza.
   */
  binding: "extrato_bancario" | "resumo_administradora" | "sem_par_bancario";
  /** Esperar agência/conta e cruzamento bancário desta conta? */
  bankPairExpected: boolean;
  /** Frase curta para a tela: por que ela está (ou não) no cruzamento. */
  reason: string;
  /** Evidência que confere esta natureza, quando houver. */
  nextEvidence: string;
};

const BINDINGS: Record<OmieAccountNatureLike, Omit<AccountNatureBinding, "nature">> = {
  bank: {
    binding: "extrato_bancario",
    bankPairExpected: true,
    reason: "Conciliável por extrato bancário.",
    nextEvidence: "Extrato OFX da conta"
  },
  card_admin: {
    binding: "resumo_administradora",
    bankPairExpected: false,
    reason: "Conciliação por resumo de vendas e tarifa, não por agência/conta.",
    nextEvidence: "Resumo de vendas/liquidação da administradora"
  },
  cashbox: {
    binding: "sem_par_bancario",
    bankPairExpected: false,
    reason: "Sem par bancário por natureza — caixinha não tem extrato.",
    nextEvidence: "Movimentação interna da caixinha"
  },
  advance: {
    binding: "sem_par_bancario",
    bankPairExpected: false,
    reason: "Sem par bancário por natureza — adiantamento se confere pelo título.",
    nextEvidence: "Título vinculado ao adiantamento"
  },
  credit_book: {
    binding: "sem_par_bancario",
    bankPairExpected: false,
    reason: "Sem par bancário por natureza — crediário se confere pelo título.",
    nextEvidence: "Título do crediário"
  },
  other_financial: {
    binding: "sem_par_bancario",
    bankPairExpected: false,
    reason: "Conta financeira fora do grupo bancário principal.",
    nextEvidence: "Documento da conta financeira"
  }
};

export function accountNatureBinding(nature: OmieAccountNatureLike): AccountNatureBinding {
  return { nature, ...BINDINGS[nature] };
}

export type AdministratorAccountLike = {
  code: number;
  description: string;
  bankCode?: string | null;
  nature: OmieAccountNatureLike;
  inactive?: boolean;
};

export type AdministratorBinding =
  | { state: "vinculada"; accountCode: number; accountDescription: string; label: string }
  | { state: "sem_cadastro"; label: string }
  | { state: "ambigua"; accountCodes: number[]; label: string };

/**
 * Amarra a administradora do movimento à conta Omie dela.
 *
 * Só conta ativa de natureza administradora (AC) pode receber o vínculo —
 * conta corrente, caixinha ou adiantamento com nome parecido NUNCA viram
 * par, porque isso inventaria um cruzamento que não existe. Mais de uma
 * candidata é ambiguidade para o operador resolver no cadastro, não
 * escolha silenciosa do sistema.
 */
export function bindAdministratorToOmieAccount(
  administrator: Pick<CardAdministrator, "id" | "name" | "institutionCode">,
  accounts: AdministratorAccountLike[]
): AdministratorBinding {
  const candidates = accounts.filter((account) => {
    if (account.nature !== "card_admin" || account.inactive) return false;
    const identified = cardAdministratorFromAccount(account);
    return identified?.id === administrator.id;
  });
  if (candidates.length === 0) {
    return {
      state: "sem_cadastro",
      label: `${administrator.name}: sem conta administradora (AC) no Omie — cadastrar por natureza, não como conta corrente`
    };
  }
  if (candidates.length > 1) {
    return {
      state: "ambigua",
      accountCodes: candidates.map((account) => account.code),
      label: `${administrator.name}: ${candidates.length} contas administradoras no Omie — vínculo ambíguo, revisar cadastro`
    };
  }
  const [account] = candidates;
  return {
    state: "vinculada",
    accountCode: account.code,
    accountDescription: account.description,
    label: `${administrator.name} → conta administradora Omie ${account.code} (${account.description})`
  };
}
