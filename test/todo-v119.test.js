// 第 10 項（v1.19）：待處理入口統一——頁首按鈕、側邊清單依步驟分組、步驟列反映所有未處理項目、下載前確認
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { flowStatus, STEPS } from '../app/flow.js';
import { issueStep, issueHref, openByStep } from '../app/issues.js';
import { todoButton, todoSide, openAskDialog } from '../app/views/shell.js';
import { demoData as sampleData } from '../app/demo.js';

const item = (extra) => ({ id: 'x', group: 'other', title: '項目', detail: '', status: 'open', students: new Set(), ...extra });

test('每件待處理依它要去處理的頁面歸到步驟（通案：看連結，沒有連結看分組）', () => {
  assert.equal(issueStep(item({ group: 'slip', href: '#/moves?move=a' })), 'moves');
  assert.equal(issueStep(item({ group: 'ready', href: '#/calendar' })), 'calendar');
  assert.equal(issueStep(item({ group: 'attendance', href: '#/leave' })), 'leave');
  assert.equal(issueStep(item({ group: 'ready', check: { code: 'moves_imported' } })), 'moves');
  assert.equal(issueStep(item({ group: 'ready', check: { code: 'timetable_missing' } })), 'timetable');
  assert.equal(issueHref(item({ group: 'other' })), '#/todo');
  const m = openByStep({ open: [item({ href: '#/moves' }), item({ href: '#/moves' }), item({ href: '#/leave' })] });
  assert.equal(m.get('moves').length, 2);
  assert.equal(m.get('leave').length, 1);
});

test('步驟列：有未處理項目的步驟標「N 件待處理」、狀態待處理，不打 ✓', () => {
  const d = sampleData();
  const base = flowStatus(d);
  const issues = { open: [item({ href: '#/calendar' }), item({ href: '#/calendar' }), item({ href: '#/timetable' })] };
  const f = flowStatus(d, undefined, issues);
  const cal = f.steps.find((s) => s.key === 'calendar');
  assert.equal(cal.state, 'attn');
  assert.equal(cal.summary, '2 件待處理');
  assert.equal(cal.open, 2);
  assert.equal(f.steps.find((s) => s.key === 'timetable').state, 'attn');
  assert.equal(f.open, 3);
  // 沒有未處理項目的步驟維持原本狀態
  const untouched = f.steps.find((s) => s.key === 'classes');
  assert.equal(untouched.state, base.steps.find((s) => s.key === 'classes').state);
  assert.equal(STEPS.length, f.steps.length);
});

test('頁首按鈕：有事橘色、沒事灰色；側邊清單依步驟分組、每件可以跳過去', () => {
  assert.doesNotMatch(String(todoButton({ open: [] })), /todo-btn has/);
  assert.match(String(todoButton({ open: [item()] })), /todo-btn has/);
  const issues = { open: [item({ title: '甲調課單：日期對不上', href: '#/moves?move=a' }), item({ title: '行事曆 2 筆待確認', href: '#/calendar' })] };
  const s = String(todoSide(issues, { stepOf: issueStep, hrefOf: issueHref }));
  assert.match(s, /待處理（2 件）/);
  assert.ok(s.indexOf('學期與行事曆') < s.indexOf('調課單'), '依步驟順序排');
  assert.match(s, /href="#\/moves\?move=a"[^>]*>甲調課單：日期對不上/);
  assert.match(String(todoSide({ open: [] }, { stepOf: issueStep, hrefOf: issueHref })), /目前沒有要處理的事/);
});

test('頁內不再畫「還有 N 件…」那一行；下載報告與總表前有未處理項目會先確認', () => {
  const main = appSource();
  assert.doesNotMatch(main, /nowLine/);
  for (const action of ["'report'", "'report-bundle'", "'pick-download'"]) {
    assert.match(main, new RegExp(`${action}: [^\\n]*\\{\\s+if \\(!officialOnly\\(\\) \\|\\| !confirmMoves\\(t\\) \\|\\| !confirmOpen\\(t\\)\\) return;`));
  }
  assert.match(main, /'report-summary': [^\n]*\{\s+if \(!confirmMoves\(t\) \|\| !confirmOpen\(t\)\) return;/);
  const dlg = String(openAskDialog({ ui: { openAsk: { list: [item({ title: 'A' }), item({ title: 'B' })] } } }));
  assert.match(dlg, /還有 2 件沒處理，仍要下載嗎？/);
  assert.match(dlg, /<li>A<\/li><li>B<\/li>/);
  assert.equal(String(openAskDialog({ ui: {} })), '');
});

// ───────── 第 14 項：明細頁記得從哪張名單來 ─────────
import { setListOrder, listNeighbours, noteListFrom } from '../app/listorder.js';
import { appSource } from './helpers/app-source.js';

test('學生頁的上一位／下一位照點進來的名單（可跨班）；不是從那張名單來的就不用', () => {
  const app = { ui: { from: { name: 'leave', hash: '#/leave' } } };
  setListOrder(app, [{ id: 's1', cls: 'A', name: '甲' }, { id: 's9', cls: 'B', name: '乙' }, { id: 's9', cls: 'B', name: '乙' }, { id: 's3', cls: 'A', name: '丙' }], '#/leave');
  const n = listNeighbours(app, 's9', 'B');
  assert.equal(n.prev.id, 's1');
  assert.equal(n.next.id, 's3');
  assert.equal(n.total, 3, '同一人只算一次');
  app.ui.from = { name: 'overview', hash: '#/overview' };
  assert.equal(listNeighbours(app, 's9', 'B'), null);
});

test('進明細頁記下來源名單；上一位／下一位、單科、週課表補登來回不蓋掉', () => {
  const app = { ui: {} };
  setListOrder(app, [{ id: 's1', cls: 'A', name: '甲' }, { id: 's2', cls: 'A', name: '乙' }], '#/leave');
  assert.equal(listNeighbours(app, 's1', 'A'), null, '還沒換過頁');
  noteListFrom(app, '#/leave', '#/student/s1?class=A');
  assert.equal(listNeighbours(app, 's1', 'A').next.id, 's2');
  for (const [from, to] of [['#/student/s1', '#/student/s2'], ['#/student/s2', '#/subject/s2/x'], ['#/subject/s2/x', '#/student/s2'], ['#/student/s2', '#/roll?student=s2'], ['#/roll?student=s2', '#/student/s2']]) noteListFrom(app, from, to);
  assert.equal(listNeighbours(app, 's2', 'A').prev.id, 's1');
  noteListFrom(app, '#/todo', '#/student/s1');
  assert.equal(listNeighbours(app, 's1', 'A'), null, '從別頁進來就不用那張名單');
  assert.match(appSource(), /noteListFrom\(app, new URL\(e\.oldURL\)\.hash, location\.hash\)/);
});

