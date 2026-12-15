// 判定前檢查（驗算機制 D）、暫停判定（A）、第二套算法（B）接到畫面計算後的行為（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { compute } from '../app/model.js';
import { subjectReport } from '../app/report.js';
import { buildWarningSlip } from '../src/report/warning.js';

const failing = (r) => r.readiness.filter((c) => !c.ok).map((c) => c.code).sort();
const heldOf = (r, i = 0) => r.students[i].subjects.filter((s) => s.hold?.length).map((s) => s.subject).sort();

test('範例資料甲班：判定前檢查全部通過、第二套算法一致、沒有科目暫停判定', () => {
  const d = demoData();
  const r = compute(d, d.classes[0], 'g1');
  assert.deepEqual(failing(r), []);
  assert.equal(r.crosscheck.ok, true);
  assert.ok(r.crosscheck.checked > 1000);
  assert.equal(r.gate.held, 0);
});

test('沒有行事曆：整班暫停判定，不出證據報告、不出預警單', () => {
  const d = demoData();
  d.school.calendar = { dayMarks: [], periodMarks: [] };
  const r = compute(d, d.classes[0], 'g2');
  assert.ok(failing(r).includes('calendar'));
  for (const st of r.students) assert.equal(heldOf(r, r.students.indexOf(st)).length, st.subjects.length);
  const st = r.students[0];
  assert.throws(() => subjectReport(d, d.classes[0], r, st.student.id, st.subjects[0].subject), /暫停判定/);
  assert.throws(() => buildWarningSlip(r, { studentId: st.student.id }), /暫停判定/);
});

test('行事曆有只適用某年級的標記、班級卻沒設定年級：整班暫停判定', () => {
  const d = demoData();
  d.school.calendar.dayMarks.push({ date: '2026-11-20', type: 'activity', label: '虛構高三活動', grades: [3], source: 'ics:虛構' });
  d.classes[0].grade = null;
  for (const sc of Object.values(d.school.classes)) sc.grade = null;
  const r = compute(d, d.classes[0], 'g3');
  assert.ok(failing(r).includes('grade'));
  assert.equal(heldOf(r).length, r.students[0].subjects.length);
});

test('設定年級後：年級檢查通過', () => {
  const d = demoData();
  d.school.calendar.dayMarks.push({ date: '2026-11-20', type: 'activity', label: '虛構高三活動', grades: [3], source: 'ics:虛構' });
  d.classes[0].grade = 10;
  const r = compute(d, d.classes[0], 'g4');
  assert.ok(!failing(r).includes('grade'));
});

test('範例資料乙班：待確認的調課與同節多課衝突只擋相關科目', () => {
  const d = demoData();
  const r = compute(d, d.classes[1], 'g5');
  assert.ok(failing(r).includes('moves'));
  const moves = r.readiness.find((c) => c.code === 'moves');
  assert.ok(moves.subjects.includes('化學'));
  const held = heldOf(r);
  assert.ok(held.includes('化學'));
  assert.ok(held.length < r.students[0].subjects.length, '不擋整班');
});

test('暫停判定的科目：畫面判定顯示暫停，數字不變', async () => {
  const { verdictView } = await import('../app/ui.js');
  const d = demoData();
  d.school.calendar = { dayMarks: [], periodMarks: [] };
  const r = compute(d, d.classes[0], 'g6');
  const sr = r.students[0].subjects[0];
  assert.equal(verdictView(sr, 'noExclusion').cls, 'held');
  assert.ok(Number.isInteger(sr.modes.narrow.noExclusion.total));
});
