// 判定前檢查（驗算機制 D）、暫停判定（A）、第二套算法（B）接到畫面計算後的行為（虛構資料）
import { issuesFor } from '../app/issues.js';
import { classView } from '../app/model.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute } from '../app/model.js';
import { dismissMoveNotice, restorePending } from '../app/pending.js';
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

test('沒有行事曆：整班暫停判定，不出缺課明細表、不出預警單', () => {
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

test('範例資料乙班：待確認的調課與同節多課衝突不擋判定，只在受影響的科目提示，按確認後解除', () => {
  const d = demoData();
  const r = compute(d, d.classes[1], 'g5');
  assert.ok(failing(r).includes('moves'));
  assert.equal(r.readiness.find((c) => c.code === 'moves').blocking, false);
  assert.deepEqual(heldOf(r), []);
  const noticed = (res) => res.students[0].subjects.filter((x) => x.notices.length).map((x) => x.subject);
  assert.ok(noticed(r).includes('化學'));
  assert.ok(noticed(r).length < r.students[0].subjects.length, '只標受影響的科目');
  const total = (res) => res.students[0].subjects.map((x) => x.modes.broad.noExclusion.total);
  for (const n of r.moveNotices) dismissMoveNotice(d, n);
  const after = compute(d, d.classes[1], 'g5b');
  assert.deepEqual(after.moveNotices, []);
  assert.deepEqual(noticed(after), []);
  assert.ok(!failing(after).includes('moves'));
  assert.deepEqual(total(after), total(r), '解除提示不改任何節數');
  restorePending(d, d.pendingDone[0].id);
  assert.equal(compute(d, d.classes[1], 'g5c').moveNotices.length, 1, '取回後提示再出現');
});

test('原訂節次沒課的調課（套不上）：不擋整班，照常判定，清單附提示', () => {
  const d = demoData();
  const sc = d.school.classes['高一甲'];
  const clean = compute(d, d.classes[0], 'n0');
  const names = clean.students[0].subjects.map((x) => x.subject);
  const [period, slot] = [...clean.schedule.days.get('2026-12-08')].find(([, x]) => names.includes(x.subject));
  sc.moves = [...(sc.moves ?? []), { id: 'bad', subject: '不存在的科', from: { date: '2026-12-09', period: 9 }, to: { date: '2026-12-08', period } }];
  const r = compute(d, d.classes[0], 'n1');
  assert.equal(r.gate.held, 0);
  assert.equal(r.moveNotices.length, 1);
  assert.match(r.moveNotices[0].title, /請再確認 12\/9（三） 第 9 節/);
  // 套不上的調課不歸到任何科目（第三批回饋規則 17）：科目、學生頁、預警單都不提，只在待處理列出
  assert.deepEqual(r.moveNotices[0].subjects, []);
  const st = r.students[0];
  assert.ok(st.subjects.every((x) => !x.notices.length));
  assert.doesNotThrow(() => subjectReport(d, d.classes[0], r, st.student.id, slot.subject));
  assert.equal(buildWarningSlip(r, { studentId: st.student.id }).moveNotices.length, 0);
  const todo = issuesFor({ data: d, rev: 'n1', ui: {} }, classView(d, d.classes[0]), r);
  assert.ok(todo.open.some((x) => x.lines.some((l) => /12\/9（三）第 9 節.*沒有課.*未套用/.test(l))));
});

test('暫停判定的科目：畫面判定顯示暫停，數字不變', async () => {
  const { verdictView } = await import('../app/ui.js');
  const d = demoData();
  d.school.calendar = { dayMarks: [], periodMarks: [] };
  const r = compute(d, d.classes[0], 'g6');
  const sr = r.students[0].subjects[0];
  assert.equal(verdictView(sr, 'noExclusion').cls, 'held');
  assert.ok(Number.isInteger(sr.modes.broad.noExclusion.total));
});
