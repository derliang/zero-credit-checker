// 深淺色：色碼只能寫在 tokens 定義裡，深色要覆寫實心底色的文字
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');

test('元件樣式不寫死色碼', () => {
  const body = css.replace(/^\s*(--[\w-]+\s*:[^;]*;\s*)+$/gm, '');
  assert.deepEqual(body.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [], []);
});

test('深色跟隨系統（只限螢幕），覆寫 DESIGN.md 列出的 tokens', () => {
  const dark = css.slice(css.indexOf('@media screen and (prefers-color-scheme: dark)'), css.indexOf('* { box-sizing'));
  for (const t of ['ink', 'ground', 'surface', 'accent', 'select', 'on-select', 'danger', 'on-danger', 'warn-soft', 'ok-soft']) {
    assert.ok(dark.includes(`--${t}:`), `深色缺 --${t}`);
  }
});

test('步驟圓圈只套在 span.num：表格的 td.num／th.num 是數字欄，不能被套成圓圈', () => {
  assert.deepEqual(css.match(/^\.num(?![\w-])[^{]*\{/gm) ?? [], []);
});

test('版面斷點只限螢幕：A4 直向約 718px，沒寫 screen 列印會變手機版面', () => {
  assert.deepEqual(css.match(/^@media \((?:min|max)-width[^{]*/gm) ?? [], []);
});

test('列印：寬表不撐縮整頁、週課表補登不印切換清單、課表壓在一頁', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
  const print = css.slice(css.indexOf('@media print {\n  .nav') >= 0 ? css.indexOf('@media print {\n  .nav') : css.indexOf('@media print {\r\n  .nav'));
  assert.match(print, /\.scroll > table\.t, \.scroll > table\.t th \{ min-width: 0 !important; \}/);
  assert.match(print, /\.roll-body\.student > \.roll-side, \.roll-copy, \.roll-help-m \{ display: none !important; \}/);
  assert.match(print, /\.tt \{[^}]*break-inside: avoid/);
  assert.match(print, /\.toolbar:has\(\[data-action="cal-filter"\]\) \{ display: none !important; \}/);
});

test('列印：缺曠學生清單超過畫面上限的人也要印出', () => {
  const view = readFileSync(new URL('../app/views/leave.js', import.meta.url), 'utf8');   // 畫面上唯一的學生名單
  const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
  assert.match(view, /<tbody>\$\{rows\.map\(\(r, i\) =>/);
  assert.match(view, /i >= size \? ' att-more'/);
  assert.match(view, /class="t stack leave-t"/);
  assert.match(css, /@media screen \{ table\.t > tbody > tr\.att-more \{ display: none; \} \}/);
});
