// 影響區間判定：待確認事項只有在最好與最壞的結論不同時才暫停判定。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeClass } from '../src/engine.js';
import { applyHolds } from '../src/gate.js';
import { moveNotices } from '../src/move-notices.js';
import { applyRanges, moveItems, rangeText, uncertainNote } from '../src/uncertainty.js';
import { compute } from '../app/model.js';
import { demoData } from './helpers/demo-fixture.js';

const SEM = { startDate: '2026-08-31', endDate: '2026-10-30' };   // 週一、週二各 9 次
const V = { id: 'v', startDate: SEM.startDate, endDate: SEM.endDate, cells: { 1: { 1: { subject: '國文' } }, 2: { 1: { subject: '數學' } } } };
const [MON, TUE] = ['2026-09-07', '2026-09-08'];
const LATER = ['2026-09-14', '2026-09-21', '2026-09-28'];
// 週二的數學調到週一，週一原本的國文沒有調走 → 同節多課（暫算數學）
const MOVE = { id: 'm', subject: '數', from: { date: TUE, period: '1' }, to: { date: MON, period: '1' }, issuedDate: '2026-09-01', sheetId: '虛構單' };
const absences = (dates) => dates.map((date, i) => ({ id: `a${i}`, studentId: 's', date, period: '1', type: '曠課' }));

function run(dates, { moves = [MOVE], pending = [], dismissed = new Set() } = {}) {
  const input = { semester: SEM, timetableVersions: [V], moves, totalBasis: 'slots', ceremonies: { opening: false, closing: false }, students: [{ id: 's', name: '虛構生' }], absences: absences(dates) };
  const result = computeClass(input);
  applyRanges(result, input, moveItems(input, result, { pending, dismissed }));
  applyHolds(result);
  return { result, sr: (name) => result.students[0].subjects.find((x) => x.subject === name) };
}

test('同節多課但最壞也未達：不暫停，加註待確認，數字照目前算法，「還能再缺」取最壞', () => {
  const { sr } = run([MON, LATER[0]]);
  const s = sr('國文');
  assert.deepEqual(s.hold, []);
  const m = s.modes.broad.noExclusion;
  assert.deepEqual([m.numerator, m.total], [1, 8]);
  assert.deepEqual(s.range.broad.noExclusion, { numMin: 1, numMax: 2, totalMin: 8, totalMax: 9, state: 'safe' });
  assert.equal(m.remaining, 0);
  assert.equal(uncertainNote(s, 'broad'), '有 1 筆待確認，不影響結果');
});

test('最好未達、最壞已達：暫停判定，列出要確認哪一筆', () => {
  const { sr } = run([MON, LATER[0], LATER[1]]);
  const s = sr('國文');
  assert.equal(s.range.broad.noExclusion.state, 'open');
  assert.equal(s.hold.length, 1);
  assert.equal(s.hold[0].kind, 'range');
  assert.match(s.hold[0].message, /確認後即可定案：9\/7（一） 第 1 節 同節多課/);
  assert.equal(rangeText(s.range.broad.noExclusion), '最好 2／9 節（未達）、最壞 3／8 節（已達）');
});

test('最好也已達：判定已達，不暫停', () => {
  const { sr } = run([MON, ...LATER]);
  const s = sr('國文');
  assert.deepEqual(s.hold, []);
  assert.equal(s.modes.broad.noExclusion.reached, true);
  assert.equal(s.range.broad.noExclusion.state, 'reached');
  assert.match(uncertainNote(s, 'broad'), /最好的情況也已達 1\/3/);
});

test('按過「確認無誤」的同節多課不再算待確認', () => {
  const first = run([MON, LATER[0], LATER[1]]);
  const keys = new Set(moveNotices(first.result).map((n) => n.key));
  const { sr } = run([MON, LATER[0], LATER[1]], { dismissed: keys });
  assert.equal(sr('國文').range, undefined);
  assert.deepEqual(sr('國文').hold, []);
});

test('待確認（還沒套用）的調課：套用與不套用都算', () => {
  const pend = { ...MOVE, pending: true, pendingReason: '虛構原因' };
  const { sr } = run([MON, LATER[0], LATER[1]], { moves: [], pending: [pend] });
  const s = sr('國文');
  assert.deepEqual([s.modes.broad.noExclusion.numerator, s.modes.broad.noExclusion.total], [3, 9]);
  assert.equal(s.range.broad.noExclusion.numMin, 2);   // 套用後 9/7 那節算數學
  assert.equal(s.hold.length, 1);
});

test('行事曆待確認項目：扣與不扣都算，掛在受影響的科目上', () => {
  const data = demoData();
  const cls = data.classes[0];
  data.school.calendar.pending = [{ date: '2026-09-14', type: 'holiday', label: '虛構待確認假', source: '虛構行事曆' }];
  const result = compute(data, cls, 9001);
  const hits = result.students.flatMap((st) => st.subjects).filter((s) => s.uncertain?.some((i) => i.key.startsWith('calendar|')));
  assert.ok(hits.length > 0);
  assert.ok(hits.every((s) => s.uncertain.every((i) => i.title.includes('行事曆') || i.title.includes('節'))));
});
