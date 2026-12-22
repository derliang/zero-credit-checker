// 驗算機制 A：有錯誤時受影響的科目暫停判定（src/gate.js）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass } from '../src/index.js';
import { applyHolds, isHeld } from '../src/gate.js';
import { baseInput, mathSlots, absencesAt } from './fixtures.js';

const held = (result, subject, sid = 's1') => isHeld(result.students.find((s) => s.student.id === sid).subjects.find((x) => x.subject === subject));
const heldSubjects = (result, sid = 's1') => result.students.find((s) => s.student.id === sid).subjects.filter(isHeld).map((x) => x.subject).sort();

test('沒有錯誤：沒有任何科目暫停判定', () => {
  const r = computeClass(baseInput({ absences: absencesAt(mathSlots(), ['曠課', '事假']) }));
  assert.equal(applyHolds(r).held, 0);
  assert.deepEqual(heldSubjects(r), []);
});

test('同一節重複登記且假別不同（錯誤）：只擋那一節的科目', () => {
  const r = computeClass(baseInput({ absences: [
    { id: 'a1', studentId: 's1', date: '2026-09-07', period: 1, type: '病假' },
    { id: 'a2', studentId: 's1', date: '2026-09-07', period: 1, type: '曠課' },
  ] }));
  applyHolds(r);
  assert.deepEqual(heldSubjects(r), ['數學']);
  assert.match(r.students[0].subjects.find((x) => x.subject === '數學').hold[0].message, /兩種假別.*刪除登記錯的那筆/);
});

test('同一節重複登記但假別相同（提醒）：不擋', () => {
  const r = computeClass(baseInput({ absences: [
    { id: 'a1', studentId: 's1', date: '2026-09-07', period: 1, type: '曠課' },
    { id: 'a2', studentId: 's1', date: '2026-09-07', period: 1, type: '曠課' },
  ] }));
  applyHolds(r);
  assert.deepEqual(heldSubjects(r), []);
});

test('日期錯誤的請假：對不到科目，擋該生全部科目，不擋別的學生', () => {
  const input = baseInput({
    students: [{ id: 's1', name: '甲' }, { id: 's2', name: '乙' }],
    absences: [{ id: 'a1', studentId: 's1', date: '2026-02-30', period: 1, type: '曠課' }],
  });
  const r = computeClass(input);
  applyHolds(r);
  assert.equal(heldSubjects(r).length, r.subjects.length);
  assert.deepEqual(heldSubjects(r, 's2'), []);
});

test('假別無法辨識：只擋那一節的科目', () => {
  const r = computeClass(baseInput({ absences: [{ id: 'a1', studentId: 's1', date: '2026-09-08', period: 1, type: '奇怪假' }] }));
  applyHolds(r);
  assert.deepEqual(heldSubjects(r), ['英文']);
});

test('學分無法確定（錯誤）：只擋那一科、全班', () => {
  const input = baseInput({ students: [{ id: 's1', name: '甲' }, { id: 's2', name: '乙' }] });
  delete input.totalBasis;
  input.subjectSettings = { 數學: { credits: 1.5 } };
  const r = computeClass(input);
  applyHolds(r);
  // 美術、音樂單雙週輪替，單週與雙週節數不同，本來就無法由課表推算學分，也一起暫停
  const expect = ['數學', '美術', '音樂'].sort();
  assert.deepEqual(heldSubjects(r), expect);
  assert.deepEqual(heldSubjects(r, 's2'), expect);
  assert.ok(!held(r, '英文'));
});

test('同節多課衝突：擋兩個相關科目', () => {
  const r = computeClass(baseInput({ moves: [{ id: 'm1', from: { date: '2026-09-07', period: 1 }, to: { date: '2026-09-08', period: 1 } }] }));
  applyHolds(r);
  assert.deepEqual(heldSubjects(r), ['數學', '英文'].sort());
});

test('對不到科目的班級錯誤（某上課日沒有課表）：擋整班', () => {
  const input = baseInput();
  input.timetableVersions[0].startDate = '2026-09-14';
  const r = computeClass(input);
  applyHolds(r);
  assert.equal(heldSubjects(r).length, r.subjects.length);
});

test('請假記錄的學生不在名單中：不影響被統計的學生', () => {
  const r = computeClass(baseInput({ absences: [{ id: 'a1', studentId: 'zz', date: '2026-09-07', period: 1, type: '曠課' }] }));
  applyHolds(r);
  assert.deepEqual(heldSubjects(r), []);
});

test('第二套算法不一致：總節數不同擋該科全班，學生數字不同只擋該生該科', () => {
  const input = baseInput({ students: [{ id: 's1', name: '甲' }, { id: 's2', name: '乙' }] });
  const r = computeClass(input);
  applyHolds(r, { crosscheck: { ok: false, mismatches: [
    { kind: 'total', subject: '英文', message: 'x' },
    { kind: 'student', studentId: 's2', subject: '國文', message: 'y' },
  ] } });
  assert.deepEqual(heldSubjects(r), ['英文']);
  assert.deepEqual(heldSubjects(r, 's2'), ['國文', '英文'].sort());
  assert.match(r.students[1].subjects.find((x) => x.subject === '國文').hold[0].message, /第二套算法/);
});

test('判定前檢查沒過：沒指名科目擋整班，有指名只擋那些科', () => {
  const r1 = computeClass(baseInput());
  applyHolds(r1, { classIssues: [{ code: 'calendar', label: '已匯入行事曆', message: '沒有標記' }] });
  assert.equal(heldSubjects(r1).length, r1.subjects.length);
  assert.match(r1.students[0].subjects[0].hold[0].message, /已匯入行事曆/);
  const r2 = computeClass(baseInput());
  applyHolds(r2, { classIssues: [{ code: 'moves', label: '調課都已確認', message: '1 筆待確認', subjects: ['物理'] }] });
  assert.deepEqual(heldSubjects(r2), ['物理']);
});

test('暫停判定不改變計算結果本身（數字仍可核對）', () => {
  const r = computeClass(baseInput({ absences: absencesAt(mathSlots(), ['曠課', '曠課', '曠課']) }));
  const before = JSON.stringify(r.students[0].subjects.map((s) => s.modes));
  applyHolds(r, { classIssues: [{ code: 'x', label: 'x', message: 'x' }] });
  assert.equal(JSON.stringify(r.students[0].subjects.map((s) => s.modes)), before);
  assert.ok(held(r, '數學'));
});
