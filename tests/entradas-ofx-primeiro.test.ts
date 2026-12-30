import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const workspace = readFileSync("app/workspaces/operational-workspace.tsx", "utf8");
const omie = readFileSync("app/components/finance/omie-read-only-view.tsx", "utf8");

test("Entradas só importar OFX/documentos; Títulos Omie no topo da Conciliação", () => {
  const entradas = workspace.slice(workspace.indexOf('section === "importacoes"'), workspace.indexOf('section === "precificacao"'));
  assert.match(entradas, /<ImportacoesView/);
  assert.doesNotMatch(entradas, /<OmieReadOnlyView/);
  const mesa = workspace.slice(workspace.indexOf('id="mesa-conciliacao"'));
  assert.ok(mesa.indexOf("<OmieReadOnlyView") < mesa.indexOf("<ConciliacaoView"));
  assert.match(mesa, /placement="mesa"/);
});

test("Entradas compacta: camada de títulos aponta para a mesa, sem tabela duplicada", () => {
  assert.match(omie, /Ver títulos na mesa/);
  assert.match(omie, /Títulos e filtro ficam na mesa de conciliação/);
  assert.doesNotMatch(omie, /Títulos do mês/);
  assert.doesNotMatch(omie, /flow-steps/);
  const baixas = readFileSync("app/components/finance/baixas-view.tsx", "utf8");
  assert.match(baixas, /aria-label="Filtros de títulos"/);
});

test("Documentos reflete extratos já importados sem duplicar movimentos", () => {
  const api = readFileSync("app/api/data-intake/route.ts", "utf8");
  const panel = readFileSync("app/components/finance/data-intake-panel.tsx", "utf8");
  assert.match(api, /importedStatements/);
  assert.match(api, /financial_records/);
  assert.match(panel, /Extrato importado/);
  assert.match(panel, /sem duplicar/);
  assert.match(panel, /statementsIn\(bank, folder\)/);
});

test("mesa marca origem: banco negrito terracota, Omie caixa alta azul, legenda", () => {
  const tab = readFileSync("app/components/finance/conciliacao/tab-unmatched.tsx", "utf8");
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(tab, /tx-origin-legend/);
  assert.match(tab, /movimento do extrato importado/);
  assert.match(tab, /className="tx-bank"/);
  assert.match(tab, /className="tx-omie"/);
  assert.match(css, /\.tx-bank \{[^}]*font-weight: 700; color: #9a3412/);
  assert.match(css, /\.tx-omie \{[^}]*text-transform: uppercase; color: #1d4ed8/);
});

test("natureza e abas da mesa numa faixa compacta só", () => {
  const view = readFileSync("app/components/finance/conciliacao-view.tsx", "utf8");
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(view, /conciliar-nav-filters/);
  assert.ok(view.indexOf("conciliar-nature-filter") < view.indexOf("conciliar-tabs"));
  assert.match(css, /\.conciliar-nav-filters \{[^}]*display: flex/);
});

test("revisão humana direciona próximo passo sem escrita automática no Omie", () => {
  const tab = readFileSync("app/components/finance/conciliacao/tab-unmatched.tsx", "utf8");
  assert.match(tab, /Revisão humana — próximo passo/);
  assert.match(tab, /Indique o título manualmente/);
  assert.match(tab, /melhore a descrição na fonte Omie/);
  assert.match(tab, /nada é escrito no Omie automaticamente/);
});

test("exportar formato Omie visível no fechamento com modelo da empresa", () => {
  const baixas = readFileSync("app/components/finance/baixas-view.tsx", "utf8");
  const panel = readFileSync("app/components/finance/return-spreadsheet-panel.tsx", "utf8");
  assert.ok(baixas.indexOf("<ReturnSpreadsheetPanel") < baixas.indexOf("Painel Principal de Reconciliação"));
  assert.match(panel, /Fechamento · Exportar formato Omie/);
  assert.match(panel, /Conferir baixas: separar Pagar e Receber/);
  assert.match(panel, /Modelo Contas a Pagar/);
  assert.match(panel, /Modelo Contas a Receber/);
  assert.match(panel, /Adicionar modelo da empresa/);
});

test("Fechamento mostra exportar retorno Omie, não só upload de documentos", () => {
  const ciclo = readFileSync("app/components/finance/ciclo-mensal-view.tsx", "utf8");
  assert.match(ciclo, /<ReturnSpreadsheetPanel organizationId=\{organizationId\} \/>/);
  assert.ok(ciclo.indexOf("<ReturnSpreadsheetPanel") < ciclo.indexOf("Adicionar documentos do fechamento"));
});

test("exportação usa modelo ativo salvo do workspace por lado", () => {
  const route = readFileSync("app/api/omie/return-spreadsheet/route.ts", "utf8");
  const panel = readFileSync("app/components/finance/return-spreadsheet-panel.tsx", "utf8");
  assert.match(route, /tplQuery\.eq\("is_active", true\)/);
  assert.match(panel, /Modelo ativo do workspace \(automático\)/);
  assert.match(panel, /Modelos salvos neste workspace/);
});
