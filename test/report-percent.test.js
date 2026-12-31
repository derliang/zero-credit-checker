// 匯出與列印的缺課比例寫法（使用者 2026-12-31：百分比取代「× 3」算式）。虛構資料：數學 3 學分 × 8 週＝24 節。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass } from '../src/index.js';
import { buildSubjectReport } from '../src/report/model.js';
import { renderDocx, renderXlsx, readZip } from '../src/report/index.js';
import { baseInput } from './fixtures.js';

const dec = new TextDecoder();
const MATH = [['2026-09-07', 1], ['2026-09-07', 2], ['2026-09-09', 3], ['2026-09-14', 1], ['2026-09-14', 2], ['2026-09-16', 3], ['2026-09-21', 1], ['2026-09-21', 2]];
function report(count) {
  const x = baseInput({ absences: MATH.slice(0, count).map(([date, period], i) => ({ id: `p${i}`, studentId: 's1', date, period, type: '曠課' })) });
  delete x.totalBasis;
  const model = buildSubjectReport(computeClass(x), { studentId: 's1', subject: '數學', input: x, generatedAt: '2026-12-22T02:30:00Z' });
  const xml = (bytes) => [...readZip(bytes)].filter(([n]) => n.endsWith('.xml')).map(([, d]) => dec.decode(d)).join('');
  return { model, doc: xml(renderDocx(model)), xlsx: xml(renderXlsx(model)) };
}

test('剛好三分之一：算式行與達標時間點寫百分比並達標，沒有「× 3」', () => {
  const { model, doc, xlsx } = report(8);
  const row = model.conclusion[0].rows[0];
  assert.equal(row.reached, true);
  assert.equal(row.formula, '缺 8 節 ÷ 應出席 24 節 ＝ 33.3%');
  assert.equal(row.percentText, '33.3%');
  assert.match(doc, /缺 8 節 ÷ 應出席 24 節 ＝ 33\.3%，達三分之一/);
  assert.match(doc, /全學期應出席節數，達三分之一即達標/);
  assert.match(xlsx, /÷ 應出席節數，達三分之一即達標/);
  assert.doesNotMatch(doc, /× 3/);
});

test('差一節：不達標，百分比無條件捨去', () => {
  const { model, doc } = report(7);
  const row = model.conclusion[0].rows[0];
  assert.equal(row.reached, false);
  assert.equal(row.formula, '缺 7 節 ÷ 應出席 24 節 ＝ 29.1%');
  assert.equal(row.percentText, '29.1%'); // 29.166…，表格與算式行同一個數字
  assert.ok(!doc.includes('，達三分之一</'));
  assert.doesNotMatch(doc, /× 3/);
});
