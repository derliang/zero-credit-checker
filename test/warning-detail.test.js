import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { needsAppendix } from '../src/report/warning.js';
import { buildWarningSlip, renderWarningDocx, renderWarningXlsx, readZip } from '../src/report/index.js';
const unzipText = (bytes) => [...readZip(bytes).values()].map((d) => new TextDecoder().decode(d.data ?? d)).join('');

test('扣除清單的開關樣式不套到週課表圖例色塊（#116）', () => {
  const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /^\.sw\s*\{/m);
});

// 虛構的預警單內容
const slip = (rows, days) => ({
  student: { name: '虛構生', seat: 1 }, className: '虛構班', termLabel: '虛構學期', homeroom: '', through: '2026-10-01', generatedAt: '2026-10-02', dataDates: '',
  headline: '提醒', periodText: '第 1～7 節', other: '', notes: ['說明'], held: [],
  subjects: Array.from({ length: Math.min(rows, 8) }, (_, i) => ({ subject: `科${i}`, total: 36, threshold: 12, counted: days, left: 0, ratio: '1%', level: 'safe', status: '注意' })),
  detail: Array.from({ length: rows }, (_, i) => ({ week: 1 + Math.floor(i / 5), date: `2026-${String(9 + Math.floor(i / 28)).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`, periods: Array.from({ length: Math.min(days, 7) }, (_, k) => String(k + 1)), subject: `科${i % 8}`, type: '曠課', count: Math.min(days, 7) })),
});


test('日期明細列得下：留在第一頁，不另附頁（#134）', () => {
  const m = slip(6, 5);
  assert.equal(needsAppendix(m), false);
  assert.doesNotMatch(unzipText(renderWarningDocx(m)), /附頁/);
  const x = unzipText(renderWarningXlsx(m));
  assert.doesNotMatch(x, /附頁/);
  assert.match(x, /fitToHeight="1"/);
});

test('第一頁列不下：另附明細頁，全部日期都列出，不省略（#134）', () => {
  const m = slip(40, 7);
  assert.equal(needsAppendix(m), true);
  const word = unzipText(renderWarningDocx(m));
  const excel = unzipText(renderWarningXlsx(m));
  for (const text of [word, excel]) {
    assert.match(text, /缺曠日期明細（附頁）/);
    assert.doesNotMatch(text, /未列/);
    for (const d of m.detail) assert.ok(text.includes(`${Number(d.date.slice(5, 7))}/${Number(d.date.slice(8))}（`), d.date);
  }
  assert.match(word, /<w:pageBreakBefore\/>/);
  assert.match(excel, /fitToHeight="0"/);
  assert.match(excel, /日期明細附頁/);          // 附頁是獨立工作表
  assert.match(excel, /_xlnm\.Print_Titles/);    // 換頁重印標題列
});

test('預警單 Excel 欄寬用滿直向 A4，列印不必縮小（#133）', () => {
  const xml = unzipText(renderWarningXlsx(slip(6, 4)));
  // 欄寬換算像素（正黑體 11pt 數字寬約 8px），A4 直向、左右邊界 0.25 吋
  const px = [...xml.matchAll(/<col [^>]*width="([\d.]+)"/g)].reduce((n, x) => n + Math.round(Number(x[1]) * 8 + 5), 0);
  const printable = (8.27 - 0.5) * 96;
  assert.ok(px >= printable * 0.9 && px <= printable, String(px));
});
