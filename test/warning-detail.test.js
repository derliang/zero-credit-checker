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
  detail: Array.from({ length: rows }, (_, i) => {
    const items = Array.from({ length: days }, (_, k) => `${9 + Math.floor(k / 28)}/${(k % 28) + 1}(1)`);
    return { subject: `科${i % 8}`, type: '曠課', count: days, items, dates: items.join('、') };
  }),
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
  const m = slip(24, 90);
  assert.equal(needsAppendix(m), true);
  const word = unzipText(renderWarningDocx(m));
  const excel = unzipText(renderWarningXlsx(m));
  for (const text of [word, excel]) {
    assert.match(text, /缺曠日期明細（附頁）/);
    assert.doesNotMatch(text, /未列/);
    assert.ok(text.includes(m.detail[0].dates));
  }
  assert.match(word, /<w:pageBreakBefore\/>/);
  assert.match(excel, /fitToHeight="0"/);
  assert.match(excel, /<rowBreaks /);
});

test('預警單 Excel 欄寬用滿直向 A4，列印不必縮小（#133）', () => {
  const xml = unzipText(renderWarningXlsx(slip(6, 4)));
  const total = [...xml.matchAll(/<col [^>]*width="([\d.]+)"/g)].reduce((n, x) => n + Number(x[1]), 0);
  assert.ok(total >= 90 && total * 7 + 35 <= (8.27 - 0.8) * 96, String(total));
});
