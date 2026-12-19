import assert from "node:assert/strict";
import test from "node:test";
import { mapOmieTitle, omieDateToIso } from "../lib/omie/title-sync";

test("mapeia título Omie aberto para a tabela interna", () => {
  const row = mapOmieTitle("org-1", "payable", {
    codigo_lancamento_omie: 123,
    codigo_cliente_fornecedor: 45,
    numero_documento: "NF-9",
    data_vencimento: "31/12/2026",
    data_emissao: "01/12/2026",
    valor_documento: 1416.3,
    status_titulo: "A VENCER",
    codigo_categoria: "2.01",
    id_conta_corrente: 777,
  }, new Map([[45, "Fornecedor Exemplo"]]));
  assert.equal(row?.deduplication_key, "omie:payable:123");
  assert.equal(row?.source_system, "omie_api");
  assert.equal(row?.amount_minor, 141630);
  assert.equal(row?.due_date, "2026-12-31");
  assert.equal(row?.status, "open");
  assert.equal(row?.counterparty_name, "Fornecedor Exemplo");
});

test("parcial e inválidos", () => {
  assert.equal(omieDateToIso("2026-12-31"), null);
  const row = mapOmieTitle("org-1", "receivable", {
    codigo_lancamento_omie: 9, data_vencimento: "10/01/2027",
    valor_documento: 10, status_titulo: "PAGTO PARCIAL",
  }, new Map());
  assert.equal(row?.status, "parcial");
  assert.equal(mapOmieTitle("org-1", "receivable", { valor_documento: 10 }, new Map()), null);
});
