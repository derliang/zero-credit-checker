// 轉入、休學的學生遇到跨週調課（稽核 A1）。期望值都是手算的：在校日期上實際有幾節。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeClass } from '../src/index.js';
import { crossCheck } from '../src/crosscheck.js';
import { weeklyBreakdown } from '../src/engine.js';
import { rng } from './helpers/random-case.js';

// 8 個完整週：第 1 週 9/7、第 4 週 9/28、第 5 週 10/5、第 8 週 10/26（週一）。
// 數學週一、二、三第 1 節；英文週四第 2 節；音樂週五第 2 節
const cells = { 1: { 1: { subject: '數學' } }, 2: { 1: { subject: '數學' } }, 3: { 1: { subject: '數學' } }, 4: { 2: { subject: '英文' } }, 5: { 2: { subject: '音樂' } } };
const LEFT = { suspendFrom: '2026-10-05' };     // 第 5 週起休學
const JOINED = { enrolledFrom: '2026-10-05' };  // 第 5 週轉入
const ABSENT = ['2026-09-07', '2026-09-08', '2026-09-09', '2026-09-14'];   // 前兩週數學缺 4 節
const input = (enroll, moves = [], extra = {}) => ({
  semester: { startDate: '2026-09-07', endDate: '2026-10-30' },
  timetableVersions: [{ id: 'v1', startDate: '2026-09-07', endDate: '2026-10-30', cells }],
  subjectSettings: { 數學: { credits: 3 }, 英文: { credits: 1 }, 音樂: { credits: 1 } },
  ceremonies: { opening: false, closing: false },
  students: [{ id: 's1', seat: 1, name: '虛構生', ...enroll }],
  absences: ABSENT.map((date, i) => ({ id: `a${i}`, studentId: 's1', date, period: 1, type: '曠課' })),
  moves,
  ...extra,
});
const move = (id, from, to, more = {}) => ({ id, from: { date: from[0], period: from[1] }, to: { date: to[0], period: to[1] }, ...more });

/** 兩套算法各自算，結果要一致；回傳某科的到校都算 */
function run(inp, subject = '數學') {
  const result = computeClass(inp);
  const check = crossCheck(inp, result);
  assert.deepEqual(check.mismatches.map((m) => m.message), []);
  const x = result.students[0].subjects.find((s) => s.subject === subject);
  return { result, total: x.modes.broad.noExclusion.total, numerator: x.modes.broad.noExclusion.numerator, reached: x.verdict.noExclusion.status === 'reached' };
}

test('休學：不在校週的課調到在校週，應出席多 1 節（稽核 A1）', () => {
  const r = run(input(LEFT, [move('m', ['2026-10-05', 1], ['2026-10-01', 1])]));
  assert.equal(r.total, 13);
  assert.equal(r.numerator, 4);
  assert.equal(r.reached, false, '4×3＝12 < 13');
});

test('休學：在校週的課調到不在校週，應出席少 1 節', () => {
  const r = run(input(LEFT, [move('m', ['2026-09-28', 1], ['2026-10-08', 1])]));
  assert.equal(r.total, 11);
  assert.equal(r.reached, true);
});

test('轉入：方向相反的兩種跨週調課', () => {
  assert.equal(run(input(JOINED, [move('m', ['2026-09-28', 1], ['2026-10-08', 1])])).total, 13);
  assert.equal(run(input(JOINED, [move('m', ['2026-10-05', 1], ['2026-10-01', 1])])).total, 11);
});

test('兩科互換跨過休學日：兩科各自照在校日期上的節數', () => {
  const inp = input(LEFT, [move('a', ['2026-09-28', 1], ['2026-10-08', 2]), move('b', ['2026-10-08', 2], ['2026-09-28', 1])]);
  assert.equal(run(inp).total, 11);
  assert.equal(run(inp, '英文').total, 5);
  assert.equal(run(inp, '音樂').total, 4);
});

test('同一邊互調、連續調兩次、調到不計節次或假日：照最後落在哪裡', () => {
  const total = (moves, extra) => run(input(LEFT, moves, extra)).total;
  assert.equal(total([move('m', ['2026-09-28', 1], ['2026-10-01', 3])]), 12, '兩邊都在校');
  assert.equal(total([move('m', ['2026-10-05', 1], ['2026-10-15', 3])]), 12, '兩邊都不在校');
  assert.equal(total([move('a', ['2026-10-05', 1], ['2026-10-01', 1], { issuedDate: '2026-09-01' }), move('b', ['2026-10-01', 1], ['2026-10-15', 3], { issuedDate: '2026-09-02' })]), 12, '調進來又調出去');
  assert.equal(total([move('m', ['2026-10-05', 1], ['2026-10-01', 8])]), 12, '調到第 8 節');
  const holiday = (date) => ({ dayMarks: [{ date, type: 'holiday', label: '虛構假日' }] });
  assert.equal(total([move('m', ['2026-10-05', 1], ['2026-10-01', 3])], holiday('2026-10-01')), 12, '調到在校週的假日');
  assert.equal(total([move('m', ['2026-09-28', 1], ['2026-10-08', 3])], holiday('2026-10-08')), 11, '調到不在校週的假日');
});

