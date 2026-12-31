// 介面清單補漏：第 1 條（刪除鈕最右）、第 9 條（九種假別固定列出）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('行事曆頁有資料時，刪除鈕走頁首的刪除欄位，不夾在一般按鈕中間', () => {
  const src = read('app/views/calendar.js');
  assert.match(src, /新增線上行事曆<\/button>`\], wipeButton\(app, 'calendar'\)\)\}/);
  assert.doesNotMatch(src, /ICS, true\)\}\$\{wipeButton/);
});

test('學生頁假別與節次檢核表固定列出九種假別', () => {
  const src = read('app/views/attendance.js');
  assert.match(src, /sortTypes\(\[\.\.\.FIXED_TYPES, \.\.\.own\.keys\(\)\]\)/);
  assert.match(src, /\.filter\(\(t\) => t\.total \|\| FIXED_TYPES\.includes\(t\.key\)\)/);
});
