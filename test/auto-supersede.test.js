// 第 9 項（2026-12-28）：後來的調課跟先前不一致 → 一律用後來的取代先前的，畫面註明、可恢復。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { autoSupersede, buildActualSchedule } from '../src/schedule.js';
import { computeClass } from '../src/index.js';
import { crossCheck } from '../src/crosscheck.js';
import { emptyData, newClass, compute, movesOf, autoSupersededOf } from '../app/model.js';

const SEM = { startDate: '2026-08-31', endDate: '2026-10-30' };
// 週一第1節國文、週二數學、週三英文、週四物理
const V = { id: 'v', startDate: SEM.startDate, endDate: SEM.endDate, cells: { 1: { 1: { subject: '國文' } }, 2: { 1: { subject: '數學' } }, 3: { 1: { subject: '英文' } }, 4: { 1: { subject: '物理' } } } };
const [MON, TUE, WED, THU] = ['2026-09-07', '2026-09-08', '2026-09-09', '2026-09-10'];
const mv = (id, subject, from, to, issuedDate, order = 1, extra = {}) => ({ id, subject, from: { date: from, period: '1' }, to: { date: to, period: '1' }, issuedDate, order, sheetId: `甲#${order}@${issuedDate}`, ...extra });
const input = (moves) => ({ semester: SEM, timetableVersions: [V], moves });
const week = (moves) => { const s = buildActualSchedule(input(moves)); return [MON, TUE, WED, THU].map((d) => s.days.get(d).get('1')?.subject ?? '—'); };
const conflicts = (moves) => buildActualSchedule(input(moves)).anomalies.filter((a) => a.code === 'move_target_conflict').length;

test('兩張不同的單調進同一節：較晚發的取代較早的，兩筆互相註明', () => {
  const moves = [mv('a1', '國', MON, TUE, '2026-09-01'), mv('a2', '數', TUE, MON, '2026-09-01'), mv('b1', '數', TUE, WED, '2026-09-03'), mv('b2', '英', WED, TUE, '2026-09-03')];
  assert.equal(conflicts(moves), 1);
  const r = autoSupersede(input(moves));
  assert.deepEqual(r.replaced.map((x) => [x.loser.id, x.winner.id]), [['a1', 'b2']]);
  assert.equal(conflicts(r.moves), 0);
  assert.deepEqual(week(r.moves), ['國文', '英文', '數學', '物理']);
  const loser = r.moves.find((m) => m.id === 'a1');
  assert.equal(loser.autoReplacedBy.id, 'b2');
  assert.match(loser.autoReplacedBy.label, /9\/3 發第1張/);
  assert.deepEqual(r.moves.find((m) => m.id === 'b2').autoReplaces.map((x) => x.id), ['a1']);
  assert.ok(moves.every((m) => !m.cancelled && !m.autoReplacedBy), '原資料不動');
  const log = buildActualSchedule(input(r.moves)).moveLog.find((x) => x.id === 'a1');
  assert.equal(log.status, 'superseded');
  assert.equal(log.auto, true);
});

// 使用者 2026-12-30（Issue #273）：同一天發的單以後匯入的為準，不再看張次
test('先後：同一天發的單看匯入先後，不看張次', () => {
  const a = mv('x1', '國', MON, TUE, '2026-09-01', 2);
  const b = mv('y1', '英', WED, TUE, '2026-09-01', 3);
  assert.deepEqual(autoSupersede(input([b, a])).replaced.map((x) => x.loser.id), ['y1']);
  assert.deepEqual(autoSupersede(input([{ ...b, importSeq: 2 }, { ...a, importSeq: 1 }])).replaced.map((x) => x.loser.id), ['x1'], '匯入序號優先於清單位置');
  const c = { ...mv('z1', '英', WED, TUE, '2026-09-01', 2), sheetId: '乙#2@2026-09-01' };
  assert.deepEqual(autoSupersede(input([a, c])).replaced.map((x) => x.loser.id), ['x1'], '後匯入的取代先匯入的');
});

