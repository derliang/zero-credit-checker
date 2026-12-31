// 方塊、單選鈕、下拉選單只會觸發 change（main.js 的 click 處理對 input／select 直接略過），
// 所以畫面上每個這類欄位的 data-action，都要在 change 的處理裡有對應的 case，否則勾了沒有作用、重畫就跳回去。
// 對照表在 app/actions/index.js 的 CHANGE（#324）。
// （2026-12-28 原始資料測試：「行事曆判讀規則」的開關寫在 click 那邊，關掉規則沒有作用）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { appSource } from './helpers/app-source.js';
import { CHANGE } from '../app/actions/index.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

function changeCases(main) {
  const starts = [main.indexOf("root.addEventListener('change'"), main.indexOf('async function applyChange')].filter((i) => i >= 0);
  const src = starts.map((i) => main.slice(i, main.indexOf('\n}', i))).join('\n');
  return new Set([...src.matchAll(/case '([^']+)'/g)].map((m) => m[1]));
}

test('每個方塊、單選鈕、下拉選單的 data-action 都在 change 處理裡有對應', () => {
  // 動作模組的對照表＋main.js 裡還留著的 case
  const handled = new Set([...Object.keys(CHANGE), ...changeCases(appSource())]);
  assert.ok(handled.size > 20, '找得到 change 處理');
  const files = [...readdirSync(new URL('../app/views', import.meta.url)).map((f) => `app/views/${f}`), ...readdirSync(new URL('../app', import.meta.url)).map((f) => `app/${f}`)].filter((f) => f.endsWith('.js'));
  const missing = [];
  for (const f of files) {
    const s = read(f);
    for (const [tag] of s.matchAll(/<(?:input|select)\b[^>]*>/g)) {
      if (tag.startsWith('<input') && !/type="(checkbox|radio)"/.test(tag)) continue;
      const a = tag.match(/data-action="([^"$]+)"/)?.[1];
      if (a && !handled.has(a)) missing.push(`${f}：${a}`);
    }
  }
  assert.deepEqual(missing, []);
});
