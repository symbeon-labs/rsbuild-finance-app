import { findRubiTool } from "./tool-registry";
import type { RubiExecutionPort, WritePreview } from "./port";

export interface ToolRunResult {
  summary: string;
  preview?: WritePreview;
}

export async function runRegisteredTool(
  name: string,
  args: Record<string, unknown>,
  port: RubiExecutionPort
): Promise<ToolRunResult> {
  const tool = findRubiTool(name);
  if (!tool) throw new Error("ferramenta_desconhecida");
  switch (tool.name) {
    case "resumo_pendencias_ciclo": {
      const data = await port.cycleSummary(String(args.month));
      const unclassified = data.unclassifiedTruncated ? `pelo menos ${data.unclassified}` : String(data.unclassified);
      return { summary: `Ciclo ${args.month}: ${data.pendingRecords} lançamento(s) pendente(s), ${unclassified} sem classificação, ${data.documentsPending} documento(s) do ciclo em aberto, ${data.proposalsPending} proposta(s) aguardando decisão.` };
    }
    case "listar_lancamentos_sem_classificacao": {
      const data = await port.unclassified(String(args.month), numberArg(args.limit, 20));
      const prefix = data.truncated ? "Pelo menos " : "";
      return { summary: `${prefix}${data.count} lançamento(s) de ${args.month} seguem sem classificação segura.` };
    }
    case "sugerir_classificacao_lancamentos":
      return wrapPreview(await port.previewClassification(String(args.month), numberArg(args.limit, 20)));
    case "checar_importacao_ofx": {
      const data = await port.ofxDuplicates(String(args.month));
      const partial = data.truncated ? " A leitura atingiu o limite e a contagem pode estar incompleta." : "";
      return { summary: `Importação de ${args.month}: ${data.duplicateKeys} chave(s) de deduplicação repetida(s), em ${data.duplicateRecords} lançamento(s).${partial}` };
    }
    case "status_conciliacao": {
      const data = await port.reconciliationStatus(String(args.month));
      return { summary: `Conciliação de ${args.month}: ${data.pending} pendente(s), ${data.reconciled} conciliado(s), ${data.ignored} ignorado(s).` };
    }
    case "diagnosticar_conciliacao_bancaria": {
      const data = await port.reconciliationAudit(String(args.month));
      const partialNote = data.truncated ? " A leitura atingiu o limite e as contagens podem estar parciais." : "";
      return {
        summary: `Diagnóstico da conciliação de ${args.month}: ${data.titlesConsidered} título(s) aberto(s) e ${data.movementsAvailable} lançamento(s) com saldo disponível. Sugestões título×extrato: exato=${data.exact}, agrupado=${data.grouped}, parcial=${data.partial}, ambíguo=${data.ambiguous}, provável=${data.probable}. Transferências entre contas: sugerida=${data.transfersSuggested}, ambígua=${data.transfersAmbiguous}. A aprovação continua humana.${partialNote}`
      };
    }
    case "explicar_match_conciliacao": {
      const data = await port.explainMatch(String(args.financialRecordId));
      if (!data.found) return { summary: "Não há match explicável para esse lançamento dentro da organização." };
      const evidence = data.evidence.length ? data.evidence.join(", ") : "sem evidência adicional";
      return { summary: `Match ${data.status}, confiança ${data.confidence}, sinal do valor ${data.amountSign}. Evidências: ${evidence}. A baixa continua humana.` };
    }
    case "preparar_lote_baixa":
      return wrapPreview(await port.previewSettlement(String(args.month)));
    case "listar_titulos_sem_comprovante": {
      const data = await port.titlesMissingProof(numberArg(args.limit, 20));
      if (data.truncated) return { summary: "A leitura de comprovantes atingiu o limite. Nenhuma lista foi preparada." };
      const risks = Object.entries(data.risks).map(([key, count]) => `${key}=${count}`).join(", ") || "nenhum";
      return { summary: `${data.count} título(s) em aberto sem comprovante completo. Riscos: ${risks}.` };
    }
    case "interpretar_pedido": {
      const data = await port.parseOrder(String(args.texto));
      return { summary: `Pedido interpretado: ${data.items} item(ns), ${data.boxes} caixa(s), confiança ${data.confidence}, ${data.unrecognized} linha(s) não reconhecida(s).` };
    }
    case "ocupacao_expedicao": {
      const data = await port.fleet(Number(args.totalCaixas));
      return { summary: `Expedição: ${data.totalBoxes} de ${data.capacity} caixas (${data.occupancyPercent}%). ${data.saturated ? "Ocupação acima de 85%." : "Ocupação dentro da faixa."}` };
    }
    case "auditar_chave_nfe": {
      const data = await port.nfeKey(String(args.chave));
      return { summary: data.valid ? "A chave de NF-e tem dígito verificador válido." : "A chave de NF-e não passou na validação do dígito." };
    }
    case "gerar_lista_cobranca_documentos":
      return wrapPreview(await port.previewDocuments(numberArg(args.limit, 20)));
    case "ler_acessos_auditoria": {
      const data = await port.accessSummary();
      const roles = Object.entries(data.roles).map(([key, count]) => `${key}=${count}`).join(", ") || "nenhum";
      return { summary: `Papéis na organização: ${roles}. Tipos de evento recentes considerados: ${data.recentEventTypes}.` };
    }
    default:
      throw new Error("ferramenta_desconhecida");
  }
}

function wrapPreview(preview: WritePreview): ToolRunResult {
  return { summary: preview.summary, preview };
}

function numberArg(value: unknown, fallback: number): number {
  return typeof value === "number" ? value : fallback;
}
