// #302 剩下兩項：逐件處理抽屜、批次改適用年級。資料全部虛構。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { normalizeData } from '../app/model.js';
import { listEntries, pickKey, batchSetGrades } from '../app/calendar-list.js';

test('批次改適用年級：勾選的幾筆一起改；空陣列＝全校；其他筆不動', () => {
  const data = normalizeData(demoData());
  const rows = listEntries(data).filter((e) => !e.auto && !e.pending && e.ref.store !== 'fixed' && e.type !== 'makeup').slice(0, 2);
  assert.equal(rows.length, 2, '範例資料要有兩筆可改的行事');
  const keys = rows.map(pickKey);
  const others = listEntries(data).filter((e) => !keys.includes(pickKey(e))).length;
  const out = batchSetGrades(data, keys, [2]);
  assert.deepEqual(out, { done: 2, failed: 0 });
  for (const r of rows) {
    const now = listEntries(data).find((e) => e.date === r.date && e.label === r.label);
    assert.deepEqual(now.grades, [2]);
    assert.deepEqual(now.periods ?? null, r.periods ?? null);
  }
  assert.equal(listEntries(data).filter((e) => !rows.some((r) => r.date === e.date && r.label === e.label)).length, others);
});

test('批次改適用年級：待確認項目不因此被採用（採用要另外按「採用」）', () => {
  const data = normalizeData(demoData());
  data.school.calendar.pending = [{ date: '2026-10-01', type: 'holiday', label: '虛構待確認日', source: 'manual:pend-test' }];
  const row = listEntries(data).find((e) => e.pending);
  const out = batchSetGrades(data, [pickKey(row)], [2]);
  assert.deepEqual(out, { done: 0, failed: 0 });
  assert.equal(data.school.calendar.pending.length, 1);
  assert.equal(listEntries(data).filter((e) => e.label === '虛構待確認日' && !e.pending).length, 0);
});
