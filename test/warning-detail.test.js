import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fitDetail } from '../src/report/warning.js';

const row = (subject, days) => ({ subject, items: Array.from({ length: days }, (_, i) => `9/${i + 1}(1)`) });

test('列數超過行數上限時，一行放得下的日期不刪（#115）', () => {
  const out = fitDetail(Array.from({ length: 14 }, (_, i) => row(`科${i}`, 5)), 13);
  assert.deepEqual(out.map((r) => r.omitted), new Array(14).fill(0));
});

test('佔兩行以上的列照樣從最早的日期省略', () => {
  const out = fitDetail([row('長', 30), ...Array.from({ length: 13 }, (_, i) => row(`科${i}`, 3))], 13);
  assert.ok(out[0].omitted > 0);
  assert.match(out[0].dates, /較早 \d+ 天未列/);
  assert.equal(out.slice(1).every((r) => r.omitted === 0), true);
});

test('扣除清單的開關樣式不套到週課表圖例色塊（#116）', () => {
  const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /^\.sw\s*\{/m);
});
