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
  for (const t of ['ink', 'ground', 'surface', 'accent', 'on-accent', 'select', 'on-select', 'danger', 'on-danger', 'warn-soft', 'ok-soft']) {
    assert.ok(dark.includes(`--${t}:`), `深色缺 --${t}`);
  }
});

test('步驟圓圈只套在 span.num：表格的 td.num／th.num 是數字欄，不能被套成圓圈', () => {
  assert.deepEqual(css.match(/^\.num(?![\w-])[^{]*\{/gm) ?? [], []);
});

test('版面斷點只限螢幕：A4 直向約 718px，沒寫 screen 列印會變手機版面', () => {
  assert.deepEqual(css.match(/^@media \((?:min|max)-width[^{]*/gm) ?? [], []);
});
