// 匯入預覽的修正規則（#319）：預覽列出什麼、勾選後算給誰、套用時記成規則。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { matchStudents, readAttendanceFile, withFixes } from '../app/attendance.js';
import { prepareAttendance } from '../app/importbatch.js';
import { noChoices, pickClass, pickSame, rememberPicks, ruleChoices, ruleReview, toggleRule } from '../app/rulepicks.js';
import { rulesOf, ruleStamp, saveRule } from '../app/rules.js';
import { normalizeData } from '../app/model.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

const A = { cls: '101', clsName: '高一甲班', date: '2026-09-07', cells: { 1: '曠' } };
const read = (...people) => readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...people.map((p) => attendanceRow({ ...A, ...p }))] }]), '缺曠.xls');
const prepare = (d, r, c = noChoices()) => prepareAttendance(d, [withFixes(r, ruleChoices(d, r.analysis, c))]);
const sids = (d, item) => [...matchStudents(d, item.analysis).values()].map((v) => v.student.id);
const WRONG = { seat: 1, no: '815001', name: '林一帆' };
const ODD = { cls: '', clsName: '一甲', seat: 1, no: '', name: '林一帆' };

test('改「是誰」的規則預設不勾；勾了這份檔案才套用', () => {
  const d = demoData();
  const rule = saveRule(d, { kind: 'student', scope: { file: 'attendance', classKey: d.classes[0].classKey }, match: '815001', to: '915001' });
  const r = read(WRONG);
  let items = prepare(d, r);
  const [row] = ruleReview(d, items).confirm;
  assert.deepEqual([row.rule.id, row.checked, row.cells], [rule.id, false, 1]);
  assert.deepEqual(sids(d, items[0]), []);
  const c = toggleRule(noChoices(), ruleStamp(rule), 3, true);
  items = prepare(d, r, c);
  assert.deepEqual(sids(d, items[0]), ['s1']);
  assert.equal(ruleReview(d, items, c).confirm[0].checked, true);
});

test('班名對應預設勾；「這次不要用」就不套用', () => {
  const d = demoData();
  const rule = saveRule(d, { kind: 'class', scope: { file: 'attendance' }, match: '一甲', to: d.classes[0].classKey });
  const r = read(ODD);
  let items = prepare(d, r);
  assert.deepEqual(sids(d, items[0]), ['s1']);
  assert.deepEqual(ruleReview(d, items).applied.map((x) => [x.rule.id, x.on, x.cells]), [[rule.id, true, 1]]);
  const c = toggleRule(noChoices(), ruleStamp(rule), 2, false);
  items = prepare(d, r, c);
  assert.deepEqual(sids(d, items[0]), []);
  assert.equal(ruleReview(d, items, c).applied[0].on, false);
});

test('看不懂的班名：指定後對得到；沒勾「以後都這樣」不記規則但存檔後仍有效', () => {
  const d = demoData();
  const r = read(ODD);
  assert.deepEqual(ruleReview(d, prepare(d, r)).unknown.map((x) => [x.writing, x.cells]), [['一甲', 1]]);
  let c = pickClass(noChoices(), '一甲', d.classes[0].classKey);
  assert.equal(c.cls['一甲'].keep, true);
  c = { ...c, cls: { 一甲: { ...c.cls['一甲'], keep: false } } };
  const items = prepare(d, r, c);
  assert.deepEqual(sids(d, items[0]), ['s1']);
  assert.equal(ruleReview(d, items, c).unknown.length, 1);   // 選過的仍列著，可以改
  assert.equal(rememberPicks(d, items, c), items);
  assert.equal(rulesOf(d).length, 0);
  assert.equal(items[0].imp.picks.length, 1);
});

test('勾了「以後都這樣」：套用時記成規則、這份檔案算確認過', () => {
  const d = demoData();
  const c = pickClass(noChoices(), '一甲', d.classes[0].classKey);
  const items = prepare(d, read(ODD), c);
  assert.equal(rulesOf(d).length, 0);   // 按套用前不改資料
  const [next] = rememberPicks(d, items, c);
  assert.deepEqual(rulesOf(d).map((x) => [x.kind, x.match, x.to]), [['class', '一甲', d.classes[0].classKey]]);
  assert.deepEqual(next.imp.ruleOk, [ruleStamp(rulesOf(d)[0])]);
  assert.equal(next.imp.picks, undefined);
  assert.deepEqual(sids(d, next), ['s1']);
  assert.ok(normalizeData(JSON.parse(JSON.stringify(d))));
});

test('同班同名、學號對不到：列為疑似；按「記成同一位」才算，預設不記到以後', () => {
  const d = demoData();
  const r = read(WRONG);
  const [row] = ruleReview(d, prepare(d, r)).similar;
  assert.deepEqual([row.student.id, row.st.studentNo], ['s1', '815001']);
  const c = pickSame(noChoices(), row.key, { classKey: row.cls.classKey, match: row.st.studentNo, to: row.student.studentNo });
  assert.equal(c.same[row.key].keep, false);
  const items = prepare(d, r, c);
  assert.deepEqual(sids(d, items[0]), ['s1']);
  assert.equal(ruleReview(d, items, c).similar[0].pick.to, '915001');
  const kept = { ...c, same: { [row.key]: { ...c.same[row.key], keep: true } } };
  const [next] = rememberPicks(d, items, kept);
  assert.equal(rulesOf(d)[0].kind, 'student');
  assert.deepEqual(sids(d, next), ['s1']);
});

test('已有規則把另一個學號對到同一位：不能記到以後，勾了也照樣套用這次、不丟錯', () => {
  const d = demoData();
  saveRule(d, { kind: 'student', scope: { file: 'attendance', classKey: d.classes[0].classKey }, match: '815002', to: '915001' });
  const r = read(WRONG);
  const [row] = ruleReview(d, prepare(d, r)).similar;
  assert.match(row.taken, /R1/);
  let c = pickSame(noChoices(), row.key, { classKey: row.cls.classKey, match: row.st.studentNo, to: row.student.studentNo });
  c = { ...c, same: { [row.key]: { ...c.same[row.key], keep: true } } };
  const [next] = rememberPicks(d, prepare(d, r, c), c);
  assert.equal(rulesOf(d).length, 1);
  assert.equal(next.imp.picks.length, 1);
  assert.deepEqual(sids(d, next), ['s1']);
});
