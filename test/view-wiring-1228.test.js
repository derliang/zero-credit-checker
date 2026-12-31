// 原始資料測試獨立複驗（2026-12-28）找到的兩類接線錯誤，改成通則檢查：
// 1. 畫面檔用到 src/constants.js 匯出的常數，卻沒有 import（瀏覽器要到那一列畫出來才會報錯，單元測試抓不到）。
// 2. 按鈕的處理靠 data-value 決定全選或全不選，畫面上卻有一顆沒帶 data-value 的同名按鈕（按「全選」反而清空）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as constants from '../src/constants.js';
import { appSource } from './helpers/app-source.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const appFiles = () => [
  ...readdirSync(new URL('../app/views', import.meta.url)).map((f) => `app/views/${f}`),
  ...readdirSync(new URL('../app', import.meta.url)).map((f) => `app/${f}`),
].filter((f) => f.endsWith('.js'));

test('畫面檔用到的常數都有 import 或自己宣告', () => {
  const names = Object.keys(constants).filter((n) => /^[A-Z][A-Z0-9_]+$/.test(n));
  const missing = [];
  for (const f of appFiles()) {
    const s = read(f);
    const imports = [...s.matchAll(/import\s*\{([^}]*)\}/g)].map((m) => m[1]).join(',');
    const imported = new Set(imports.split(',').map((x) => x.trim().split(/\s+as\s+/).pop()).filter(Boolean));
    const body = s.replace(/import\s*\{[^}]*\}\s*from\s*'[^']*';?/g, '');
    for (const n of names) {
      if (!new RegExp(`(?<![\\w.'"])${n}(?![\\w'"])`).test(body)) continue;
      if (imported.has(n) || new RegExp(`(?:const|let|function)\\s+${n}\\b`).test(body)) continue;
      missing.push(`${f}：${n}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('處理靠 data-value 分全選／全不選的按鈕，畫面上每一顆都要帶 data-value', () => {
  const main = appSource();
  const byValue = new Set([...main.matchAll(/(?:case |^ {2})'([^']+)':[^\n]*\bd\.value\s*\?/gm)].map((m) => m[1]));
  assert.ok(byValue.has('cal-pick-all'), '找得到行事曆全選的處理');
  const bad = [];
  for (const f of appFiles()) {
    for (const [tag] of read(f).matchAll(/<button\b[^>]*>/g)) {
      const a = tag.match(/data-action="([^"$]+)"/)?.[1];
      if (a && byValue.has(a) && !/data-value=/.test(tag)) bad.push(`${f}：${a}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('行事曆待確認用全站的全選／全不選', () => {
  const ded = read('app/views/deductions.js');
  assert.match(ded, /pickToggle\('cal-pick-all'/);
  assert.doesNotMatch(ded, /cal-pick-none|取消勾選/);

});

test('組整頁的字串相加不能多一個 +（多出的 + 會把對話框轉成數字，頁面印出 0 或 NaN）', async () => {
  const { readFileSync } = await import('node:fs');
  const main = appSource();
  assert.doesNotMatch(main, /\+\s*\+\s*String\(/);
});
