// #328 畫面：卡片、鎖定提示、報表暫定／正式
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { finalize, unfinalize } from '../app/final.js';
import { reportStatus, reportDatesText } from '../app/report.js';
import { finalCard } from '../app/views/finalcard.js';
import { readOnlyBar } from '../app/views/termview.js';
import { readOnlySafe } from '../app/terms.js';
import { freshUi } from '../app/ui.js';

const ok = [{ code: 'x', label: 'x', ok: true, detail: [] }];

test('定案前卡片逐項列出缺什麼、按鈕停用；定案後顯示鎖定與解除', () => {
  const data = demoData();
  data.operator = '承辦甲';
  const app = { data, rev: 1, ui: { ...freshUi() } };
  const before = String(finalCard(app, '115-1'));
  assert.match(before, /還差 \d+ 項/);
  assert.match(before, /data-action="final-do" disabled/);
  assert.match(before, /缺曠定案等待期/);
  finalize(data, ok);
  const locked = String(finalCard(app, '115-1'));
  assert.match(locked, /115-1 已最終定案/);
  assert.match(locked, /data-action="final-unlock"/);
  assert.match(String(readOnlyBar({ cur: '115-1', newest: '115-1', final: true })), /已最終定案/);
  assert.ok(readOnlySafe('final-unlock') && !readOnlySafe('final-do'));
});

test('報表抬頭：定案前暫定、定案後正式、解除重定案標版次', () => {
  const data = demoData();
  data.operator = '承辦甲';
  assert.match(reportStatus(data), /^暫定（資料截至 /);
  finalize(data, ok);
  assert.equal(reportStatus(data), '正式');
  assert.match(reportDatesText(data, (d) => d), /^正式・課表/);
  unfinalize(data, '補請假');
  assert.match(reportStatus(data), /^暫定/);
  finalize(data, ok);
  assert.equal(reportStatus(data), '正式（第 2 版）');
});
