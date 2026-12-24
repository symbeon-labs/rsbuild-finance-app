import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

test("Entradas responde o próximo passo com primário claro para a mesa", () => {
  const view = read("app/components/finance/omie-read-only-view.tsx");
  assert.match(view, /Próximo passo/);
  assert.match(view, /Conciliar agora — ir para a mesa/);
  assert.match(view, /readyToReconcile/);
  // Passo faltante acionável, sem esconder sincronizar/importar.
  assert.match(view, /Sincronizar títulos do Omie/);
  assert.match(view, /Importar extrato bancário/);
  assert.match(view, /Sincronizar alterações/);
  assert.match(view, /Sincronização completa/);
  assert.match(view, /Histórico de baixas/);
  // Prontidão honesta: registro local persistido + títulos + extrato.
  // Abrir a tela não chama a Omie; estado é o último sync registrado.
  assert.match(view, /Registro local com/);
  assert.match(view, /Última sincronização/);
  assert.doesNotMatch(view, /Sem conexão|Percepção indisponível/);
  assert.match(view, /títulos persistidos/);
  assert.match(view, /Extrato importado/);
  assert.match(view, /bankMovementsCount/);
});

test("passos do fluxo são chips-botão com ícone e estado, não texto solto", () => {
  const view = read("app/components/finance/omie-read-only-view.tsx");
  assert.match(view, /FlowStepChip/);
  assert.match(view, /aria-current=\{state === "current" \? "step" : undefined\}/);
  for (const icon of ["integration", "refresh", "import", "reconciliation"]) {
    assert.match(view, new RegExp(`icon="${icon}"`));
  }
  assert.doesNotMatch(view, /<span><strong>1 · Percepção<\/strong>/);
  assert.doesNotMatch(view, /<a href="#extrato-bancario"><strong>3 · Extrato<\/strong>/);

  const css = read("app/globals.css");
  assert.match(css, /\.flow-step \{[^}]*min-height: 56px/);
  assert.match(css, /\.flow-step:focus-visible/);
  assert.match(css, /\.flow-step--current/);
  assert.match(css, /\.flow-step--done/);
});

test("ação secundária e disclosure têm affordance, toque e foco", () => {
  const css = read("app/globals.css");
  assert.match(css, /\.text-button \{[^}]*min-height: 44px/);
  assert.match(css, /\.text-button \{[^}]*border: 1px solid/);
  assert.match(css, /\.text-button:focus-visible/);
  assert.match(css, /\.text-button:disabled/);
  assert.match(css, /\.primary-button, \.secondary-button \{[^}]*min-height: 44px/);
  assert.match(css, /\.disclosure-summary \{[^}]*min-height: 44px/);
  assert.match(css, /\.disclosure-summary:focus-visible/);

  const workspace = read("app/workspaces/operational-workspace.tsx");
  assert.match(workspace, /bankMovementsCount=\{records\.length\}/);
  assert.match(workspace, /onOpenReconciliation=\{\(\) => navigateTo\("conciliacao"\)\}/);
  assert.match(workspace, /className="disclosure-summary">Lote/);
});

test("desabilitado claro ganha motivo nas telas principais tocadas", () => {
  const view = read("app/components/finance/omie-read-only-view.tsx");
  assert.match(view, /Disponível quando as credenciais Omie estiverem configuradas/);
  const exportMenu = read("app/components/finance/export-menu.tsx");
  assert.match(exportMenu, /Sem registros para exportar neste recorte/);
  assert.match(exportMenu, /aria-expanded=\{isOpen\}/);
  const table = read("app/components/ui/data-table.tsx");
  assert.match(table, /Você já está na primeira página/);
  assert.match(table, /Você já está na última página/);
});

test("Conciliar cai direto na mesa Pendentes com CTA único", () => {
  const hook = read("app/components/finance/conciliacao/use-conciliacao.ts");
  assert.match(hook, /useState<[^>]+>\("unmatched"\)/);
  const view = read("app/components/finance/conciliacao-view.tsx");
  assert.match(view, /Conciliar agora/);
  assert.match(view, /Conciliar = casar o extrato com o título e baixar/);
  const workspace = read("app/workspaces/operational-workspace.tsx");
  // Lote não fica acima do título/mesa na tela Conciliar.
  assert.ok(workspace.indexOf('id="mesa-conciliacao"') < workspace.lastIndexOf("Lote — selecionar movimentações"));
});

