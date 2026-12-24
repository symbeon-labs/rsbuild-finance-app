import assert from "node:assert/strict";
import test from "node:test";
import { reconciledCounter, resolvedRecordIds } from "../lib/reconciled-counter";

const rec = (id: string, description: string, amount: number, extra: object = {}) => ({
  id,
  description,
  amount,
  direction: amount >= 0 ? "entrada" : "saída",
  date: "2026-11-10",
  bankName: "Safra",
  status: "pendente",
  category: "Não classificado",
  ...extra
});

test("agregado reconhecido entra no contador de conciliados", () => {
  const records = [
    rec("1", "PIX RECEBIDO CLIENTE", 300, { status: "conciliado" }),
    rec("2", "TAR PIX QR CODE SAFRAPAY", -1, {
      status: "ignorado",
      category: "Trilha de agregados: tarifa_bancaria"
    }),
    rec("3", "PIX RECEBIDO OUTRO", 200)
  ] as any;
  const counter = reconciledCounter(records, ["1"]);
  assert.equal(counter.count, 2);
  assert.equal(counter.total, 3);
  assert.equal(counter.percentage, 67);
});

test("decisão ativa conta mesmo sem status sincronizado, sem duplicar", () => {
  const records = [
    rec("1", "PIX RECEBIDO CLIENTE", 300),
    rec("2", "PIX RECEBIDO OUTRO", 200, { status: "conciliado" })
  ] as any;
  // "1" só pela decisão; "2" por status e decisão — conta uma vez.
  assert.deepEqual([...resolvedRecordIds(records, ["1", "2"])].sort(), ["1", "2"]);
  assert.equal(reconciledCounter(records, ["1", "2"]).count, 2);
});

test("reversão sai do contador: decisão revertida e agregado reaberto", () => {
  const decided = [rec("1", "PIX RECEBIDO CLIENTE", 300)] as any;
  assert.equal(reconciledCounter(decided, ["1"]).count, 1);
  // Revertida: fora das decisões ativas e status volta a pendente (RPC).
  assert.equal(reconciledCounter(decided, []).count, 0);

  const acknowledged = [
    rec("2", "TAR PIX QR CODE SAFRAPAY", -1, {
      status: "ignorado",
      category: "Trilha de agregados: tarifa_bancaria"
    })
  ] as any;
  assert.equal(reconciledCounter(acknowledged).count, 1);
  const reopened = [rec("2", "TAR PIX QR CODE SAFRAPAY", -1)] as any;
  assert.equal(reconciledCounter(reopened).count, 0);
});

test("ignorado comum não vira conciliado", () => {
  const records = [
    rec("1", "TAR PIX QR CODE SAFRAPAY", -1, { status: "ignorado", category: "Manual" })
  ] as any;
  assert.equal(reconciledCounter(records).count, 0);
});
