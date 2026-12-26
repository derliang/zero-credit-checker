// 模擬考預設列為上課（使用者 2026-12-26）：新資料不扣模擬考，舊存檔讀進來改一次並提示。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass, DEFAULT_MODE_RULES } from '../src/index.js';
import { crossCheck } from '../src/crosscheck.js';
import { emptyData, normalizeData, DATA_VERSION } from '../app/model.js';
import { baseInput, subjectOf } from './fixtures.js';

const marks = [
  { date: '2026-10-14', type: 'exam', label: '期中考' },   // 週三：數學 1 節
  { date: '2026-10-19', type: 'mock', label: '模擬考' },   // 週一：數學 2 節
];

test('預設規則：模擬考不扣、考試要扣；兩套算法一致', () => {
  const input = baseInput({ dayMarks: marks });
  delete input.modeRules;
  delete input.totalBasis;
  const r = computeClass(input);
  // 3×8＝24，只扣考試 1 節；模擬考兩種算法都不扣
  assert.deepEqual(subjectOf(r, '數學').totals, { loose: 24, broad: 23, narrow: 23 });
  assert.deepEqual(crossCheck(input, r).mismatches, []);
  assert.ok(!DEFAULT_MODE_RULES.narrow.includes('mock'));
  assert.ok(DEFAULT_MODE_RULES.narrow.includes('exam'));
  assert.ok(!emptyData().settings.modeRules.narrow.includes('mock'));
});

const saved = (narrow, dataVersion = 4) => ({ ...emptyData(), dataVersion, settings: { ...emptyData().settings, modeRules: { narrow, broad: ['holiday'], loose: [] } } });

test('舊存檔：實際上課原本扣模擬考 → 改掉一次並記下要提示', () => {
  const d = normalizeData(saved(['holiday', 'exam', 'mock', 'activity']));
  assert.equal(d.dataVersion, DATA_VERSION);
  assert.deepEqual(d.settings.modeRules.narrow, ['holiday', 'exam', 'activity']);
  assert.equal(d.settings.mockNotice, true);
});

test('使用者改回扣模擬考後，重新讀檔不再改；本來就沒扣的不提示', () => {
  const again = normalizeData(saved(['holiday', 'mock'], DATA_VERSION));
  assert.deepEqual(again.settings.modeRules.narrow, ['holiday', 'mock']);
  assert.equal(again.settings.mockNotice, undefined);
  const none = normalizeData(saved(['holiday', 'exam']));
  assert.equal(none.settings.mockNotice, undefined);
});
