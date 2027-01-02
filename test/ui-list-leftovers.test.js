// 介面清單補漏：第 1 條（刪除鈕最右）、第 9 條（九種假別固定列出）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appSource } from './helpers/app-source.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('行事曆頁有資料時，刪除鈕走頁首的刪除欄位，不夾在一般按鈕中間', () => {
  const src = read('app/views/calendar.js');
  assert.match(src, /\[onlineButton\(app\)\], wipeButton\(app, 'calendar'\)\)\}/);
  assert.doesNotMatch(src, /ICS, true\)\}\$\{wipeButton/);
});

test('學生頁假別與節次檢核表固定列出九種假別', () => {
  const src = read('app/views/attendance.js');
  assert.match(src, /sortTypes\(\[\.\.\.FIXED_TYPES, \.\.\.own\.keys\(\)\]\)/);
  assert.match(src, /\.filter\(\(t\) => t\.total \|\| FIXED_TYPES\.includes\(t\.key\)\)/);
});

test('全校總表檔名不標參考試算（內容一律依正式算法）', () => {
  assert.doesNotMatch(read('app/download.js'), /KIND_NAME\.school\}\$\{mark\}/);
});

test('換班時收掉停住的整張調課單；學生頁開自訂下載不沿用全校類勾選', () => {
  const src = appSource();
  assert.match(src, /'class-switch': \(\{ t \}\) => \{\r?\n\s*app\.ui\.sheetPin = null; app\.ui\.sheetOpen = \{\};/);
  assert.match(src, /filter\(\(k\) => !\['class', 'school', 'todo'\]\.includes\(k\)\)/);
});
