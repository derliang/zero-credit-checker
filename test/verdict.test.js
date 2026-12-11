// 綜合判定（三種都達標／部分達標／都未達標）標準答案測試
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass, combinedVerdict } from '../src/index.js';
import { baseInput, subjectOf, studentSubject } from './fixtures.js';

// 數學（3學分×8週＝24）：放假 09/28、10/05 各扣 2 節，期中考 10/14 扣 1 節，模擬考 10/19 扣 2 節
//   全學期 24（需缺 8 節）、扣除假日 20（需缺 7 節：21≥20）、實際上課 17（需缺 6 節：18≥17）
const marks = [
  { date: '2026-09-28', type: 'holiday', label: '虛構紀念日' },
  { date: '2026-10-05', type: 'holiday', label: '虛構補假' },
  { date: '2026-10-14', type: 'exam', label: '期中考' },
  { date: '2026-10-19', type: 'mock', label: '模擬考' },
];
// 都落在沒被扣除的數學節次（W1～W3）
const slots = [
  ['2026-09-07', 1], ['2026-09-07', 2], ['2026-09-09', 3], ['2026-09-14', 1],
  ['2026-09-14', 2], ['2026-09-16', 3], ['2026-09-21', 1], ['2026-09-21', 2],
];
const mk = (n, patch = (a) => a) => {
  const x = baseInput({
    dayMarks: marks,
    absences: slots.slice(0, n).map(([date, period], i) => patch({ id: `v${i + 1}`, studentId: 's1', date, period, type: '曠課' }, i)),
  });
  delete x.totalBasis; // 學分×週數
  return computeClass(x);
};

test('總節數：實際上課 17、扣除假日 20、全學期 24', () => {
  assert.deepEqual(subjectOf(mk(0), '數學').totals, { narrow: 17, broad: 20, loose: 24 });
});

test('缺 5 節：都未達標', () => {
  const v = studentSubject(mk(5), '數學').verdict.noExclusion;
  assert.deepEqual(v, { status: 'none', label: '都未達標', reachedModes: [], disputed: false });
});

test('缺 6 節：部分達標（實際上課），標示有爭議', () => {
  const v = studentSubject(mk(6), '數學').verdict.noExclusion;
  assert.deepEqual(v, { status: 'partial', label: '部分達標（實際上課節數）', reachedModes: ['narrow'], disputed: true });
});

test('缺 7 節：部分達標（實際上課節數、應上課節數）', () => {
  const v = studentSubject(mk(7), '數學').verdict.noExclusion;
  assert.equal(v.label, '部分達標（實際上課節數、應上課節數）');
  assert.deepEqual(v.reachedModes, ['narrow', 'broad']);
});

test('缺 8 節：三種都達標（連全學期 8×3＝24≥24 也達標）', () => {
  const v = studentSubject(mk(8), '數學').verdict.noExclusion;
  assert.deepEqual(v, { status: 'all', label: '三種都達標', reachedModes: ['narrow', 'broad', 'loose'], disputed: false });
});

test('重大變故排除後，綜合判定分開計算', () => {
  const r = mk(8, (a, i) => (i === 7 ? { ...a, type: '事假', majorEvent: true } : a));
  const sr = studentSubject(r, '數學');
  assert.equal(sr.verdict.noExclusion.status, 'all');
  assert.equal(sr.verdict.majorExcluded.label, '部分達標（實際上課節數、應上課節數）');
});

test('學生總覽：各綜合判定的科目數', () => {
  const st = mk(8).students[0];
  // 6 科：數學三種都達標，其餘 5 科都未達標
  assert.deepEqual(st.summary.noExclusion, { all: 1, partial: 0, none: 5, no_sessions: 0 });
});

test('三種模式都沒有上課節數 → 無上課節數', () => {
  const z = { total: 0, reached: false, level: 'no_sessions' };
  const modes = { narrow: { noExclusion: z }, broad: { noExclusion: z }, loose: { noExclusion: z } };
  assert.equal(combinedVerdict(modes).status, 'no_sessions');
});
