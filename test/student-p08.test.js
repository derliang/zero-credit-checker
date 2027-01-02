import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../app/views/student.js', import.meta.url), 'utf8');

test('學生頁照設計稿 P08：結論列放在姓名下，已達用紅色狀態列寫科數與分數', () => {
  assert.match(src, /bar\('danger'[\s\S]*科已達 1\/3（\$\{total\}要 0 分）/);
  assert.match(src, /bar\('warn'[\s\S]*科要預警/);
  assert.match(src, /各科都沒達提醒門檻/);
});

test('學生頁照設計稿 P08：右上兩顆下載按鈕，各科有缺課長條和 1/3 虛線', () => {
  assert.match(src, /data-action="slip-dl"[^>]*>\$\{fileLabel\('word', '預警單', 18\)\}/);
  assert.match(src, /data-action="report-summary"[^>]*>\$\{fileLabel\('word', '各科總表', 18\)\}/);
  // 長條 gapBar 和「離 1/3 多遠」圖卡共用（#427 U5），虛線畫在元件裡
  assert.match(src, /\$\{gapBar\(/);
  assert.match(readFileSync(new URL('../app/views/studentcharts.js', import.meta.url), 'utf8'), /gap-third/);
  assert.match(src, /缺課／應出席節數<span class="small muted">（虛線＝1\/3）<\/span>/);
  assert.doesNotMatch(src, /cols stu-main/);   // 匯出卡不再佔右側三分之一
});
