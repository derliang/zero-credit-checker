// 第 2 項（v1.19）：行事曆年級並排（2026-12-29 起預設改逐筆清單）、適用範圍標籤可點、年級待確認、影響幾班、選一班只列適用的
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendarView } from '../app/views/calendar.js';
import { gradeUnsure } from '../app/views/deductions.js';
import { demoData } from '../app/demo.js';

const page = (ui = {}, cls = null) => { const d = demoData(); return String(calendarView({ data: d, rev: 1, ui: { variant: 'noExclusion', ...ui } }, cls ?? d.classes[0])); };

test('預設是逐筆清單（使用者 2026-12-29）；年級並排可切換：每列一天、欄是高一／高二／高三', () => {
  assert.match(page(), /data-action="cal-view" data-value="list" aria-pressed="true"/);
  assert.match(page(), /class="t cal-list stack"/);
  const s = page({ calView: 'grade' });
  assert.match(s, /<table class="t cal-grid"[^>]*>[\s\S]*<th>日期<\/th><th>高一<\/th><th>高二<\/th><th>高三<\/th>/);
  assert.match(s, /data-action="cal-view" data-value="grade" aria-pressed="true"/);
  assert.match(s, /class="cal-chip[^"]*" data-action="cal-edit"/);
  const list = page({ calView: 'list' });
  assert.match(list, /class="t cal-list stack"/);
  // 逐筆清單每列只有一顆「修改」（使用者 2027-01-01）：適用只是文字，其他動作進修改視窗
  assert.match(list, /data-label="適用">(全校|高[一二三])/);
  assert.match(list, /影響 \d+ 班/);
  const table = list.slice(list.indexOf('class="t cal-list stack"'), list.indexOf('</table>', list.indexOf('class="t cal-list stack"')));
  assert.deepEqual([...new Set([...table.matchAll(/<button[^>]*data-action="([^"]+)"/g)].map((m) => m[1]))].filter((a) => !['sort', 'ded-open', 'ui'].includes(a)).sort(), ['cal-edit', 'fx-date'].filter((a) => table.includes(`data-action="${a}"`)));
  assert.doesNotMatch(table, /data-action="(ded-set|ded-follow|cal-adopt|cal-untake|cal-del)"/);
});

test('看不出年級的匯入項目標「年級待確認」；寫明年級、全校或手動的都不標', () => {
  const ics = (label, extra = {}) => ({ label, source: 'ics:x', grades: null, classes: null, ...extra });
  assert.equal(gradeUnsure(ics('部分年級校外教學')), true);
  assert.equal(gradeUnsure(ics('選手培訓')), true);
  assert.equal(gradeUnsure(ics('高二校外教學')), false);
  assert.equal(gradeUnsure(ics('全校運動會')), false);
  assert.equal(gradeUnsure(ics('部分年級校外教學', { grades: [2] })), false);
  assert.equal(gradeUnsure({ label: '部分年級校外教學', source: 'manual:1' }), false);
  assert.equal(gradeUnsure(ics('部分年級校外教學', { edited: true })), false, '使用者改過就算確認了');
});

test('頁首選一班時只列適用這班的項目，可以展開看其他班的', () => {
  const d = demoData();
  const other = d.classes[0];
  d.school.calendar.dayMarks.push({ date: d.semester?.startDate ?? '2026-09-07', type: 'activity', label: '只給別班的活動', classes: ['不存在的班'], source: 'manual:t' });
  const s = String(calendarView({ data: d, rev: 1, ui: { variant: 'noExclusion', calView: 'list' } }, other));
  assert.doesNotMatch(s, /只給別班的活動/);
  assert.match(s, /只列適用 [^；]+ 的項目；另有 \d+ 筆不適用這班/);
  const all = String(calendarView({ data: d, rev: 1, ui: { variant: 'noExclusion', calView: 'list', calShowAll: true } }, other));
  assert.match(all, /只給別班的活動/);
});
