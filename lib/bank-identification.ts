import type { BankMetadata } from "@/lib/finance";

export type BankIdentity = {
  /** Original identifier from the source file; never discard leading zeroes. */
  institutionCode: string | null;
  /** Canonical display name when known, otherwise an explicit unresolved label. */
  institutionName: string;
  identificationStatus: "identified" | "unrecognized" | "missing";
  accountNumber: string | null;
  branchId: string | null;
  accountType: string | null;
  currency: string;
  displayAccountName: string;
};

/**
 * Catálogo canônico abrangente de instituições financeiras (COMPE / BACEN / Febraban).
 * Mapeia códigos normalizados (sem zeros à esquerda) para o nome oficial da instituição.
 * Cobre bancos comerciais, estaduais, múltiplos, bancos de investimento, cooperativas de crédito e fintechs PJ.
 */
export const BANK_REGISTRY: Record<string, string> = {
  // Bancos Tradicionais, Comerciais e Públicos
  "1": "Banco do Brasil",
  "3": "Banco da Amazônia (BASA)",
  "4": "Banco do Nordeste (BNB)",
  "10": "Credicoamo",
  "11": "Creditagro",
  "12": "Banco Inbursa",
  "14": "Natixis Brasil",
  "17": "BNY Mellon Banco",
  "18": "Banco Tricury",
  "21": "Banestes",
  "24": "Banco Bandepe",
  "25": "Banco Alfa",
  "29": "Banco Itaú Consignado",
  "33": "Santander",
  "36": "Banco BBI",
  "37": "Banpará",
  "40": "Banco Cargill",
  "41": "Banrisul",
  "47": "Banco do Estado de Sergipe (Banese)",
  "62": "Hipercard Banco Múltiplo",
  "63": "Banco Bradescard",
  "64": "Goldman Sachs do Brasil",
  "65": "Banco Andbank",
  "66": "Morgan Stanley Brasil",
  "69": "Crefisa",
  "70": "Banco de Brasília (BRB)",
  "74": "Banco J. Safra",
  "75": "Banco ABN AMRO",
  "76": "Banco KDB do Brasil",
  "77": "Banco Inter",
  "78": "Haitong Banco de Investimento",
  "79": "Banco Original do Agronegócio",
  "80": "B&T Câmbio",
  "81": "BancoSeguro",
  "82": "Banco Topázio",
  "83": "Banco da China Brasil",
  "84": "Uniprime do Brasil",
  "85": "Viacredi (Ailos)",
  "88": "Banco Randon",
  "89": "Cresol Central SC/RS",
  "91": "Unicred Central RS",
  "92": "BRK Financeira",
  "94": "Banco Finaxis",
  "95": "Travelex Banco de Câmbio",
  "96": "Banco B3",
  "97": "Credisis",
  "98": "Credialiança",
  "99": "Uniprime Central",
  "102": "XP Investimentos",
  "104": "Caixa Econômica Federal",
  "107": "Banco Bocom BBM",
  "111": "Oliveira Trust",
  "113": "Magliano",
  "114": "Cecoop Central",
  "117": "Advanced Câmbio",
  "118": "Standard Chartered Brasil",
  "119": "Western Union Brasil",
  "120": "Banco Rodobens",
  "121": "Agibank",
  "122": "Banco Bradesco BERJ",
  "124": "Banco Woori Bank do Brasil",
  "125": "Banco Genial",
  "126": "BR Partners",
  "128": "MS Bank",
  "129": "UBS Brasil",
  "130": "Caruana Financeira",
  "131": "Tullett Prebon Brasil",
  "132": "ICBC do Brasil",
  "133": "Cresol Confederação",
  "134": "BGC Liquidez",
  "136": "Unicred do Brasil",
  "138": "Get Money Câmbio",
  "139": "Intesa Sanpaolo Brasil",
  "140": "NuInvest (Easynvest)",
  "142": "Broker Brasil Câmbio",
  "143": "Treviso Câmbio",
  "144": "Bexs Banco",
  "149": "Facta Financeira",
  "157": "ICAP do Brasil",
  "159": "Casa do Crédito",
  "163": "Commerzbank Brasil",
  "169": "Banco Olé Consignado",
  "173": "BRL Trust",
  "174": "Pernambucanas Financiadora",
  "177": "Guide Investimentos",
  "180": "CM Capital Markets",
  "184": "Banco Itaú BBA",
  "188": "Ativa Investimentos",
  "189": "HS Financeira",
  "190": "Servicoop",
  "191": "Nova Futura Investimentos",
  "194": "Parmetal DTVM",
  "197": "Stone Pagamentos",
  "208": "BTG Pactual",
  "212": "Banco Original",
  "213": "Banco Arbi",
  "217": "Banco John Deere",
  "218": "Banco BS2",
  "222": "Credit Agricole Brasil",
  "224": "Banco Fibra",
  "233": "Banco Cifra",
  "237": "Bradesco",
  "241": "Banco Clássico",
  "243": "Banco Master",
  "246": "Banco ABC Brasil",
  "249": "Banco Investcred Unibanco",
  "250": "BCV Banco de Crédito e Varejo",
  "254": "Paraná Banco",
  "260": "Nubank",
  "265": "Banco Fator",
  "266": "Banco Cédula",
  "268": "Barigui Companhia Hipotecária",
  "269": "HSBC Brasil",
  "271": "IB Corretora",
  "273": "CCR de São Miguel do Oeste",
  "274": "BMP Money Plus SCD",
  "276": "Senff Financeira",
  "278": "Genial Investimentos",
  "280": "Will Bank",
  "281": "CCR Coopavel",
  "283": "RB Capital",
  "286": "CCR de Ouro",
  "290": "PagBank / PagSeguro",
  "298": "Vip's Câmbio",
  "299": "Sorocred / Afinz",
  "300": "Banco de la Nacion Argentina",
  "301": "BPP Instituição de Pagamento",
  "306": "Portocred",
  "307": "Terra Investimentos",
  "310": "Vórtx DTVM",
  "318": "Banco BMG",
  "320": "China Construction Bank (CCB Brasil)",
  "321": "Crefisa",
  "323": "Mercado Pago",
  "324": "Cartos SCD",
  "325": "Órama DTVM",
  "326": "Parati CFI",
  "329": "QI Sociedade de Crédito Direto",
  "330": "Banco Bari",
  "331": "Fram Capital",
  "332": "Acesso Soluções de Pagamento",
  "335": "Banco Digio",
  "336": "C6 Bank",
  "340": "Superdigital",
  "341": "Itaú Unibanco",
  "342": "Creditas SCD",
  "343": "FFA SCMEPP",
  "348": "Banco XP",
  "352": "Toro Investimentos",
  "354": "Necton Investimentos",
  "355": "Ótimo SCD",
  "359": "Zema Financeira",
  "362": "Cielo",
  "364": "Efí (Gerencianet)",
  "365": "Solidus Corretora",
  "366": "Banco Societe Generale Brasil",
  "367": "Vitreo DTVM",
  "368": "Banco Carrefour",
  "370": "Banco Mizuho do Brasil",
  "371": "Warren Investimentos",
  "373": "UP.P SCD",
  "374": "Realize CFI",
  "376": "Banco J.P. Morgan",
  "380": "PicPay",
  "381": "Banco Mercedes-Benz do Brasil",
  "383": "Juno (BoletoBancário)",
  "384": "Global Finanças SCD",
  "387": "Banco Toyota do Brasil",
  "389": "Banco Mercantil do Brasil",
  "390": "Banco GM",
  "393": "Banco Volkswagen",
  "394": "Banco Bradesco Financiamentos",
  "396": "Hub Pagamentos",
  "397": "Listo SCD",
  "398": "Ideal Corretora",
  "399": "HSBC / Kirton Bank",
  "401": "Iugu Instituição de Pagamento",
  "403": "Cora SCD",
  "404": "SumUp SCD",
  "406": "Accrédito SCD",
  "410": "Planner Corretora",
  "411": "Via Certa Financiadora",
  "412": "Banco Capital",
  "413": "Banco BV",
  "421": "Lar Cooperativa de Crédito",
  "422": "Banco Safra",
  "435": "Delcred SCD",
  "442": "Magnetis DTVM",
  "445": "Planet Pago SCD",
  "449": "DM Financeira",
  "450": "Fitbank Pagamentos",
  "454": "Méliuz SCD",
  "461": "Asaas Gestão Financeira",
  "464": "Banco Sumitomo Mitsui Brasileiro",
  "473": "Banco Caixa Geral - Brasil",
  "477": "Citibank N.A.",
  "479": "Banco ItaúBank",
  "487": "Deutsche Bank Brasil",
  "488": "JPMorgan Chase Bank",
  "492": "ING Bank",
  "505": "Credit Suisse Brasil",
  "509": "Celcoin",
  "536": "Neon Pagamentos",
  "600": "Banco Luso Brasileiro",
  "604": "Banco Industrial do Brasil",
  "610": "Banco VR",
  "611": "Banco Paulista",
  "612": "Banco Guanabara",
  "623": "Banco Pan",
  "626": "Banco Crefisa",
  "630": "Banco Intercap",
  "633": "Banco Rendimento",
  "634": "Banco Triângulo (Tribanco)",
  "637": "Banco Sofisa",
  "641": "Banco Alvorada",
  "643": "Banco Pine",
  "652": "Itaú Unibanco Holding",
  "653": "Banco Voiter",
  "654": "Banco Digimais",
  "655": "Banco Votorantim (BV)",
  "707": "Banco Daycoval",
  "712": "Banco Ourinvest",
  "720": "Banco RNX",
  "735": "Neon",
  "739": "Banco Cetelem",
  "741": "Banco Ribeirão Preto",
  "743": "Banco Semear",
  "745": "Citibank Brasil",
  "746": "Banco Modal",
  "747": "Rabobank",
  "748": "Sicredi",
  "751": "Scotiabank Brasil",
  "752": "Banco BNP Paribas Brasil",
  "753": "Novo Banco Continental",
  "754": "Banco Sistema",
  "755": "Bank of America Merrill Lynch",
  "756": "Sicoob (Bancoob)",
  "757": "Banco KEB Hana do Brasil"
};

