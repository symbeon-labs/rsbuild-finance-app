import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { summarizeProjectHeader } from "../lib/project-header";

const description =
  "Escopo contratado: somente Ciclo 01, entregue 21/21 v1.0.0. Valor contratado R$ 3.000,00; já pagos R$ 2.000,00; saldo R$ 1.000,00. Sprints e ciclos seguintes registrados neste projeto são proposta de próximo ciclo, não contratados, preservados como histórico e planejamento. Estado técnico de referência: fluxo principal operando, exportação homologada como operador com ressalva de destino e matriz 38 Passou · 21 Parcial · 9 Bloqueado · 4 Não executado; homologação completa NÃO.";

test("cabeçalho vira chips de escopo, valores e proposta", () => {
  const summary = summarizeProjectHeader({
    description,
    status: "completed",
    budgetMinor: 300000,
    currency: "BRL",
    sprintTitles: [
      "Ciclo 01 · Fundação",
      "Proposta não contratada · Sprint 05",
      "Proposta não contratada · Sprint 06",
      "Proposta não contratada · Sprint 07",
      "Proposta não contratada · Sprint 08"
    ]
  });

  assert.deepEqual(
    summary.chips.map((chip) => `${chip.label}: ${chip.value}`),
    [
      "Escopo contratado: Ciclo 01 · entregue 21/21 v1.0.0",
      "Contratado: R$ 3.000,00",
      "Pago: R$ 2.000,00",
      "Saldo: R$ 1.000,00",
      "Próximo ciclo: Proposta não contratada · 4 sprints"
    ]
  );
  assert.match(summary.technicalState ?? "", /matriz 38 Passou/);
  assert.equal(summary.details, description);
});

test("projeto genérico usa status e orçamento sem inventar pagamento", () => {
  const summary = summarizeProjectHeader({
    description: "Projeto em execução.",
    status: "active",
    budgetMinor: 450000,
    currency: "BRL",
    sprintTitles: ["Sprint 01"]
  });

  assert.deepEqual(
    summary.chips.map((chip) => `${chip.label}: ${chip.value}`),
    ["Status: Em andamento", "Contratado: R$ 4.500,00"]
  );
  assert.equal(summary.technicalState, null);
});

test("tela não despeja descrição corrida nem fixa Ciclo 01 no cabeçalho", () => {
  const view = readFileSync("app/components/projects/project-portfolio-view.tsx", "utf8");
  const header = readFileSync("app/components/projects/portfolio/project-header.tsx", "utf8");

  assert.match(view, /<ProjectHeaderSummary project=\{selectedProject\} \/>/);
  assert.doesNotMatch(view, /ESTEIRA DE SPRINTS DO CICLO 01/);
  assert.doesNotMatch(view, /\{selectedProject\.description\}/);
  assert.match(header, /aria-label="Resumo do projeto"/);
  assert.match(header, /<details>/);
  assert.match(header, /Estado técnico e detalhes/);
});
