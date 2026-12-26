// 扣除項目可由使用者勾選（modeRules／markTypes）與開學、休業式不在週一或週五的標準答案測試
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass, DEFAULT_MODE_RULES } from '../src/index.js';
import { baseInput, subjectOf, codes } from './fixtures.js';

const creditInput = (o = {}) => {
  const x = baseInput(o);
  if (!('totalBasis' in o)) delete x.totalBasis;
  if (!('modeRules' in o)) delete x.modeRules;   // 這裡驗證的是預設扣除
  return x;
};

const marks = {
  dayMarks: [
    { date: '2026-09-28', type: 'holiday', label: '虛構紀念日' }, // 週一：數學 2
    { date: '2026-10-05', type: 'typhoon', label: '颱風停課' }, // 週一：數學 2
    { date: '2026-10-14', type: 'exam', label: '期中考' }, // 週三：數學 1
  ],
  periodMarks: [{ date: '2026-10-26', periods: [2], kind: 'activity', label: '校慶預演' }], // 週一第2節：數學 1
};

test('預設：只算授課扣放假、天災停課、考試、學校活動的節數；到校都算扣放假、天災停課、考試', () => {
  const r = computeClass(creditInput(marks));
  const m = subjectOf(r, '數學');
  assert.deepEqual(m.totals, { narrow: 18, broad: 19, loose: 24 });
  assert.deepEqual(m.deductedByType.narrow, { holiday: 2, typhoon: 2, exam: 1, activity: 1 });
  assert.deepEqual(m.deductedByType.broad, { holiday: 2, typhoon: 2, exam: 1 });
  assert.deepEqual(m.deductedByType.loose, {});
  assert.deepEqual(r.meta.modeRules, DEFAULT_MODE_RULES);
});

test('使用者自訂扣除項目：實際上課不扣考試、扣除假日也扣活動', () => {
  const r = computeClass(creditInput({
    ...marks,
    modeRules: { narrow: ['holiday', 'typhoon', 'activity'], broad: ['holiday', 'typhoon', 'activity'] },
  }));
  assert.deepEqual(subjectOf(r, '數學').totals, { narrow: 19, broad: 19, loose: 24 });
});

test('使用者新增自訂類別（校外教學），勾選後才扣除', () => {
  const extra = { markTypes: { fieldtrip: '校外教學' }, dayMarks: [{ date: '2026-10-12', type: 'fieldtrip', label: '高一校外教學' }] };
  const off = computeClass(creditInput(extra));
  assert.deepEqual(subjectOf(off, '數學').totals, { narrow: 24, broad: 24, loose: 24 });
  assert.equal(off.anomalies.length, 2); // 只有單雙週科目 credits_unknown，自訂類別本身不報錯
  const on = computeClass(creditInput({ ...extra, modeRules: { narrow: [...DEFAULT_MODE_RULES.narrow, 'fieldtrip'] } }));
  assert.deepEqual(subjectOf(on, '數學').totals, { narrow: 22, broad: 24, loose: 24 });
  assert.deepEqual(subjectOf(on, '數學').deductedByType.narrow, { fieldtrip: 2 });
});

test('扣除項目寫了未定義的類別 → 錯誤', () => {
  const r = computeClass(creditInput({ modeRules: { narrow: ['holiday', 'sports'] } }));
  assert.ok(r.anomalies.some((a) => a.code === 'mode_rule_unknown_type' && a.mode === 'narrow'));
});

test('開學在週三、休業式在週二：預設兩端零星週都算整週', () => {
  const r = computeClass(creditInput({
    semester: { startDate: '2026-09-09', endDate: '2026-10-27', weekOneMonday: '2026-09-07' },
  }));
  const m = subjectOf(r, '數學');
  assert.equal(m.totals.loose, 24); // 3×8
  assert.equal(m.slotTotals.loose, 21);
  assert.equal(m.creditFormula, '3學分×8週（含零星週2週，算整週）＝24');
  assert.equal(subjectOf(r, '英文').totals.loose, 16);
  assert.equal(subjectOf(r, '物理').totals.loose, 8);
  // 學分與課表一致（完整週×學分＋零星週課表節數＝逐節計數），不列 total_basis_mismatch
  assert.deepEqual(codes(r.anomalies), ['credits_unknown', 'credits_unknown']);
});

test('舊算法 partialActual：開學在週三、休業式在週二，兩端零星週都依課表實際節數', () => {
  // 09/09（三）開學、10/27（二）休業式；第1週 09/07 起算
  const r = computeClass(creditInput({
    semester: { startDate: '2026-09-09', endDate: '2026-10-27', weekOneMonday: '2026-09-07' },
    weekRule: 'partialActual',
  }));
  const m = subjectOf(r, '數學');
  // 第1週只有週三第3節 1 節；第2～7週完整 3×6＝18；第8週只有週一 2 節 → 21
  assert.equal(m.totals.loose, 21);
  assert.equal(m.slotTotals.loose, 21);
  assert.equal(m.creditFormula, '3學分×6完整週＋零星週第1週1節、第8週2節＝21');
  // 英文（週二2節）：第1週 0、6×2＝12、第8週週二 2 → 14
  assert.equal(subjectOf(r, '英文').totals.loose, 14);
  // 物理（週四）：第1週有 09/10 → 1、6、第8週 0 → 7
  assert.equal(subjectOf(r, '物理').totals.loose, 7);
  assert.deepEqual(codes(r.anomalies), ['credits_unknown', 'credits_unknown']);
});