test('同一張單內部自己衝突、手動登記、使用者按過恢復：都不自動取代', () => {
  const same = [mv('s1', '國', MON, TUE, '2026-09-01'), mv('s2', '英', WED, TUE, '2026-09-01')];
  assert.equal(autoSupersede(input(same)).replaced.length, 0);
  const manual = [{ id: 'm1', subject: '國', from: { date: MON, period: '1' }, to: { date: TUE, period: '1' } }, mv('b1', '英', WED, TUE, '2026-09-03')];
  assert.equal(autoSupersede(input(manual)).replaced.length, 0);
  const kept = [mv('a1', '國', MON, TUE, '2026-09-01', 1, { keep: true }), mv('b1', '英', WED, TUE, '2026-09-03')];
  assert.equal(autoSupersede(input(kept)).replaced.length, 0);
});

test('取消一筆會讓舊換課鏈斷掉時，同一張舊單牽連的列一起取代', () => {
  const cycle = [mv('c1', '國', MON, TUE, '2026-09-01'), mv('c2', '數', TUE, WED, '2026-09-01'), mv('c3', '英', WED, MON, '2026-09-01')];
  const moves = [...cycle, mv('b1', '英', WED, THU, '2026-09-03'), mv('b2', '物', THU, WED, '2026-09-03')];
  const r = autoSupersede(input(moves));
  assert.equal(conflicts(r.moves), 0);
  assert.equal(buildActualSchedule(input(r.moves)).anomalies.filter((a) => a.severity === 'error').length, 0);
});

test('兩套算法讀同一份取代後的調課：判定與驗算一致', () => {
  const moves = [mv('a1', '國', MON, TUE, '2026-09-01'), mv('a2', '數', TUE, MON, '2026-09-01'), mv('b1', '數', TUE, WED, '2026-09-03'), mv('b2', '英', WED, TUE, '2026-09-03')];
  const base = { ...input(autoSupersede(input(moves)).moves), students: [{ id: 's', seat: 1, name: '虛構生' }], subjectSettings: { 國文: { credits: 1 }, 數學: { credits: 1 }, 英文: { credits: 1 }, 物理: { credits: 1 } },
    absences: [{ id: 'x', studentId: 's', date: TUE, period: '1', type: 'absent' }] };
  const result = computeClass(base);
  assert.equal(result.students[0].absences[0].subject, '英文');
  assert.equal(crossCheck(base, result).ok, true);
});

test('畫面資料：movesOf 回傳取代後的調課，原存檔不動；設 keep 恢復後回到同節多課', () => {
  const d = emptyData();
  d.semester = { ...SEM, label: '' };
  const c = newClass('甲班');
  c.students = [{ id: 's', seat: 1, name: '虛構生', studentNo: '' }];
  d.classes = [c]; d.currentClassId = c.id;
  const raw = [mv('a1', '國', MON, TUE, '2026-09-01'), mv('a2', '數', TUE, MON, '2026-09-01'), mv('b1', '數', TUE, WED, '2026-09-03'), mv('b2', '英', WED, TUE, '2026-09-03')];
  d.school.classes[c.classKey] = { className: '甲班', grade: null, homeroomTeacher: '', timetableVersions: [V], moves: raw };
  assert.equal(movesOf(d, c).find((m) => m.id === 'a1').autoReplacedBy.id, 'b2');
  assert.equal(autoSupersededOf(d, d.school.classes[c.classKey]).replaced.length, 1);
  assert.equal(compute(d, c, 1).anomalies.filter((a) => a.code === 'move_target_conflict').length, 0);
  raw[0].keep = true;
  assert.equal(movesOf(d, c).find((m) => m.id === 'a1').autoReplacedBy, undefined);
  assert.equal(compute(d, c, 2).anomalies.filter((a) => a.code === 'move_target_conflict').length, 1);
});
