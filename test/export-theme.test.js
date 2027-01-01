// 匯出檔版型系統（DESIGN.md §35）：字型、字級下限、不拆頁、重印標題列、網頁列印
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildWarningSlip, renderWarningDocx, renderWarningXlsx, readZip } from '../src/report/index.js';
import { PT, SZ, FONT } from '../src/report/theme.js';

const files = (bytes) => new Map([...readZip(bytes)].map(([name, d]) => [name, new TextDecoder().decode(d.data ?? d)]));

// 虛構的預警單內容：rows 科、每科 days 節
const slip = (rows, days) => ({
  student: { name: '虛構生', seat: 1 }, className: '虛構班', termLabel: '虛構學期', homeroom: '', through: '2026-10-01', generatedAt: '2026-10-02', dataDates: '',
  headline: '提醒', periodText: '第 1～7 節', other: '', notes: ['說明'], held: [],
  subjects: Array.from({ length: Math.min(rows, 8) }, (_, i) => ({ subject: `科${i}`, total: 36, threshold: 12, counted: days, left: 0, ratio: '1%', level: 'safe', status: '注意' })),
  detail: Array.from({ length: rows }, (_, i) => ({ week: 1 + Math.floor(i / 5), date: `2026-${String(9 + Math.floor(i / 28)).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`, periods: Array.from({ length: Math.min(days, 7) }, (_, k) => String(k + 1)), subject: `科${i % 8}`, type: '曠課', count: Math.min(days, 7) })),
});


test('字級：五級加全校總表大字，最小 9pt', () => {
  assert.deepEqual(PT, { title: 18, head: 13, body: 11, dense: 10, note: 9, figure: 26 });
  assert.equal(SZ.note, 18);
});

test('Word 帶字型表（少了它，中文會掉成新細明體），任何字不小於 9pt', () => {
  for (const [rows, days] of [[3, 2], [8, 3], [24, 90]]) {
    const z = files(renderWarningDocx(slip(rows, days)));
    assert.match(z.get('word/fontTable.xml'), new RegExp(`w:name="${FONT}"`));
    assert.match(z.get('word/fontTable.xml'), /w:charset w:val="88"/);
    const xml = [...z].filter(([n]) => n.endsWith('.xml')).map(([, t]) => t).join('');
    for (const [, sz] of xml.matchAll(/<w:sz w:val="(\d+)"/g)) assert.ok(Number(sz) >= SZ.note, `w:sz ${sz}`);
  }
});

test('Excel 用同一套字型、字級不小於 9pt', () => {
  const styles = files(renderWarningXlsx(slip(8, 3))).get('xl/styles.xml');
  for (const [, sz] of styles.matchAll(/<sz val="([\d.]+)"/g)) assert.ok(Number(sz) >= PT.note, `sz ${sz}`);
  assert.match(styles, new RegExp(`<name val="(${FONT}|微軟正黑體)"/>`));
  assert.doesNotMatch(styles, /Calibri|PMingLiU|新細明體/);
});

test('附頁：表頭每頁重印，同一週的各列一起換頁', () => {
  const word = files(renderWarningDocx(slip(40, 7))).get('word/document.xml');
  assert.match(word, /<w:tblHeader\/>/);
  assert.match(word, /<w:keepNext\/>/);
});

test('網頁列印：A4、有頁碼、寬表不撐破紙寬、名單標題換頁重印', () => {
  const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
  assert.match(css, /@page \{ size: A4; margin: 15mm[^}]*@bottom-right \{ content: "第 " counter\(page\)/);
  assert.match(css, /\.page \.mx \{ width: 100% !important; min-width: 0 !important; \}/);
  assert.match(css, /\.page \.card\.ov-card > \.card-head[^{]*\{ display: table-header-group/);
  // 名單的列印規則要在檔尾，才蓋得過螢幕格線
  assert.ok(css.lastIndexOf('.ov-cards { display: block; }') > css.lastIndexOf('.ov-cards { display: grid'));
});
