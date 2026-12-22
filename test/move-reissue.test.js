// 學校改調課時從原課表重發整組單（備註「更改」）：要取代舊單，不能當成再調「調進來的那一科」。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveMoves, buildActualSchedule } from '../src/schedule.js';
import { computeClass } from '../src/engine.js';
import { crossCheck } from '../src/crosscheck.js';
import { applyHolds } from '../src/gate.js';
import { applyMovesImport, confirmPendingMove } from '../app/school.js';

const SEM = { startDate: '2026-08-31', endDate: '2026-10-30' };
// 週一第1節國文、週二第1節數學、週三第1節英文、週四第1節物理
const V = { id: 'v', startDate: SEM.startDate, endDate: SEM.endDate, cells: { 1: { 1: { subject: '國文' } }, 2: { 1: { subject: '數學' } }, 3: { 1: { subject: '英文' } }, 4: { 1: { subject: '物理' } } } };
const [MON, TUE, WED, THU] = ['2026-09-07', '2026-09-08', '2026-09-09', '2026-09-10'];
const mv = (id, subject, from, to, issuedDate, extra = {}) => ({ id, subject, from: { date: from, period: '1' }, to: { date: to, period: '1' }, ...(issuedDate ? { issuedDate, sheetId: `甲#${issuedDate}` } : {}), ...extra });
const input = (moves, extra = {}) => ({ semester: SEM, timetableVersions: [V], moves, ceremonies: { opening: false, closing: false }, students: [{ id: 's', name: '虛構生' }], absences: [], ...extra });
const week = (moves) => { const s = buildActualSchedule(input(moves)); return Object.fromEntries([MON, TUE, WED, THU].map((d) => [d.slice(8), s.days.get(d).get('1')?.subject ?? null])); };
const FIRST = [mv('a1', '國', MON, TUE, '2026-09-01'), mv('a2', '數', TUE, MON, '2026-09-01')];

test('互換後重發成三節循環：從原課表算，不搬錯科目；第二套算法一致', () => {
  const again = [mv('b1', '國', MON, WED, '2026-09-03', { note: '更改' }), mv('b2', '英', WED, TUE, '2026-09-03'), mv('b3', '數', TUE, MON, '2026-09-03')];
  const moves = [...FIRST, ...again];
  assert.deepEqual(week(moves), { '07': '數學', '08': '英文', '09': '國文', 10: '物理' });
  const r = resolveMoves(moves);
  assert.deepEqual(moves.map((m) => r.get(m)?.status ?? 'live'), ['superseded', 'duplicate', 'live', 'live', 'live']);
  const inp = input(moves, { absences: [MON, TUE, WED].map((date, i) => ({ id: `x${i}`, studentId: 's', date, period: '1', type: '曠課' })) });
  const res = computeClass(inp);
  assert.deepEqual(res.students[0].absences.map((a) => a.subject), ['數學', '英文', '國文']);
  assert.ok(!res.anomalies.some((a) => a.code.startsWith('move_')));
  assert.equal(crossCheck(inp, res).ok, true);
  assert.deepEqual(week([...again, ...FIRST]), week(moves), '和匯入順序無關');
});

test('重發兩次：以最後一張為準', () => {
  const second = [mv('b1', '國', MON, WED, '2026-09-03'), mv('b2', '英', WED, MON, '2026-09-03'), mv('b3', '數', TUE, TUE, '2026-09-03')];
  const third = [mv('c1', '國', MON, THU, '2026-09-04'), mv('c2', '物', THU, MON, '2026-09-04'), mv('c3', '英', WED, WED, '2026-09-04')];
  assert.deepEqual(week([...FIRST, ...second, ...third]), { '07': '物理', '08': '數學', '09': '英文', 10: '國文' });
});

test('單據科目是調進來的那一科，或沒寫科目：仍是再調一次', () => {
  // 9/3 的單把週二第1節的「國」（9/1 調進來的）再調到週四
  for (const subject of ['國', undefined]) {
    const s = buildActualSchedule(input([...FIRST, mv('b1', subject, TUE, THU, '2026-09-03'), mv('b2', '物', THU, TUE, '2026-09-03')]));
    assert.equal(s.days.get(THU).get('1').subject, '國文');
    assert.equal(s.days.get(TUE).get('1').subject, '物理');
    assert.equal(s.days.get(MON).get('1').subject, '數學');
  }
});

test('重發單只改一部分、舊循環剩下的那筆：報同節多課並擋住相關科目，不猜', () => {
  const r = computeClass(input([...FIRST, mv('b1', '數', TUE, WED, '2026-09-03'), mv('b2', '英', WED, TUE, '2026-09-03')]));
  const a = r.anomalies.find((x) => x.code === 'move_target_conflict');
  assert.equal(a.severity, 'error');
  assert.deepEqual([...a.subjects].sort(), ['英文', '國文'].sort());
});

test('匯入的單科目與實際不符且沒確認：相關科目暫停判定；確認後放行；手動登記只提醒', () => {
  const run = (extra, issued = '2026-09-01') => { const r = computeClass(input([mv('z', '英', MON, '2026-09-11', issued, extra)])); applyHolds(r); return r; };
  const bad = run({});
  assert.equal(bad.anomalies.find((a) => a.code === 'move_subject_mismatch').severity, 'error');
  assert.deepEqual(bad.students[0].subjects.filter((s) => s.hold.length).map((s) => s.subject).sort(), ['國文', '英文'].sort());
  assert.equal(bad.moveLog[0].mismatch, true);
  for (const r of [run({ confirmed: true }), run({}, null)]) {
    assert.equal(r.anomalies.find((a) => a.code === 'move_subject_mismatch').severity, 'warning');
    assert.ok(r.students[0].subjects.every((s) => !s.hold.length));
  }
});

test('預覽勾過「依日期節次套用」的：記成已確認，重新匯入同一個檔不必再勾', () => {
  const d = { school: { sources: [], classes: { 甲: { className: '甲', moves: [] } } } };
  const preview = { sheets: [{ classKey: '甲', className: '甲', id: '甲#1', issuedDate: '2026-09-01', moves: [{ id: '甲#1-1', subject: '英', from: { date: MON, period: '1' }, to: { date: THU, period: '2' } }] }] };
  const check = { results: [{ moveId: '甲#1-1', status: 'mismatch', accepted: false, message: '不符' }] };
  applyMovesImport(d, preview, check, { confirmedIds: ['甲#1-1'], fileName: 'a.docx' });
  assert.equal(d.school.classes.甲.moves[0].confirmed, true);
  const n = applyMovesImport(d, preview, check, { fileName: 'a.docx' });
  assert.deepEqual([n.applied, n.pending], [1, 0]);
  assert.equal(d.school.classes.甲.moves[0].confirmed, true);
  assert.equal(d.school.classes.甲.moves[0].pending, undefined);
  // 舊存檔：已套用但沒有確認記號 → 按「確認套用」補上
  delete d.school.classes.甲.moves[0].confirmed;
  assert.equal(confirmPendingMove(d, '甲', '甲#1-1'), true);
  assert.equal(d.school.classes.甲.moves[0].confirmed, true);
});