test("contadores com fonte única e unidade honesta", () => {
  const tab = read("app/components/finance/conciliacao/tab-unmatched.tsx");
  assert.match(tab, /titleCandidatesByBankId\.keys\(\), \.\.\.suggestionsByBankId\.keys\(\)/);
  assert.match(tab, /movimentos pendentes/);
  const view = read("app/components/finance/conciliacao-view.tsx");
  assert.match(view, /Com sugestão/);
  assert.match(view, /Prontos · baixar/); assert.match(view, /Exatos · conferir/);
  assert.match(view, /Entre contas/);
  assert.match(view, /Pendentes \(\{unmatchedBank\.length\}\)/);
  // Aviso de CSV some quando já há títulos sincronizados.
  assert.match(view, /omieRecords\.length === 0 && \(ctx\.titles\?\.length \?\? 0\) === 0/);
  const baixas = read("app/components/finance/baixas-view.tsx");
  assert.match(baixas, /Prontos p\/ baixa \(títulos casados\)/);
  assert.match(baixas, /contagem de títulos, não de movimentos/);
  const lote = read("app/components/finance/operacoes-lote-view.tsx");
  assert.match(lote, /Pendentes \(período\)/);
});

test("parcial não é verde, desabilitado explica e linha sem título tem saída", () => {
  const tab = read("app/components/finance/conciliacao/tab-unmatched.tsx");
  assert.match(tab, /Nenhum item exato pronto para baixar agora/);
  assert.match(tab, /Baixar parcial · conferir/);
  assert.match(tab, /Buscar título manualmente/);
  assert.match(tab, /Baixar vinculado/);
  assert.match(tab, /O valor deste movimento não cabe no saldo atual do título/);
  assert.match(tab, /Escolha uma justificativa para liberar o Confirmar/);
  const baixas = read("app/components/finance/baixas-view.tsx");
  assert.match(baixas, /restritos à Diretoria \(Owner ou Admin\)/);
  assert.match(baixas, /case na mesa Pendentes primeiro/);
});

test("chips de natureza filtram e sidebar recolhida é rail de ícones do protótipo", () => {
  const view = read("app/components/finance/conciliacao-view.tsx");
  assert.match(view, /conciliar-nature-filter/);
  assert.match(view, /setNatureFilter/);
  assert.match(view, /aria-pressed=\{ctx\.natureFilter === item\.nature\}/);
  const hook = read("app/components/finance/conciliacao/use-conciliacao.ts");
  assert.match(hook, /classifyMovementNature\(record\.description\) !== natureFilter/);
  const css = read("app/globals.css");
  assert.match(css, /sidebar-collapsed:not\(:hover\):not\(:has\(:focus-visible\)\) \.sidebar-label-text \{[^}]*opacity: 0/);
  const entradas = read("app/components/finance/omie-read-only-view.tsx");
  assert.match(entradas, /Outras sincronizações \(casos específicos\)/);
  assert.match(entradas, /No dia a dia, use/);
});

test("Central: palco grafite sóbrio, texto creme AA e anéis HUD finos", () => {
  const stage = read("app/components/ai/rubi-command-center.tsx");
  assert.doesNotMatch(stage, /className="card rubi-command-center"/);
  assert.match(stage, /rubi-hud-rings/);
  assert.doesNotMatch(stage, /GEM_COLORS/);
  assert.doesNotMatch(stage, /rubi-platform/); // plataforma deslocava o centro; sombra no plano fica na presença
  assert.match(stage, /rubi-node-btn/);
  const css = read("app/globals.css");
  assert.match(css, /\.rubi-command-center\.rubi-command-center \{[^}]*background: #121013/);
  assert.match(read("app/components/ai/assistant-motion.css"), /\.rubi-node-btn \{[^}]*color: #ece1cf/);
  assert.doesNotMatch(css, /rubi-orbit-module|palco escuro vinho/);
});

test("Central HUD: nos profissionais com icone, tooltip, conexao acende e Rubi reage", () => {
  const stage = read("app/components/ai/rubi-command-center.tsx");
  assert.match(stage, /RsbuildIcon name=\{mod\.icon/);
  assert.match(stage, /rubi-node-tip" role="tooltip"/);
  assert.match(stage, /aria-label=\{mod\.hint/);
  assert.doesNotMatch(stage, /activeNode !== null \? "pensando"/); // hover não finge pensamento
  assert.match(stage, /honestMotion && !pendingFlowRef\.current/);
  assert.match(stage, /activeModule\?\.hint \?\? line/);
  const css = read("app/components/ai/assistant-motion.css");
  assert.match(css, /\.rubi-neural-line\.is-active/);
  assert.match(css, /\.rubi-node-btn:focus-visible \.rubi-node-tip/);
  assert.match(css, /min-height: 44px/);
});

test("topo Conciliar: sem importar título, indicadores compactos, QA em uma linha", () => {
  const view = read("app/components/finance/conciliacao-view.tsx");
  assert.doesNotMatch(view, /Importar Títulos|Importar lançamentos Omie/);
  assert.match(view, /conciliar-indicators/);
  assert.doesNotMatch(view, /reconciliation-kpi-grid/);
  const baixas = read("app/components/finance/baixas-view.tsx");
  assert.doesNotMatch(baixas, /＋ Importar/);
  const guide = read("app/components/finance/finance-evaluation-guide.tsx");
  assert.match(guide, /qa-guide-compact-title/);
});
