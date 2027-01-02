import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { freezeOffsets, scrollState, clampX, wheelDx, revealX } from '../app/widetable.js';
import { appSource } from './helpers/app-source.js';

test('寬表格：前 N 欄固定的 left 位移是前面欄寬累加', () => {
  assert.deepEqual(freezeOffsets([80, 50, 90, 120, 100], 4), [0, 80, 130, 220]);
  assert.deepEqual(freezeOffsets([80], 3), [0]);
});

test('寬表格：判斷左右還有沒有內容（決定提示列、邊緣淡出、按鈕可不可按）', () => {
  assert.deepEqual(scrollState({ scrollLeft: 0, scrollWidth: 1000, clientWidth: 1000 }), { over: false, left: false, right: false });
  assert.deepEqual(scrollState({ scrollLeft: 0, scrollWidth: 1600, clientWidth: 1000 }), { over: true, left: false, right: true });
  assert.deepEqual(scrollState({ scrollLeft: 300, scrollWidth: 1600, clientWidth: 1000 }), { over: true, left: true, right: true });
  assert.deepEqual(scrollState({ scrollLeft: 600, scrollWidth: 1600, clientWidth: 1000 }), { over: true, left: true, right: false });
});

test('寬表格在收合區裡（可見寬 0）：不算右邊還有欄，展開後再量（Issue 476）', () => {
  assert.deepEqual(scrollState({ scrollLeft: 0, scrollWidth: 300, clientWidth: 0 }), { over: false, left: false, right: false });
  assert.match(readFileSync(new URL('../app/widetable.js', import.meta.url), 'utf8'), /new ResizeObserver\(\(\) => refresh\(box\)\)\.observe\(box\)/);
});

test('寬表格（v1.21.3）：水平位置夾在 0～可捲寬度；滾輪橫向或 Shift 才左右捲；鍵盤移到被固定欄蓋住的格子會捲出來', () => {
  assert.equal(clampX(-30, 1600, 1000), 0);
  assert.equal(clampX(900, 1600, 1000), 600);
  assert.equal(clampX(250.4, 1600, 1000), 250);
  assert.equal(clampX(100, 800, 1000), 0);
  assert.equal(wheelDx({ deltaX: 0, deltaY: 120 }), 0, '一般滾輪是上下捲整頁');
  assert.equal(wheelDx({ deltaX: 0, deltaY: 120, shiftKey: true }), 120);
  assert.equal(wheelDx({ deltaX: 40, deltaY: 10 }), 40);
  assert.equal(revealX(0, { cellLeft: 1100, cellRight: 1200, clientWidth: 1000, frozen: 200 }), 200, '格子在右邊看不到：捲到右緣對齊');
  assert.equal(revealX(500, { cellLeft: 550, cellRight: 650, clientWidth: 1000, frozen: 200 }), 350, '格子被固定欄蓋住：捲到固定欄右邊');
  assert.equal(revealX(300, { cellLeft: 600, cellRight: 700, clientWidth: 1000, frozen: 200 }), 300, '看得到就不動');
});

test('寬表格：全班每科細節固定座號、姓名、事曠累計（跨班時一班一張）；其他寬表固定識別欄', () => {
  const ov = readFileSync(new URL('../app/views/overview.js', import.meta.url), 'utf8');
  assert.match(ov, /<table class="mx compact" data-freeze="5">/);
  for (const [f, re] of [['leave.js', /leave-t" data-freeze/], ['attendance.js', /att-students stack" data-freeze="2"/], ['student.js', /stu-subj" data-freeze="1"/], ['deductions.js', /cal-grid" data-freeze="2"/]]) {
    assert.match(readFileSync(new URL(`../app/views/${f}`, import.meta.url), 'utf8'), re, f);
  }
  const main = appSource();
  assert.match(main, /enhanceWideTables\(root\)/);
});

test('學生頁「各科判定」的操作欄列印時整欄不印（Issue 474）', () => {
  const src = readFileSync(new URL('../app/views/student.js', import.meta.url), 'utf8');
  const table = src.slice(src.indexOf('stu-subj"'), src.indexOf('</table>', src.indexOf('stu-subj"')));
  assert.match(table, /<th class="no-print">操作<\/th>/);
  assert.doesNotMatch(table, /<th>操作|<td><\/td><\/tr>|class="td-end">/);
});