test('部分週休學：照那一節最後落在哪一天', () => {
  const half = { suspendFrom: '2026-10-07' };   // 第 5 週的週三起：在校 12＋週一、二
  assert.equal(run(input(half)).total, 14);
  assert.equal(run(input(half, [move('m', ['2026-09-28', 1], ['2026-10-08', 1])])).total, 13);
  assert.equal(run(input(half, [move('m', ['2026-10-07', 1], ['2026-10-01', 1])])).total, 15);
});

test('每週明細跟著調課走，加總等於應出席節數；逐節計數本來就照日期', () => {
  for (const [from, to, total, week4] of [['2026-10-05', '2026-10-01', 13, 4], ['2026-09-28', '2026-10-08', 11, 2]]) {
    const { result } = run(input(LEFT, [move('m', [from, 1], [to, 1])]));
    const { rows } = weeklyBreakdown(result, 's1', '數學', 'broad', 'noExclusion');
    assert.equal(rows.reduce((n, w) => n + w.sessions, 0), total);
    assert.deepEqual(rows.map((w) => w.sessions), [3, 3, 3, week4, 0, 0, 0, 0]);
    assert.ok(rows.every((w) => w.notEnrolled >= 0));
    assert.equal(run(input(LEFT, [move('m', [from, 1], [to, 1])], { totalBasis: 'slots' })).total, total);
  }
});

test('隨機的跨週調課：和「把每一節課排出來、數在校日期」的直接算法相同', () => {
  const day = (n) => new Date(Date.UTC(2026, 8, 7) + n * 86400000).toISOString().slice(0, 10);
  const lessons = [];
  for (let w = 0; w < 8; w++) for (const [wd, row] of Object.entries(cells)) for (const [p, c] of Object.entries(row)) lessons.push({ date: day(w * 7 + Number(wd) - 1), period: Number(p), subject: c.subject });
  const R = rng(20261230);
  for (let n = 0; n < 300; n++) {
    const list = lessons.map((x) => ({ ...x }));
    // 目的地用沒排課的第 3～7 節，一節只放一堂
    const taken = new Set();
    const moves = [];
    for (let i = R.int(1, 8); i > 0; i--) {
      const x = R.pick(list);
      const to = { date: day(R.int(0, 7) * 7 + R.int(0, 4)), period: R.int(3, 7) };
      const key = `${to.date}#${to.period}`;
      if (x.moved || taken.has(key)) continue;
      taken.add(key);
      moves.push(move(`m${i}`, [x.date, x.period], [to.date, to.period]));
      Object.assign(x, to, { moved: true });
    }
    const off = new Set(Array.from({ length: R.int(0, 3) }, () => day(R.int(0, 7) * 7 + R.int(0, 4))));
    const a = day(R.int(1, 50)), b = day(R.int(1, 50));
    const enroll = R.pick([{ suspendFrom: a }, { enrolledFrom: a }, { suspendFrom: a < b ? a : b, suspendTo: a < b ? b : a }]);
    const here = (d) => !(enroll.enrolledFrom && d < enroll.enrolledFrom) && !(enroll.suspendFrom && d >= enroll.suspendFrom && (!enroll.suspendTo || d <= enroll.suspendTo));
    const inp = input(enroll, moves, { dayMarks: [...off].map((date) => ({ date, type: 'holiday', label: '虛構假日' })) });
    for (const subject of ['數學', '英文', '音樂']) {
      // 10/30 是休業式當天，下午（第 5 節起）沒有課
      const expected = list.filter((x) => x.subject === subject && here(x.date) && !off.has(x.date) && !(x.date === day(53) && x.period > 4)).length;
      assert.equal(run(inp, subject).total, expected, `第 ${n} 組 ${subject} ${JSON.stringify({ enroll, off: [...off], moves })}`);
    }
  }
});

test('單科明細每週表：跨週調課寫在那一週的附註（跨月拆列也在）', async () => {
  const { splitByMonth } = await import('../app/views/subject.js');
  const inp = input(LEFT, [move('m', ['2026-10-05', 1], ['2026-10-01', 1])]);
  const { result } = run(inp);
  const s = result.subjects.find((x) => x.subject === '數學');
  const { rows } = weeklyBreakdown(result, 's1', '數學', 'broad', 'noExclusion');
  const weeks = rows.map((w) => ({ week: w.week, monday: w.monday, allotted: w.allotted, broad: w.sessions, loose: w.sessions, ded: '', shiftNote: w.shifted ? `跨週調課移入 ${w.shifted}` : '', absences: [] }));
  const parts = splitByMonth(weeks, s, inp.students[0], inp.semester, { mode: 'broad', rules: result.meta.modeRules }).filter((w) => w.week === 4);
  assert.deepEqual(parts.map((w) => [w.broad, w.ded]), [[3, ''], [1, '跨週調課移入 1']]);
});
