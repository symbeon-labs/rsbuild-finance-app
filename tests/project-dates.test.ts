import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  isIsoCalendarDate,
  isValidDateWindow,
  parseDateField,
  parseReplanReason
} from "../lib/project-dates";

test("data ISO precisa existir no calendário", () => {
  assert.equal(isIsoCalendarDate("2027-01-04"), true);
  assert.equal(isIsoCalendarDate("2027-02-30"), false);
  assert.equal(isIsoCalendarDate("04/01/2027"), false);
  assert.equal(isIsoCalendarDate(null), false);
});

test("campo ausente não altera, null limpa, inválido recusa", () => {
  assert.deepEqual(parseDateField(undefined), { present: false });
  assert.deepEqual(parseDateField(null), { present: true, valid: true, value: null });
  assert.deepEqual(parseDateField("2027-01-04"), { present: true, valid: true, value: "2027-01-04" });
  assert.deepEqual(parseDateField("2027-13-01"), { present: true, valid: false });
});

test("janela exige fim >= início quando ambos presentes", () => {
  assert.equal(isValidDateWindow("2027-01-04", "2027-02-04"), true);
  assert.equal(isValidDateWindow("2027-02-04", "2027-01-04"), false);
  assert.equal(isValidDateWindow("2027-01-04", null), true);
  assert.equal(isValidDateWindow(null, null), true);
});

test("motivo do replanejamento é obrigatório e legível", () => {
  assert.equal(parseReplanReason("  prazos replanejados para 04/01  "), "prazos replanejados para 04/01");
  assert.equal(parseReplanReason(""), null);
  assert.equal(parseReplanReason(undefined), null);
});

test("replanejamento Contart: janelas de janeiro são válidas e sequenciais", () => {
  const windows: [string, string][] = [
    ["2027-01-04", "2027-01-08"],
    ["2027-01-11", "2027-01-15"],
    ["2027-01-18", "2027-01-22"],
    ["2027-01-25", "2027-01-28"],
    ["2027-02-01", "2027-02-04"]
  ];
  for (const [start, end] of windows) assert.equal(isValidDateWindow(start, end), true);
  for (let i = 1; i < windows.length; i += 1) {
    assert.ok(windows[i][0] > windows[i - 1][1], "sprints não se sobrepõem");
  }
  assert.equal(isValidDateWindow("2027-01-04", "2027-02-04"), true);
});

test("API governa edição de datas com motivo e antes/depois na auditoria", () => {
  const projectRoute = readFileSync("app/api/projects/route.ts", "utf8");
  const sprintRoute = readFileSync("app/api/projects/[projectId]/sprints/route.ts", "utf8");
  const editor = readFileSync("app/components/projects/portfolio/date-editor.tsx", "utf8");
  assert.match(projectRoute, /replan_reason_required/);
  assert.match(projectRoute, /before: \{/);
  assert.match(sprintRoute, /project\.sprint_dates_updated/);
  assert.match(sprintRoute, /sprint_dates_forbidden/);
  assert.match(editor, /Motivo do replanejamento/);
  assert.match(editor, /datas anteriores ficam registradas na auditoria/);
});