/** Mapeamento de palavras-chave textuais (<ORG>, <FID> ou nome de arquivo) para códigos BACEN e nomes canônicos */
export const KNOWN_ORG_KEYWORDS: Array<{ pattern: RegExp; code: string; name: string }> = [
  { pattern: /ITAU|ITAÚ/i, code: "0341", name: "Itaú Unibanco" },
  { pattern: /SAFRA/i, code: "0422", name: "Banco Safra" },
  { pattern: /OMIE[\s._-]*CASH|OMIECASH/i, code: "0000", name: "Omie.CASH" },
  { pattern: /NUBANK|NU\s*PAGAMENTOS/i, code: "0260", name: "Nubank" },
  { pattern: /\bINTER\b|BANCO\s+INTER|INTERMEDIUM/i, code: "0077", name: "Banco Inter" },
  { pattern: /SICOOB|BANCOOB/i, code: "0756", name: "Sicoob (Bancoob)" },
  { pattern: /SICREDI/i, code: "0748", name: "Sicredi" },
  { pattern: /\bCORA\b/i, code: "0403", name: "Cora SCD" },
  { pattern: /BRADESCO/i, code: "0237", name: "Bradesco" },
  { pattern: /SANTANDER/i, code: "0033", name: "Santander" },
  { pattern: /BANCO\s+DO\s+BRASIL|\bBB\b/i, code: "0001", name: "Banco do Brasil" },
  { pattern: /CAIXA\s+ECONOMICA|CAIXA\s+ECONÔMICA|\bCEF\b|\bCAIXA\b/i, code: "0104", name: "Caixa Econômica Federal" },
  { pattern: /\bC6\b|C6\s*BANK/i, code: "0336", name: "C6 Bank" },
  { pattern: /\bBTG\b/i, code: "0208", name: "BTG Pactual" },
  { pattern: /PAGSEGURO|PAGBANK/i, code: "0290", name: "PagBank / PagSeguro" },
  { pattern: /MERCADO\s*PAGO/i, code: "0323", name: "Mercado Pago" },
  { pattern: /ASAAS/i, code: "0461", name: "Asaas Gestão Financeira" },
  { pattern: /\bSTONE\b/i, code: "0197", name: "Stone Pagamentos" },
  { pattern: /\bXP\b|XP\s*INVEST/i, code: "0102", name: "XP Investimentos" },
  { pattern: /NORDESTE|\bBNB\b/i, code: "0004", name: "Banco do Nordeste (BNB)" },
  { pattern: /BANRISUL/i, code: "0041", name: "Banrisul" },
  { pattern: /\bBRB\b|BRASILIA|BRASÍLIA/i, code: "0070", name: "Banco de Brasília (BRB)" },
  { pattern: /UNICRED/i, code: "0136", name: "Unicred do Brasil" },
  { pattern: /CRESOL/i, code: "0133", name: "Cresol Confederação" },
  { pattern: /VIACREDI|AILOS/i, code: "0085", name: "Viacredi (Ailos)" },
  { pattern: /GERENCIANET|\bEFI\b|\bEFÍ\b/i, code: "0364", name: "Efí (Gerencianet)" },
  { pattern: /\bNEON\b/i, code: "0536", name: "Neon Pagamentos" },
  { pattern: /PICPAY/i, code: "0380", name: "PicPay" },
  { pattern: /ORIGINAL/i, code: "0212", name: "Banco Original" },
  { pattern: /\bBS2\b/i, code: "0218", name: "Banco BS2" },
  { pattern: /DAYCOVAL/i, code: "0707", name: "Banco Daycoval" },
  { pattern: /SOFISA/i, code: "0637", name: "Banco Sofisa" },
  { pattern: /RENDIMENTO/i, code: "0633", name: "Banco Rendimento" },
  { pattern: /BANCO\s*PAN|\bPAN\b/i, code: "0623", name: "Banco Pan" },
  { pattern: /\bBMG\b/i, code: "0318", name: "Banco BMG" },
  { pattern: /AGIBANK/i, code: "0121", name: "Agibank" },
  { pattern: /GENIAL/i, code: "0125", name: "Banco Genial" },
  { pattern: /ABC\s*BRASIL/i, code: "0246", name: "Banco ABC Brasil" },
  { pattern: /VOTORANTIM|\bBV\b/i, code: "0655", name: "Banco Votorantim (BV)" },
  { pattern: /CITIBANK/i, code: "0745", name: "Citibank Brasil" },
  { pattern: /FITBANK/i, code: "0450", name: "Fitbank Pagamentos" },
  { pattern: /CELCOIN/i, code: "0509", name: "Celcoin" },
  { pattern: /BANESTES/i, code: "0021", name: "Banestes" },
  { pattern: /BANESE/i, code: "0047", name: "Banco do Estado de Sergipe (Banese)" },
  { pattern: /IUGU/i, code: "0401", name: "Iugu" },
  { pattern: /SUPERDIGITAL/i, code: "0340", name: "Superdigital" },
  { pattern: /WILL\s*BANK/i, code: "0280", name: "Will Bank" },
  { pattern: /CREDITAS/i, code: "0342", name: "Creditas SCD" },
  { pattern: /TORO\s*INVEST/i, code: "0352", name: "Toro Investimentos" },
  { pattern: /WARREN/i, code: "0371", name: "Warren Investimentos" },
  { pattern: /ORAMA|ÓRAMA/i, code: "0325", name: "Órama DTVM" },
  { pattern: /\bMODAL\b|BANCO\s*MODAL/i, code: "0746", name: "Banco Modal" },
  { pattern: /DIGIO/i, code: "0335", name: "Banco Digio" },
  { pattern: /SUMUP/i, code: "0404", name: "SumUp SCD" },
  { pattern: /MELIUZ|MÉLIUZ/i, code: "0454", name: "Méliuz SCD" },
  { pattern: /JUNO|BOLETOBANCARIO/i, code: "0383", name: "Juno" },
  { pattern: /CIELO/i, code: "0362", name: "Cielo" },
  { pattern: /BANCO\s*MASTER|\bMASTER\b/i, code: "0243", name: "Banco Master" },
  { pattern: /CREFISA/i, code: "0069", name: "Crefisa" },
  { pattern: /\bPINE\b/i, code: "0643", name: "Banco Pine" },
  { pattern: /BANCO\s*FIBRA|\bFIBRA\b/i, code: "0224", name: "Banco Fibra" },
  { pattern: /UNIPRIME/i, code: "0099", name: "Uniprime Central" },
  { pattern: /\bBASA\b|AMAZONIA|AMAZÔNIA/i, code: "0003", name: "Banco da Amazônia (BASA)" },
  { pattern: /BANPARA|BANPARÁ/i, code: "0037", name: "Banpará" }
];

