import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = process.cwd();
const tab = readFileSync(join(root, "app/components/finance/conciliacao/tab-unmatched.tsx"), "utf8");
const css = readFileSync(join(root, "app/globals.css"), "utf8");

test("jornada como trilha compacta com etapa atual e próximo passo", () => {
  assert.match(tab, /desk-journey-trail/);
  assert.match(tab, /aria-current=\{i === currentStep \? "step"/);
  assert.match(tab, /Próximo passo:/);
  assert.match(css, /\.desk-journey-step\.is-current \.desk-journey-node\{[^}]*var\(--accent-action\)/);
  assert.match(css, /@media \(max-width:760px\)\{[\s\S]*\.desk-journey-text small\{display:none\}/);
});

test("busca protagonista e situação em chips com contagem real", () => {
  assert.match(tab, /className=\{`desk-search/);
  assert.match(tab, /SITUATION_CHIPS\.map/);
  assert.match(tab, /classifyMatchSituation\(record, titleCandidatesByBankId\.get\(record\.id\)\)/);
  assert.match(tab, /aria-pressed=\{situationFilter === chip\.id\}/);
  assert.match(css, /\.desk-search\{[^}]*min-height:52px/);
  assert.match(css, /\.desk-chip\{[^}]*min-height:44px[^}]*border-radius:999px/);
  assert.match(css, /\.desk-chip\.is-exact\.is-selected\{[^}]*var\(--green\)/);
});

test("avançados recolhidos com selo e recorte ativo removível chip a chip", () => {
  assert.match(tab, /Mais filtros\{advancedActiveCount/);
  assert.match(tab, /desk-active-chip/);
  assert.match(tab, /aria-label=\{`Remover filtro \$\{chip\.label\}`\}/);
  assert.match(css, /\.desk-filters-more\{display:none/);
  assert.match(css, /\.desk-filters-more\.is-open\{display:grid\}/);
});
