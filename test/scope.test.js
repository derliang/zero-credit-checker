// 挑選 0 學分檢核對象：草稿、套用、搜尋、手機縮寫（app/scope.js）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyData, newClass, trackedStudents, ensureSchoolClass } from '../app/model.js';
import { scopeSummary } from '../app/views/classes.js';
import {
  draftFromData, draftTotal, draftSelected, draftSetScope, draftToggleStudent, searchStudents, applyDraft, scopeShort,
} from '../app/scope.js';

function data() {
  const d = emptyData();
  const a = newClass('高一甲班'); a.students = [1, 2, 3].map((n) => ({ id: `a${n}`, seat: n, name: `甲${n}`, studentNo: `S10${n}` }));
  const b = newClass('高一乙班', 'students'); b.students = [1, 2, 3, 4].map((n) => ({ id: `b${n}`, seat: n, name: `乙${n}`, studentNo: `S20${n}` })); b.trackedStudentIds = ['b2'];
  d.classes = [a, b]; d.currentClassId = a.id;
  ensureSchoolClass(d, '高一甲', '高一甲班'); ensureSchoolClass(d, '高一乙', '高一乙班'); ensureSchoolClass(d, '高一丙', '高一丙班');
  return d;
}

test('草稿：讀出目前設定；改動前不碰資料；套用後才寫回', () => {
  const d = data();
  const dr = draftFromData(d);
  assert.deepEqual(Object.keys(dr), ['高一甲', '高一乙', '高一丙']);
  assert.deepEqual(dr['高一乙'], { scope: 'students', ids: ['b2'] });
  assert.equal(draftTotal(d, dr), 4);
  draftToggleStudent(dr, '高一乙', 'b4', true);
  draftSetScope(dr, '高一甲', 'none');
  assert.equal(draftTotal(d, dr), 2);
  assert.equal(trackedStudents(d.classes[1]).length, 1, '套用前資料不變');
  assert.equal(applyDraft(d, dr), 2);
  assert.equal(d.classes[0].scope, 'none');
  assert.deepEqual(trackedStudents(d.classes[1]).map((s) => s.id), ['b2', 'b4']);
  assert.equal(d.classes.length, 2, '高一丙仍不檢核，不建立班級資料');
});

test('草稿：勾學生時不檢核的班自動改成挑學生；整班時勾選不改動；已選清單', () => {
  const d = data();
  const dr = draftFromData(d);
  draftSetScope(dr, '高一乙', 'none');
  draftToggleStudent(dr, '高一乙', 'b3', true);
  assert.deepEqual(dr['高一乙'], { scope: 'students', ids: ['b2', 'b3'] }, '改回挑學生時沿用原本挑的人');
  draftToggleStudent(dr, '高一甲', 'a1', false);
  assert.equal(dr['高一甲'].scope, 'class');
  const sel = draftSelected(d, dr);
  assert.deepEqual(sel.map((x) => [x.name, x.kind, x.count]), [['高一甲班', 'class', 3], ['高一乙班', 'students', 2]]);
  assert.deepEqual(sel[1].students.map((s) => s.name), ['乙2', '乙3']);
  // 把沒有班級資料的班設成整班 → 建立班級資料
  draftSetScope(dr, '高一丙', 'class');
  applyDraft(d, dr);
  assert.equal(d.classes.find((c) => c.classKey === '高一丙').scope, 'class');
});

test('跨班搜尋學生：姓名、學號、座號', () => {
  const d = data();
  assert.deepEqual(searchStudents(d, '乙').map((r) => r.student.id), ['b1', 'b2', 'b3', 'b4']);
  assert.deepEqual(searchStudents(d, 'S102').map((r) => [r.className, r.student.name]), [['高一甲班', '甲2']]);
  assert.deepEqual(searchStudents(d, '3').map((r) => r.student.id), ['a3', 'b3']);
  assert.deepEqual(searchStudents(d, ' '), []);
});

test('頂部摘要：桌機短寫法與手機縮寫', () => {
  const d = data();
  assert.equal(scopeSummary(d), '高一甲班＋1 位學生（4 人）');
  assert.equal(scopeShort(d), '甲班＋1 人（4）');
  const dr = draftFromData(d); draftSetScope(dr, '高一乙', 'class'); applyDraft(d, dr);
  assert.equal(scopeShort(d), '2 班（7）');
  const dr2 = draftFromData(d); draftSetScope(dr2, '高一甲', 'none'); draftSetScope(dr2, '高一乙', 'none'); applyDraft(d, dr2);
  assert.equal(scopeShort(d), '未設定');
});

import { makeResolver, parseLeavePaste, toAbsences } from '../app/leavepaste.js';

test('請假貼上跨班：班級前綴、只寫座號指目前班、不在 0 學分檢核對象標出來', () => {
  const d = data();
  const classes = d.classes.map((c) => ({ id: c.id, name: c.name, classKey: c.classKey, students: c.students, trackedIds: new Set(trackedStudents(c).map((s) => s.id)) }));
  const resolve = makeResolver(classes, d.classes[0].id);
  const slots = [1, 2, 3, 4, 5, 6, 7].map((p) => ({ period: p, subject: '數學' }));
  const text = ['3\t9/14\t2\t事假', '高一乙班 2\t9/14\t3\t曠課', '高一乙 3\t9/14\t3\t曠課', '乙4\t9/15\t1\t事假', '高一乙班\t9/15\t1\t事假', '9\t9/15\t1\t事假'].join('\n');
  const pv = parseLeavePaste(text, { resolve, absences: [], semester: { startDate: '2026-08-31', endDate: '2027-01-20' }, slotsOf: () => slots });
  const brief = pv.rows.map((r) => [r.cls?.name ?? null, r.student?.name ?? null, r.level]);
  assert.deepEqual(brief, [
    ['高一甲班', '甲3', 'ok'],
    ['高一乙班', '乙2', 'ok'],
    ['高一乙班', '乙3', 'untracked'],
    ['高一乙班', '乙4', 'untracked'],
    [null, null, 'error'],
    [null, null, 'error'],
  ]);
  assert.equal(pv.untracked, 2);
  assert.equal(pv.classes, 2);
  assert.match(pv.rows[4].message, /只寫了班級/);
  assert.match(pv.rows[5].message, /找不到學生「9」/);
  // 套用只含 0 學分檢核對象，並帶班級
  assert.deepEqual(toAbsences(pv).map((a) => [a.classId, a.studentId]), [[d.classes[0].id, 'a3'], [d.classes[1].id, 'b2']]);
  // 空白分隔（不是 Tab）時班級名稱單獨一欄也認得
  const pv2 = parseLeavePaste('高一乙班 2 9/14 3 曠課', { resolve, absences: [], semester: { startDate: '2026-08-31', endDate: '2027-01-20' }, slotsOf: () => slots });
  assert.equal(pv2.rows[0].student?.id, 'b2');
  // 同名：優先被檢核的那位；兩位都被檢核就要加班級
  d.classes[0].students.push({ id: 'a9', seat: 9, name: '乙2' });
  const classes2 = d.classes.map((c) => ({ id: c.id, name: c.name, classKey: c.classKey, students: c.students, trackedIds: new Set(trackedStudents(c).map((s) => s.id)) }));
  const r2 = makeResolver(classes2, d.classes[0].id);
  assert.match(r2('乙2').error, /對到 2 位學生/);
});
