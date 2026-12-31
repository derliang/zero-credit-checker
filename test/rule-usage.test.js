// 規則的套用紀錄、突然大量命中、最近沒用到（#319）。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { readAttendanceFile, withFixes } from '../app/attendance.js';
import { applyAttendanceBatch, prepareAttendance } from '../app/importbatch.js';
import { noChoices, ruleChoices, ruleReview, toggleRule } from '../app/rulepicks.js';
import { rulesLogOf, ruleStamp, saveRule } from '../app/rules.js';
import { ruleCells, ruleUsage, SURGE_MIN } from '../app/ruleuse.js';
import { homeroomOf } from '../app/homeroom.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

const A = { cls: '', clsName: '一甲', seat: 1, no: '', name: '林一帆', date: '2026-09-07', cells: { 1: '曠' } };
const read = (...people) => readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...people.map((p) => attendanceRow({ ...A, ...p }))] }]), '缺曠.xls');
/** 三天、每天七節＝21 格，超過大量命中的下限 */
const many = () => ['2026-10-05', '2026-10-06', '2026-10-07'].map((date) => ({ date, cells: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((p) => [p, '曠'])) }));
const prepare = (d, r, c = noChoices()) => prepareAttendance(d, [withFixes(r, ruleChoices(d, r.analysis, c))]);
const classRule = (d) => saveRule(d, { kind: 'class', scope: { file: 'attendance' }, match: '一甲', to: d.classes[0].classKey });
const applied = (d) => rulesLogOf(d).filter((l) => l.act === 'apply').map((l) => [l.rule, l.cells, !!l.confirmed]);

test('匯入時各規則用了幾格寫進紀錄；沒確認、沒用到的不記', () => {
  const d = demoData();
  const cls = classRule(d);
  const code = saveRule(d, { kind: 'code', scope: { file: 'attendance' }, match: 'Ｘ', to: 'absent' });
  const name = saveRule(d, { kind: 'name', scope: { file: 'attendance', studentKey: 'no:915002' }, match: '陳二利', to: '陳二立' });
  const unused = saveRule(d, { kind: 'student', scope: { file: 'attendance', classKey: d.classes[0].classKey }, match: '815009', to: '915001' });
  const r = read({ cells: { 1: 'Ｘ', 2: '曠' } }, { cls: '101', clsName: '高一甲班', seat: 2, no: '915002', name: '陳二利' });
  applyAttendanceBatch(d, prepare(d, r));
  assert.deepEqual(applied(d).sort(), [[cls.id, 2, true], [code.id, 1, false], [name.id, 1, false]].sort());
  assert.equal(ruleUsage(d, cls).last, 2);
  assert.equal(ruleUsage(d, unused).last, null);
});

test('「這次不要用」的班名對應不算套用', () => {
  const d = demoData();
  const rule = classRule(d);
  const r = read({});
  const c = toggleRule(noChoices(), ruleStamp(rule), 2, false);
  applyAttendanceBatch(d, prepare(d, r, c));
  assert.deepEqual(applied(d), []);
});

test('突然大量命中：先不套用，按「照樣使用」才算；沒有紀錄的新規則不問', () => {
  const d = demoData();
  const rule = classRule(d);
  const big = read(...many());
  assert.ok(ruleCells(d, withFixes(big, ruleChoices(d, big.analysis)).analysis).get(rule.id) >= SURGE_MIN);
  d.rulesLog = [...d.rulesLog, { at: '2026-09-10T00:00:00.000Z', act: 'apply', rule: rule.id, cells: 2 }];
  let items = prepare(d, big);
  let [row] = ruleReview(d, items).applied;
  assert.deepEqual([row.on, row.surge], [false, { cells: 21, usual: 2 }]);
  assert.equal(ruleCells(d, items[0].analysis).get(rule.id), undefined);
  const go = toggleRule(noChoices(), ruleStamp(rule), '2', true);
  items = prepare(d, big, go);
  [row] = ruleReview(d, items, go).applied;
  assert.equal(row.on, true);
  assert.equal(ruleCells(d, items[0].analysis).get(rule.id), 21);
  const stop = toggleRule(go, ruleStamp(rule), '2', false);
  assert.equal(ruleReview(d, prepare(d, big, stop), stop).applied[0].on, false);
});

test('最近沒用到：之後三次缺曠匯入都沒用到才標；停用的、科目寫法不標', () => {
  const d = demoData();
  const rule = saveRule(d, { kind: 'code', scope: { file: 'attendance' }, match: 'Ｘ', to: 'absent', from: { at: '2026-09-01T00:00:00.000Z' } });
  const later = (n) => ({ imports: Array.from({ length: n }, (_, i) => ({ id: `i${i}`, importedAt: `2026-09-0${i + 2}T00:00:00.000Z` })) });
  d.attendance = later(2);
  assert.equal(ruleUsage(d, rule).unused, false);
  d.attendance = later(3);
  assert.equal(ruleUsage(d, rule).unused, true);
  assert.equal(ruleUsage(d, { ...rule, on: false }).unused, false);
  d.rulesLog = [...d.rulesLog, { at: '2026-09-03T00:00:00.000Z', act: 'apply', rule: rule.id, cells: 4 }];
  assert.deepEqual(ruleUsage(d, rule), { last: 4, unused: false });
  assert.equal(ruleUsage(d, { kind: 'subject' }), null);
});

test('導師姓名照確認過的班名對應抓', () => {
  const d = demoData();
  const cls = d.classes[0];
  cls.homeroomTeacher = '';
  d.school.classes[cls.classKey].homeroomTeacher = '';
  const rule = classRule(d);
  const r = read({ teacher: '趙虛構' });
  const c = toggleRule(noChoices(), ruleStamp(rule), 2, true);
  applyAttendanceBatch(d, prepare(d, r, c));
  assert.equal(homeroomOf(d, cls), '趙虛構');
});

test('限班代碼只算實際套用到的那一班；沒確認的、別班的不記', () => {
  const d = demoData();
  const codeRule = (i) => saveRule(d, { kind: 'code', scope: { file: 'attendance', classKey: d.classes[i].classKey }, match: 'Ｘ', to: 'absent' });
  const mine = codeRule(0);
  codeRule(1);
  const who = { cls: '101', clsName: '高一甲班', seat: 1, no: '915001', name: '林一帆', cells: { 1: 'Ｘ', 2: 'Ｘ' } };
  const r = read(who);
  applyAttendanceBatch(d, prepare(d, r));
  assert.deepEqual(applied(d), []);
  applyAttendanceBatch(d, prepare(d, r, toggleRule(noChoices(), ruleStamp(mine), 3, true)));
  assert.deepEqual(applied(d), [[mine.id, 2, true]]);
});
