import assert from "node:assert/strict";
import test from "node:test";
import { pricingSignal } from "../lib/pricing-divergence";
test("sem custo não inventa divergência", () => assert.equal(pricingSignal(1000, null), "sem_custo"));
test("abaixo do custo sinaliza", () => assert.equal(pricingSignal(900, 1000), "abaixo_do_custo"));
test("margem baixa sinaliza", () => assert.equal(pricingSignal(1100, 1000, 20), "margem_baixa"));
test("margem ok", () => assert.equal(pricingSignal(2000, 1000, 20), "ok"));
