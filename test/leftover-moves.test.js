// 學校重發調課單只改一部分：舊單剩下的列要提示、可一鍵取消，不可自動取消。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { leftoverMoves, buildActualSchedule } from '../src/schedule.js';
import { leftoverMovesOf, cancelMoves, applyMovesImport } from '../app/school.js';
import { emptyData, newClass, classView, compute } from '../app/model.js';
import { movesView } from '../app/views/moves.js';
import { freshUi } from '../app/ui.js';

const SEM = { startDate: '2026-08-31', endDate: '2026-10-30' };
// 週一第1節國文、週二數學、週三英文、週四物理
const V = { id: 'v', startDate: SEM.startDate, endDate: SEM.endDate, cells: { 1: { 1: { subject: '國文' } }, 2: { 1: { subject: '數學' } }, 3: { 1: { subject: '英文' } }, 4: { 1: { subject: '物理' } } } };
const [MON, TUE, WED, THU] = ['2026-09-07', '2026-09-08', '2026-09-09', '2026-09-10'];
const mv = (id, subject, from, to, issuedDate, extra = {}) => ({ id, subject, from: { date: from, period: '1' }, to: { date: to, period: '1' }, ...(issuedDate ? { issuedDate, sheetId: `甲1@${issuedDate}` } : {}), ...extra });
const SWAP = [mv('a1', '國', MON, TUE, '2026-09-01'), mv('a2', '數', TUE, MON, '2026-09-01')];
const PART = [mv('b1', '數', TUE, WED, '2026-09-03'), mv('b2', '英', WED, TUE, '2026-09-03')];
const input = (moves) => ({ semester: SEM, timetableVersions: [V], moves });
const ids = (list) => list.map((g) => g.moves.map((m) => m.id));
const week = (moves) => { const s = buildActualSchedule(input(moves)); return [MON, TUE, WED, THU].map((d) => s.days.get(d).get('1')?.subject ?? '—'); };
const cancel = (moves, ...which) => moves.map((m) => (which.includes(m.id) ? { ...m, cancelled: true } : m));

test('舊互換只重發一部分：指出剩下那筆，取消後就照新單', () => {
  const moves = [...SWAP, ...PART];
  const out = leftoverMoves(input(moves));
  assert.deepEqual(ids(out), [['a1']]);
  assert.deepEqual([out[0].date, out[0].period, [...out[0].subjects].sort()], [TUE, '1', ['國文', '英文'].sort()]);
  assert.deepEqual(week(cancel(moves, 'a1')), ['國文', '英文', '數學', '物理']);
  assert.ok(moves.every((m) => !m.cancelled), '只提示，不改資料');
});

test('舊循環剩兩筆：一起列出，只取消一筆會換別節撞課', () => {
  const cycle = [mv('c1', '國', MON, TUE, '2026-09-01'), mv('c2', '數', TUE, WED, '2026-09-01'), mv('c3', '英', WED, MON, '2026-09-01')];
  const moves = [...cycle, mv('b1', '英', WED, THU, '2026-09-03'), mv('b2', '物', THU, WED, '2026-09-03')];
  assert.deepEqual(ids(leftoverMoves(input(moves))), [['c1', 'c2']]);
  assert.deepEqual(week(cancel(moves, 'c1', 'c2')), ['國文', '數學', '物理', '英文']);
});

test('新單把舊單的一列取消，剩下那列撞到原課表：同樣提示', () => {
  const moves = [...SWAP, mv('b1', '數', TUE, MON, '2026-09-03', { cancelled: true, slipCancel: true })];
  assert.deepEqual(ids(leftoverMoves(input(moves))), [['a1']]);
});

test('沒有重發的跡象、整組重發、已取消、手動登記：都不提示', () => {
  // 兩張互不相干的單撞課：分不出誰對，不猜
  assert.deepEqual(leftoverMoves(input([mv('a1', '國', MON, TUE, '2026-09-01'), mv('b1', '英', WED, TUE, '2026-09-03')])), []);
  assert.deepEqual(leftoverMoves(input([...SWAP, mv('b1', '國', MON, WED, '2026-09-03'), mv('b2', '英', WED, TUE, '2026-09-03'), mv('b3', '數', TUE, MON, '2026-09-03')])), []);
  assert.deepEqual(leftoverMoves(input(cancel([...SWAP, ...PART], 'a1'))), []);
  assert.deepEqual(leftoverMoves(input([mv('m1', '國', MON, TUE), mv('m2', '英', WED, TUE)])), []);
});

function data() {
  const d = emptyData();
  d.semester = { ...SEM, label: '' };
  const c = newClass('甲班');
  c.students = [{ id: 's', seat: 1, name: '虛構生', studentNo: '' }];
  d.classes = [c]; d.currentClassId = c.id;
  d.school.classes[c.classKey] = { className: '甲班', grade: null, homeroomTeacher: '', timetableVersions: [V], moves: [...SWAP, ...PART].map((m) => ({ ...m, source: 'x.docx' })) };
  return { d, c };
}
const conflicts = (d, c) => compute(d, c, Math.random()).anomalies.filter((a) => a.code === 'move_target_conflict').length;

test('畫面提示一鍵取消；取消後判定不再暫停，重匯舊單不會復活', () => {
  const { d, c } = data();
  assert.equal(conflicts(d, c), 1);
  const html = String(movesView({ data: d, ui: freshUi(), rev: 1 }, classView(d, c), null));
  assert.match(html, /data-action="move-cancel-leftover"/);
  assert.match(html, /取消這 1 筆舊調課/);
  const [g] = leftoverMovesOf(d, c.classKey);
  assert.equal(cancelMoves(d, c.classKey, g.moves.map((m) => m.id)), 1);
  assert.equal(conflicts(d, c), 0);
  assert.deepEqual(leftoverMovesOf(d, c.classKey), []);
  assert.doesNotMatch(String(movesView({ data: d, ui: freshUi(), rev: 2 }, classView(d, c), null)), /move-cancel-leftover/);

  const preview = { sheets: [{ classKey: c.classKey, className: '甲班', id: '甲1@2026-09-01', issuedDate: '2026-09-01', moves: SWAP.map(({ id, subject, from, to }) => ({ id, subject, from, to })) }] };
  applyMovesImport(d, preview, { results: SWAP.map((m) => ({ moveId: m.id, status: 'ok', accepted: true })) }, { fileName: 'x.docx' });
  assert.equal(d.school.classes[c.classKey].moves.find((m) => m.id === 'a1').cancelled, true);
});

test('沒設定學期或沒有課表時不提示也不出錯', () => {
  const { d, c } = data();
  d.semester = { startDate: '', endDate: '' };
  assert.deepEqual(leftoverMovesOf(d, c.classKey), []);
  assert.deepEqual(leftoverMovesOf(d, '沒有這班'), []);
});
