import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const view = readFileSync("app/components/finance/precificacao-view.tsx", "utf8");

test("precificação descreve o estado real, sem prometer o não entregue", () => {
  for (const real of [
    "Registro local",
    "CMC e última compra",
    "margem nunca inventada",
    "teste seco",
    "somente leitura",
    "só muda com aprovação registrada",
    "decisão por alçada",
    "Aprovada não é executada",
    "cenários de margem por base",
    "Ainda não conectado",
    'href="#precificacao-como-funciona"',
    'id="precificacao-como-funciona"',
  ]) assert.ok(view.includes(real), `faltou: ${real}`);

  for (const promise of [
    "Preço sugerido",
    "Margem alvo por produto, cliente ou canal",
    "Mudança aprovada por alçada",
    "Preço aprovado vira expectativa",
    "Fonte de custo entra neste bloco",
    "com aprovação registrada.\n            Produtos",
  ]) assert.ok(!view.includes(promise), `promessa antiga voltou: ${promise}`);
});
