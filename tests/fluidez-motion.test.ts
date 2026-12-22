import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const css = readFileSync("app/fluidez.css", "utf8");
test("tokens de movimento únicos", () => {
  assert.ok(css.includes("--ease-spring:"));
  assert.ok(css.includes("--dur-fast:"));
});
test("resposta ao toque e entrada de modal/tela", () => {
  assert.ok(css.includes("button:active"));
  assert.ok(css.includes("rs-modal-enter"));
  assert.ok(css.includes("rs-page-enter"));
});
test("skeleton sem layout shift e reduced-motion global", () => {
  assert.ok(css.includes(".rs-skeleton"));
  assert.ok(css.includes("prefers-reduced-motion: reduce"));
});
