// 檢核結果頁（表格優先）：資料狀態、摘要、手機學生清單（範例虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { compute, classView } from '../app/model.js';
import { freshUi } from '../app/ui.js';
import { overviewView } from '../app/views/overview.js';

const d = demoData();
const cls = d.classes[0];
const result = compute(d, cls, 1);
const view = classView(d, cls);
const render = (ui = {}) => String(overviewView({ data: d, rev: 1, ui: { ...freshUi(), ...ui } }, view, result));

test('全部通過時併成一條資料狀態，不另出判定前檢查卡', () => {
  const s = render();
  assert.match(s, /class="card status-card"[\s\S]*判定前檢查全部通過[\s\S]*調課已反映到[\s\S]*尚未匯入缺曠檔[\s\S]*待人工確認 \d+ 筆/);
  assert.ok(!s.includes('aria-label="判定前檢查"'));
});

test('手機學生清單：有警示的學生列出科目與缺課／總節數，其他收合', () => {
  const s = render();
  assert.match(s, /1 號 林一帆[\s\S]*數學[\s\S]*37／95[\s\S]*✕ 已達/);
  assert.match(s, /位沒有警示/);
  assert.ok(!s.includes('class="sline plain"'));
  assert.ok(render({ ovOthers: true }).includes('class="sline plain"'));
  assert.ok(!render({ onlyAlerts: true }).includes('位沒有警示'));
});

test('手機切到矩陣時不出學生卡', () => {
  assert.ok(!render({ mobileView: 'matrix' }).includes('class="card scard"'));
});
