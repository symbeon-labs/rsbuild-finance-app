import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { RUBI_CONVERSATION_LABEL, resolveRubiContextualAction } from "../lib/rubi-contextual-action";

test("print do JX: 1911 itens viram a ação, não conversa genérica", () => {
  const action = resolveRubiContextualAction({
    readyToSettleCount: 0,
    attentionCount: 1911,
    pendingReviewCount: 2062,
    pendingProposals: 0
  });
  assert.equal(action.label, "Revisar 1.911 itens na conciliação");
  assert.equal(action.target, "conciliacao");
  assert.equal(action.disabled, false);
});

test("prioridade pelo fato: proposta > baixa pronta > conferência > revisão", () => {
  assert.equal(
    resolveRubiContextualAction({ pendingProposals: 2, readyToSettleCount: 5, attentionCount: 9 }).label,
    "Ver 2 propostas aguardando você"
  );
  assert.equal(
    resolveRubiContextualAction({ pendingProposals: 0, readyToSettleCount: 5, attentionCount: 9 }).label,
    "Confirmar 5 baixas prontas"
  );
  assert.equal(
    resolveRubiContextualAction({ readyToSettleCount: 0, readyToConferenceCount: 2, attentionCount: 9 }).label,
    "Conferir 2 exatos já liquidados"
  );
  assert.equal(
    resolveRubiContextualAction({ readyToSettleCount: 0, attentionCount: 0, suggestedCount: 3 }).target,
    "conciliacao"
  );
});

test("sem leitura o botão espera; operação calma abre a memória", () => {
  const loading = resolveRubiContextualAction({ loading: true });
  assert.equal(loading.disabled, true);
  assert.match(loading.label, /Lendo a operação/);
  const calm = resolveRubiContextualAction({
    readyToSettleCount: 0,
    attentionCount: 0,
    pendingReviewCount: 0,
    pendingProposals: 0
  });
  assert.equal(calm.label, "Abrir a memória da Rubi");
  assert.equal(calm.target, "memoria");
});

test("conversa é secundária e o rótulo genérico saiu das Centrais", () => {
  assert.equal(RUBI_CONVERSATION_LABEL, "Perguntar à Rubi");
  for (const file of [
    "app/components/executive/operational-workspace-home-view.tsx",
    "app/components/executive/torre-controle/rubi-torre.tsx"
  ]) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(source, /primaryLabel="Falar com a Rubi"/, file);
    assert.match(source, /resolveRubiContextualAction/, file);
    assert.match(source, /secondaryLabel=\{RUBI_CONVERSATION_LABEL\}/, file);
  }
});
