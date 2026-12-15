// 重算的效能（#62）：缺曠結果共用、快取依班級分開（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { compute, engineInput } from '../app/model.js';

test('compute 只取一次缺曠匯入結果（引擎輸入與缺曠狀態共用）', () => {
  const d = demoData();
  const att = d.attendance;
  let reads = 0;
  // 沒有匯入時 attendanceFor 只讀一次 data.attendance 就返回：讀幾次＝取了幾次缺曠結果
  Object.defineProperty(d, 'attendance', { get() { reads++; return att; }, configurable: true, enumerable: true });
  const r = compute(d, d.classes[0], 'perf-1');
  assert.ok(r && !r.error);
  assert.equal(reads, 1);
  assert.ok(r.attendance && r.attendance.pending instanceof Map);
});

test('引擎輸入不受影響：engineInput 與 compute 用的是同一份請假', () => {
  const d = demoData();
  const input = engineInput(d, d.classes[0]);
  const r = compute(d, d.classes[0], 'perf-2');
  assert.ok(input.absences.length > 0);
  assert.equal(r.attendance.skippedManual, 0);
});

test('計算快取依班級分開：換班再換回來、資料版本沒變就不重算', () => {
  const d = demoData();
  const [a, b] = d.classes;
  const ra = compute(d, a, 'perf-3');
  compute(d, b, 'perf-3');
  d.currentClassId = b.id;   // 換班不是資料變動
  assert.equal(compute(d, a, 'perf-3'), ra);
  assert.notEqual(compute(d, a, 'perf-4'), ra);   // 資料版本變了才重算
});
