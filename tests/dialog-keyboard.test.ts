import test from "node:test";
import assert from "node:assert/strict";
import { dialogKeyAction } from "../lib/ui/dialog-keyboard";

test("Escape fecha o diálogo", () => {
  assert.equal(dialogKeyAction("Escape", false, false, false), "close");
});

test("Tab no último foco volta ao primeiro", () => {
  assert.equal(dialogKeyAction("Tab", false, false, true), "focus-first");
});

test("Shift+Tab no primeiro foco vai ao último", () => {
  assert.equal(dialogKeyAction("Tab", true, true, false), "focus-last");
});

test("outras teclas não alteram o foco", () => {
  assert.equal(dialogKeyAction("Enter", false, false, false), "none");
  assert.equal(dialogKeyAction("Tab", false, false, false), "none");
});
