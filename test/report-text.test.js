// 報告與畫面的文字（Issue #91 第 9、10、12 項）。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceText, slipShort } from '../src/report/model.js';
import { weekSpan } from '../src/date.js';
import { computeClass } from '../src/index.js';
import { exportSubjectReport, readZip } from '../src/report/index.js';
import { demoInput, demoOptions } from '../examples/demo-input.js';

test('資料來源不露出行事曆與手動標記的內部代碼', () => {
  assert.equal(sourceText('ics:abc123@google.com:2026-10-12', '第一次段考'), '行事曆「第一次段考」 10/12');
  assert.equal(sourceText('ics:h1a2:2026-10-12', ''), '行事曆 10/12');
  assert.equal(sourceText('manual:m-77', '停課'), '手動標記');
  assert.equal(sourceText('學期設定：休業式', '休業式'), '學期設定：休業式');
  assert.equal(sourceText(undefined), '');
});

test('Word 的調課單號縮寫；認不得的原樣保留', () => {
  assert.equal(slipShort('高一甲#2@2026-09-01'), '9/1 發第2張');
  assert.equal(slipShort('高一甲#師1@2026-12-10'), '12/10 發第1張（教師聯）');
  assert.equal(slipShort('高一甲#3'), '第3張');
  assert.equal(slipShort('人工'), '人工');
  assert.equal(slipShort(''), '');
});

test('週次日期裁到學期內：休業式週畫面與報告同一個範圍', () => {
  const sem = { startDate: '2026-09-01', endDate: '2027-01-20' };
  assert.deepEqual(weekSpan('2027-01-18', sem), { first: '2027-01-18', last: '2027-01-20' });
  assert.deepEqual(weekSpan('2026-08-31', sem), { first: '2026-09-01', last: '2026-09-04' });
  assert.deepEqual(weekSpan('2026-10-05', sem), { first: '2026-10-05', last: '2026-10-09' });
});

test('實際產出的 Word、Excel 沒有 ics: 代碼', () => {
  const input = structuredClone(demoInput);
  input.dayMarks = input.dayMarks.map((m, i) => ({ ...m, source: `ics:uid-${i}@google.com:${m.date}` }));
  const out = exportSubjectReport(computeClass(input), { studentId: 'st01', subject: '數學', input, generatedAt: '2026-12-22T02:30:00Z', ...demoOptions });
  for (const file of [out.docx, out.xlsx]) {
    const xml = [...readZip(file.bytes).values()].map((b) => new TextDecoder().decode(b)).join('');
    assert.ok(!xml.includes('ics:uid-'));
    assert.ok(xml.includes('行事曆「'));
  }
});
