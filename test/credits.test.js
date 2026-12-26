// 學分×週數（預設算法）標準答案測試。依據：高級中等學校學生學習評量辦法第5條
// 「每學期每週修習一節……為一學分」，故 全學期總修習節數（全學期）＝學分×週數，
// 扣除假日／實際上課再扣該科落在假日／考試等的節數。課表逐節計數保留作核對。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass, weeklyBreakdown } from '../src/index.js';
import { baseInput, T, subjectOf, studentSubject, codes } from './fixtures.js';

const creditInput = (o = {}) => {
  const x = baseInput(o);
  if (!('totalBasis' in o)) delete x.totalBasis; // 使用預設（credits）
  return x;
};

test('預設以學分×週數計：學分由課表推算（數學每週3節→3學分，8週→24）', () => {
  const r = computeClass(creditInput());
  assert.equal(r.meta.totalBasis, 'credits');
  assert.equal(r.meta.weeks, 8);
  const m = subjectOf(r, '數學');
  assert.equal(m.credits, 3);
  assert.equal(m.creditsSource, 'timetable');
  assert.equal(m.basis, 'credits');
  assert.deepEqual(m.totals, { narrow: 24, broad: 24, loose: 24 });
  assert.equal(subjectOf(r, '英文').totals.loose, 16);
  assert.equal(subjectOf(r, '物理').totals.loose, 8);
  // 單雙週科目無法推算學分 → 標錯誤並暫用逐節計數
  assert.deepEqual(codes(r.anomalies), ['credits_unknown', 'credits_unknown']);
  assert.equal(subjectOf(r, '美術').basis, 'slots');
  assert.equal(subjectOf(r, '美術').totals.loose, 4);
});

test('三模式：全學期＝學分×週數，扣除假日／實際上課扣除該科落在假日、考試的節數', () => {
  const r = computeClass(creditInput({
    dayMarks: [
      { date: '2026-09-28', type: 'holiday', label: '虛構紀念日' },
      { date: '2026-10-14', type: 'exam', label: '期中考' },
      { date: '2026-10-19', endDate: '2026-10-20', type: 'mock', label: '模擬考' },
    ],
    periodMarks: [{ date: '2026-10-26', periods: [2, 3], kind: 'activity', label: '校慶預演' }],
  }));
  // 數學 3×8=24；到校都算扣 09/28 兩節、10/14 考試 → 21；只算授課再扣 10/19 兩節、10/26 第2節 → 18
  assert.deepEqual(subjectOf(r, '數學').totals, { narrow: 18, broad: 21, loose: 24 });
  assert.deepEqual(subjectOf(r, '數學').deducted, { narrow: 6, broad: 3, loose: 0 });
  assert.deepEqual(subjectOf(r, '國文').totals, { narrow: 5, broad: 7, loose: 8 });
});

test('2 學分科目：16 節，缺 5 節未達標（還能缺 0 節），缺 6 節達標', () => {
  const tue = ['2026-09-08', '2026-09-15', '2026-09-22'];
  const mk = (n) => creditInput({
    absences: tue.flatMap((d) => [1, 2].map((p) => ({ date: d, period: p }))).slice(0, n)
      .map((x, i) => ({ id: `e${i + 1}`, studentId: 's1', type: '事假', ...x })),
  });
  const a = studentSubject(computeClass(mk(5)), '英文').modes.loose.noExclusion;
  assert.equal(a.total, 16);
  assert.equal(a.reached, false);
  assert.equal(a.remaining, 0);
  const b = studentSubject(computeClass(mk(6)), '英文').modes.loose.noExclusion;
  assert.equal(b.reached, true); // 6×3=18 ≥ 16
  assert.deepEqual(b.crossing, { absenceId: 'e6', date: '2026-09-22', period: '2', cumulative: 6 });
});

