import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  authorizeBankSettlement,
  presumedInterestCapMinor,
  type SettlementAuthorizationInput,
} from "../lib/settlement-authorization";

/**
 * P0 A1: a rota de confirmação confiava em body.status e aceitava
 * desconto/juros arbitrário de operador. A alçada agora é derivada no
 * servidor da equação da RPC (movimentos = saldo + juros + multa −
 * desconto) sobre saldo/vencimento do título e valor dos movimentos.
 */

const base: SettlementAuthorizationInput = {
  role: "operator",
  balanceMinor: 100_000, // R$ 1.000,00
  dueDate: "2026-11-10",
  movementTotalMinor: 100_000,
  latestMovementDate: "2026-11-20",
  interestMinor: 0,
  fineMinor: 0,
  discountMinor: 0,
};
const auth = (patch: Partial<SettlementAuthorizationInput>) =>
  authorizeBankSettlement({ ...base, ...patch });

test("exata: operador confirma", () => {
  const result = auth({});
  assert.equal(result.allowed, true);
  assert.equal(result.executiveRequired, false);
  assert.deepEqual(result.reasons, []);
});

test("parcial declarada exata pelo cliente: operador barrado, executivo passa", () => {
  // Movimento menor que o saldo sem componentes = parcial na RPC,
  // qualquer que seja o body.status enviado.
  const operator = auth({ movementTotalMinor: 60_000 });
  assert.equal(operator.allowed, false);
  assert.deepEqual(operator.reasons, ["partial_or_divergent"]);
  assert.equal(auth({ movementTotalMinor: 60_000, role: "admin" }).allowed, true);
  assert.equal(auth({ movementTotalMinor: 60_000, role: "owner" }).allowed, true);
});

test("divergente acima do saldo sem componentes exige executivo", () => {
  const result = auth({ movementTotalMinor: 130_000 });
  assert.equal(result.allowed, false);
  assert.deepEqual(result.reasons, ["partial_or_divergent"]);
});

test("desconto qualquer exige executivo, mesmo fechando a equação", () => {
  const result = auth({ movementTotalMinor: 99_999, discountMinor: 1 });
  assert.equal(result.allowed, false);
  assert.deepEqual(result.reasons, ["discount"]);
  assert.equal(
    auth({ movementTotalMinor: 90_000, discountMinor: 10_000, role: "admin" }).allowed,
    true
  );
});

test("multa qualquer exige executivo, mesmo fechando a equação", () => {
  const result = auth({ movementTotalMinor: 100_001, fineMinor: 1 });
  assert.equal(result.allowed, false);
  assert.deepEqual(result.reasons, ["fine"]);
});

test("juros presumido vencido dentro de 20% do saldo: operador confirma", () => {
  // Boleto vencido pago atrasado: movimento = saldo + juros presumido.
  const result = auth({ movementTotalMinor: 103_000, interestMinor: 3_000 });
  assert.equal(result.allowed, true);
  assert.equal(result.presumedInterestCapMinor, 20_000);
  // No teto exato também passa (mesma régua de explainInterest).
  assert.equal(auth({ movementTotalMinor: 120_000, interestMinor: 20_000 }).allowed, true);
});

test("juros acima do presumido exige executivo", () => {
  const result = auth({ movementTotalMinor: 120_001, interestMinor: 20_001 });
  assert.equal(result.allowed, false);
  assert.deepEqual(result.reasons, ["interest_above_presumed"]);
  assert.equal(
    auth({ movementTotalMinor: 150_000, interestMinor: 50_000, role: "owner" }).allowed,
    true
  );
});

test("juros sem atraso (movimento ≤ vencimento) exige executivo", () => {
  for (const latestMovementDate of ["2026-11-10", "2026-11-09"]) {
    const result = auth({ movementTotalMinor: 103_000, interestMinor: 3_000, latestMovementDate });
    assert.equal(result.allowed, false, latestMovementDate);
    assert.equal(result.presumedInterestCapMinor, 0);
    assert.deepEqual(result.reasons, ["interest_above_presumed"]);
  }
  // Sem vencimento conhecido não há presumido.
  assert.equal(auth({ movementTotalMinor: 103_000, interestMinor: 3_000, dueDate: null }).allowed, false);
});

test("juros dentro do teto mas equação não fecha: resto não explicado exige executivo", () => {
  // Movimento = saldo + 5.000, juros declarado 3.000: sobram 2.000 sem
  // explicação — divergente, não juros presumido.
  const result = auth({ movementTotalMinor: 105_000, interestMinor: 3_000 });
  assert.equal(result.allowed, false);
  assert.deepEqual(result.reasons, ["partial_or_divergent"]);
  // Juros declarado sem movimento correspondente também não fecha.
  assert.equal(auth({ movementTotalMinor: 100_000, interestMinor: 3_000 }).allowed, false);
});

test("componentes combinados acumulam motivos", () => {
  const result = auth({
    movementTotalMinor: 95_000,
    interestMinor: 30_000,
    fineMinor: 5_000,
    discountMinor: 40_000,
  });
  assert.equal(result.allowed, false);
  assert.deepEqual(result.reasons, ["discount", "fine", "interest_above_presumed"]);
});

test("saldo zerado não exige executivo: RPC decide replay idempotente ou título fechado", () => {
  const result = auth({ balanceMinor: 0, movementTotalMinor: 100_000, discountMinor: 5_000 });
  assert.equal(result.allowed, true);
  assert.equal(result.executiveRequired, false);
});

test("teto do presumido: 20% do saldo com arredondamento, só após o vencimento", () => {
  assert.equal(presumedInterestCapMinor(100_001, "2026-11-10", "2026-11-11"), 20_000);
  assert.equal(presumedInterestCapMinor(100_000, "2026-11-10", "2026-11-10"), 0);
  assert.equal(presumedInterestCapMinor(100_000, null, "2026-11-11"), 0);
  assert.equal(presumedInterestCapMinor(100_000, "2026-11-10", null), 0);
  assert.equal(presumedInterestCapMinor(0, "2026-11-10", "2026-11-11"), 0);
});

test("fiação da rota: não confia em body.status e deriva antes da RPC", () => {
  const route = readFileSync(
    "app/api/reconciliation/bank-suggestions/confirm/route.ts",
    "utf8"
  );
  // Nenhuma decisão lê o status declarado pelo cliente.
  assert.doesNotMatch(route, /body\.status/);
  // Título (saldo/vencimento) e movimentos (valor/data) vêm do banco.
  assert.match(route, /balance_minor,due_date/);
  assert.match(route, /amount_minor,transaction_date/);
  // Disponível espelha o v_total da RPC (tabela da direção).
  assert.match(route, /payable_payment_allocations/);
  assert.match(route, /"settlements"/);
  // Autorização derivada roda antes da RPC e barra com 403 nomeado.
  const authorizeAt = route.indexOf("authorizeBankSettlement({");
  const rpcAt = route.indexOf('admin.rpc("confirm_bank_title_allocation"');
  assert.ok(authorizeAt > -1 && rpcAt > authorizeAt);
  assert.match(route, /insufficient_role/);
  // Componente inválido é 422, não zerado em silêncio.
  assert.match(route, /interestMinor === null/);
});
