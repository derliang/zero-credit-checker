// 限班的缺曠代碼規則（#319，改「算不算」）：只算在那一班、每份檔案確認、沒確認暫停判定。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { attendanceFor, readAttendanceFile, withFixes } from '../app/attendance.js';
import { applyAttendanceBatch, prepareAttendance } from '../app/importbatch.js';
import { noChoices, pickCode, rememberPicks, ruleChoices, ruleReview, toggleRule } from '../app/rulepicks.js';
import { codesOf, exportRules, rulesOf, ruleStamp, saveRule, setRuleOn } from '../app/rules.js';
import { carryOver } from '../app/terms.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

const A = { cls: '101', clsName: '高一甲班', seat: 1, no: '915001', name: '林一帆', date: '2026-09-07', cells: { 1: 'Ｘ', 2: '曠' } };
const read = (...people) => readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...people.map((p) => attendanceRow({ ...A, ...p }))] }]), '缺曠.xls');
const prepare = (d, r, c = noChoices()) => prepareAttendance(d, [withFixes(r, ruleChoices(d, r.analysis, c))]);
const codeRule = (d, i = 0, to = 'absent') => saveRule(d, { kind: 'code', scope: { file: 'attendance', classKey: d.classes[i].classKey }, match: 'Ｘ', to });
const types = (item) => item.analysis.preview.records.map((r) => r.type);
const attOf = (d) => attendanceFor(d, d.classes[0], new Set(d.classes[0].students.map((s) => s.id)));
const apply = (d, items) => applyAttendanceBatch(d, items);

test('看不懂的代碼列出所在的班；指定假別只用這次，不記規則', () => {
  const d = demoData();
  const r = read({});
  let items = prepare(d, r);
  const [row] = ruleReview(d, items).codes;
  assert.deepEqual([row.code, row.cls.classKey, row.cells, row.pick], ['Ｘ', d.classes[0].classKey, 1, null]);
  const c = pickCode(noChoices(), row.key, 'absent');
  items = prepare(d, r, c);
  assert.deepEqual(types(items[0]), ['absent', 'absent']);
  assert.ok(items[0].analysis.verification.ok);
  assert.equal(items[0].analysis.preview.anomalies.filter((a) => a.code === 'unknown_code').length, 0);
  apply(d, rememberPicks(d, items, c));
  assert.deepEqual(rulesOf(d), []);
  assert.equal(attOf(d).absences.length, 2);
});

test('勾「以後都這樣」記成限班規則；不進全校代碼對照', () => {
  const d = demoData();
  const r = read({});
  let c = pickCode(noChoices(), `${d.classes[0].classKey}|Ｘ`, 'absent');
  c = { ...c, code: { [`${d.classes[0].classKey}|Ｘ`]: { ...c.code[`${d.classes[0].classKey}|Ｘ`], keep: true } } };
  apply(d, rememberPicks(d, prepare(d, r, c), c));
  assert.deepEqual(rulesOf(d).map((x) => [x.kind, x.match, x.to, x.scope.classKey]), [['code', 'Ｘ', 'absent', d.classes[0].classKey]]);
  assert.deepEqual(codesOf(d), {});
  assert.equal(attOf(d).absences.length, 2);
  assert.equal(attOf(d).unreadable.length, 0);
});

test('下一份檔案沒確認：不算、那位學生暫停判定；確認了才算；停用後回到看不懂', () => {
  const d = demoData();
  const rule = codeRule(d);
  const r = read({});
  let items = prepare(d, r);
  assert.deepEqual(types(items[0]), [null, 'absent']);
  assert.deepEqual(ruleReview(d, items).confirm.map((x) => [x.rule.id, x.checked, x.cells]), [[rule.id, false, 1]]);
  assert.equal(ruleReview(d, items).codes.length, 0);

  const saved = structuredClone(d);
  apply(saved, items);
  assert.equal(attOf(saved).unreadable.length, 1);
  assert.match(attOf(saved).unreadable[0].invalidReason, /規則 R1 判讀.*還沒有確認/);

  const c = toggleRule(noChoices(), ruleStamp(rule), 3, true);
  items = prepare(d, r, c);
  assert.deepEqual(types(items[0]), ['absent', 'absent']);
  apply(d, items);
  assert.equal(attOf(d).absences.length, 2);
  assert.equal(attOf(d).unreadable.length, 0);
  setRuleOn(d, rule.id, false);
  assert.equal(attOf(d).absences.length, 1);
});

test('別班的同一個代碼不受影響', () => {
  const d = demoData();
  codeRule(d, 1);
  const items = prepare(d, read({}));
  assert.deepEqual(types(items[0]), [null, 'absent']);
  assert.equal(ruleReview(d, items).confirm.length, 0);
});

test('代碼出現在假日或週末：確認過也不套用', () => {
  const d = demoData();
  const rule = codeRule(d);
  const r = read({ date: '2026-09-12' });
  const c = toggleRule(noChoices(), ruleStamp(rule), 3, true);
  const items = prepare(d, r, c);
  assert.deepEqual(types(items[0]), [null, 'absent']);
  assert.equal(ruleReview(d, items, c).blocked[0].why, 'offday');
});

test('和全校對照指到不同假別就擋下；匯出帶限班、開新學期不帶', () => {
  const d = demoData();
  codeRule(d);
  assert.throws(() => saveRule(d, { kind: 'code', scope: { file: 'attendance' }, match: 'Ｘ', to: 'sick' }), /指到不同的假別/);
  assert.equal(exportRules(d).rules[0].scope.classKey, d.classes[0].classKey);
  assert.equal(carryOver(d, { year: 116, term: 1 }).rules.length, 0);
});