test('休業式那週不滿一週：預設零星週算整週（使用者 2026-12-11 定案）；舊算法 partialActual 仍可指定', () => {
  // 學期改為 09/07（一）～ 11/03（二）：第1～8週完整，第9週只有 11/02（一）、11/03（二）
  const sem = { startDate: '2026-09-07', endDate: '2026-11-03' };
  const v = [{ id: 'v1', startDate: '2026-09-07', endDate: '2026-11-03', cells: baseInput().timetableVersions[0].cells }];
  const d = computeClass(creditInput({ semester: sem, timetableVersions: v }));
  assert.equal(d.meta.weekRule, 'whole');
  assert.equal(d.meta.weeks, 9);
  // 數學 3×9＝27；物理 1×9＝9；英文 2×9＝18；國文 1×9＝9
  assert.equal(subjectOf(d, '數學').totals.loose, 27);
  assert.equal(subjectOf(d, '數學').creditFormula, '3學分×9週（含零星週1週，算整週）＝27');
  assert.equal(subjectOf(d, '物理').totals.loose, 9);
  assert.equal(subjectOf(d, '英文').totals.loose, 18);
  assert.equal(subjectOf(d, '國文').totals.loose, 9);
  // 整週算法本來就讓零星週多算，學分與課表一致時不列異常
  assert.ok(!d.anomalies.some((a) => a.code === 'total_basis_mismatch'));

  // 舊算法（2026-12-05 決定，已被推翻，保留供相容）：完整週×學分＋零星週依課表實際節數
  const r = computeClass(creditInput({ semester: sem, timetableVersions: v, weekRule: 'partialActual' }));
  assert.equal(r.meta.weeks, 9);
  assert.equal(r.meta.fullWeeks, 8);
  assert.equal(r.meta.weekRule, 'partialActual');
  // 數學 3×8 ＋ 第9週週一兩節 ＝ 26
  assert.equal(subjectOf(r, '數學').totals.loose, 26);
  assert.equal(subjectOf(r, '數學').creditFormula, '3學分×8完整週＋零星週第9週2節＝26');
  // 物理（週四）1×8 ＋ 0 ＝ 8；英文（週二）2×8 ＋ 2 ＝ 18；國文（週一）1×8 ＋ 1 ＝ 9
  assert.equal(subjectOf(r, '物理').totals.loose, 8);
  assert.equal(subjectOf(r, '英文').totals.loose, 18);
  assert.equal(subjectOf(r, '國文').totals.loose, 9);
  assert.ok(!r.anomalies.some((a) => a.code === 'total_basis_mismatch'));

  // 開學週不滿一週：09/09（三）開學 → 舊算法第1週只有週三～五，數學 1 節 ＋ 3×7 ＝ 22；預設整週 3×8＝24
  const sem2 = { startDate: '2026-09-09', endDate: '2026-10-30', weekOneMonday: '2026-09-07' };
  const r2 = computeClass(creditInput({ semester: sem2, weekRule: 'partialActual' }));
  assert.equal(subjectOf(r2, '數學').totals.loose, 22);
  assert.equal(subjectOf(r2, '英文').totals.loose, 14);
  const d2 = computeClass(creditInput({ semester: sem2 }));
  assert.equal(subjectOf(d2, '數學').totals.loose, 24);
  assert.equal(subjectOf(d2, '英文').totals.loose, 16);

  // 可選：指定行事曆週數 8 週
  const r8 = computeClass(creditInput({ semester: { ...sem, weekCount: 8 }, timetableVersions: v }));
  assert.equal(r8.meta.weeks, 8);
  assert.equal(subjectOf(r8, '數學').totals.loose, 24);
});

test('課表版本每週節數改變：無法推算學分 → 需人工設定；設定後以 學分×週數 計並提示與課表不符', () => {
  const versions = [
    { id: 'v1', startDate: '2026-09-07', endDate: '2026-10-04', cells: { 5: { 1: T('地理', '許老師') } } },
    { id: 'v2', startDate: '2026-10-05', endDate: '2026-10-30', cells: { 4: { 3: T('地理', '許老師') }, 5: { 2: T('地理', '許老師') } } },
  ];
  const r1 = computeClass(creditInput({ timetableVersions: versions }));
  assert.deepEqual(codes(r1.anomalies), ['credits_unknown']);
  assert.equal(subjectOf(r1, '地理').totals.loose, 12); // 暫用逐節計數 4+8

  const r2 = computeClass(creditInput({ timetableVersions: versions, subjectSettings: { 地理: { credits: 2 } } }));
  assert.equal(subjectOf(r2, '地理').creditsSource, 'settings');
  assert.equal(subjectOf(r2, '地理').totals.loose, 16); // 2×8
  assert.deepEqual(codes(r2.anomalies), ['total_basis_mismatch']);
});

test('調課不影響學分×週數的總節數；調到假日的節次照樣扣除', () => {
  const r = computeClass(creditInput({
    dayMarks: [{ date: '2026-09-28', type: 'holiday', label: '虛構紀念日' }],
    moves: [{ id: 'm9', subject: '數', from: { date: '2026-09-30', period: 3 }, to: { date: '2026-09-28', period: 5 } }],
  }));
  // 24 − (09/28 第1、2節 ＋ 調入的第5節) = 21
  assert.deepEqual(subjectOf(r, '數學').totals, { narrow: 21, broad: 21, loose: 24 });
});

test('學分設定不是整數 → 錯誤並暫用逐節計數', () => {
  const r = computeClass(creditInput({ subjectSettings: { 物理: { credits: 1.5 } } }));
  assert.ok(r.anomalies.some((a) => a.code === 'credits_unknown' && a.subject === '物理'));
  assert.equal(subjectOf(r, '物理').basis, 'slots');
});

test('週報表（學分制）：每週應上＝學分−該週扣除，合計＝總節數', () => {
  const r = computeClass(creditInput({
    semester: { startDate: '2026-09-07', endDate: '2026-11-03' },
    timetableVersions: [{ id: 'v1', startDate: '2026-09-07', endDate: '2026-11-03', cells: baseInput().timetableVersions[0].cells }],
    dayMarks: [{ date: '2026-10-08', type: 'holiday', label: '虛構假日' }], // 週四，物理
  }));
  const wb = weeklyBreakdown(r, 's1', '物理', 'broad');
  assert.equal(wb.basis, 'credits');
  // 第9週（11/02～03）沒有週四，但零星週算整週 → 應上 1 節
  assert.deepEqual(wb.rows.map((x) => x.sessions), [1, 1, 1, 1, 0, 1, 1, 1, 1]);
  assert.deepEqual(wb.rows.map((x) => x.allotted), [1, 1, 1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(wb.rows.map((x) => x.slotSessions), [1, 1, 1, 1, 0, 1, 1, 1, 0]);
  assert.equal(wb.totalSessions, 8); // 1×9 − 10/08假日1節
  assert.equal(subjectOf(r, '物理').totals.broad, 8);
});