function normalizeInstitutionCode(value: string | null): string | null {
  if (!value) return null;
  // Normalize for lookup only; retain the original value in the returned identity.
  return value.replace(/^0+(?=\d)/, "");
}

const GENERIC_BANK_LABELS = new Set([
  "instituicao bancaria",
  "instituicao nao identificada",
  "importacao financeira",
  "importacao ofx",
  "importacao csv",
  "banco",
  "ofx",
  "csv"
]);

function isGenericBankLabel(name?: string | null): boolean {
  if (!name) return true;
  const clean = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  return !clean || GENERIC_BANK_LABELS.has(clean);
}

/** Resolve a bank without rejecting unknown identifiers or fabricating institution names. */
export function resolveBankIdentity(metadata: BankMetadata): BankIdentity {
  const rawCode = metadata.bankId?.trim() || null;
  const normalizedCode = normalizeInstitutionCode(rawCode);
  const registeredName = normalizedCode ? BANK_REGISTRY[normalizedCode] : undefined;

  // Fallback por nome caso código numérico não esteja presente ou não esteja no catálogo
  const keywordMatch = !registeredName && metadata.bankName
    ? KNOWN_ORG_KEYWORDS.find((k) => k.pattern.test(metadata.bankName!))
    : undefined;

  const customExplicitName = !registeredName && !keywordMatch && !isGenericBankLabel(metadata.bankName)
    ? metadata.bankName!.trim()
    : undefined;

  const institutionName = registeredName
    ?? keywordMatch?.name
    ?? customExplicitName
    ?? (rawCode ? `Instituição não catalogada (código ${rawCode})` : "Instituição não identificada");
  const resolvedCode = rawCode || (keywordMatch && keywordMatch.code !== "0000" ? keywordMatch.code : null);
  const accountNumber = metadata.accountId?.trim() || null;

  return {
    institutionCode: resolvedCode,
    institutionName,
    identificationStatus: (registeredName || keywordMatch || customExplicitName) ? "identified" : resolvedCode ? "unrecognized" : "missing",
    accountNumber,
    branchId: metadata.branchId?.trim() || null,
    accountType: metadata.accountType?.trim().toUpperCase() || null,
    currency: "BRL",
    displayAccountName: accountNumber ? `${institutionName} · Conta ${accountNumber}` : institutionName
  };
}

/** Always produce a persistable origin identity; never infer an unknown bank. */
export function resolveImportSourceIdentity(metadata: BankMetadata | undefined, filename: string): BankIdentity {
  if (metadata) return resolveBankIdentity(metadata);
  const isOfx = filename.toLowerCase().endsWith(".ofx");
  const institutionName = isOfx ? "OFX — instituição não identificada" : "Importação CSV";
  return {
    institutionCode: null,
    institutionName,
    identificationStatus: "missing",
    accountNumber: null,
    branchId: null,
    accountType: null,
    currency: "BRL",
    displayAccountName: institutionName
  };
}
