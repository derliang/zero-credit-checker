// 設定「不上課的類別」每類一列「算節數／不算節數」（使用者 2026-12-30）：只換介面，存法與判定不變。全部虛構資料。
import { app, cls, reset, run } from './helpers/action-ctx.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { settingsClick } from '../app/actions/settings.js';
import { settingsView } from '../app/views/settings.js';
import { allMarkTypes, compute, modeRulesOf } from '../app/model.js';
import { calRulesOf } from '../src/calendar-rules.js';

beforeEach(() => { reset(); app.ui.setTab = 'rules'; });

const page = () => String(settingsView(app, cls(), compute(app.data, cls(), ++app.rev)));
/** 畫面上那一類選中的那一顆 */
const picked = (type) => [...page().matchAll(/data-action="rule" data-mode="broad" data-type="([^"]+)" data-value="(1?)" aria-pressed="true"/g)]
  .filter((m) => m[1] === type).map((m) => (m[2] ? '算節數' : '不算節數'));
const set = (type, count) => run(settingsClick, 'rule', { d: { mode: 'broad', type, value: count ? '1' : '' } });
const totals = () => JSON.stringify(app.data.classes.map((c) => compute(app.data, c, ++app.rev).students.map((st) => st.subjects.map((s) => s.modes.broad))));

test('舊存檔的勾選照樣讀回來：列在清單裡的是「不算節數」，其餘「算節數」', () => {
  app.data.settings.modeRules = { broad: ['holiday', 'exam'], loose: [] };
  for (const type of Object.keys(allMarkTypes(app.data))) assert.deepEqual(picked(type), [['holiday', 'exam'].includes(type) ? '不算節數' : '算節數'], type);
  assert.doesNotMatch(page(), /type="checkbox"[^>]*data-action="rule"/);
});

test('二選一改的是同一份資料：改了再改回來，判定相同；按已選中的那一顆什麼都不動', () => {
  const before = totals();
  const stored = JSON.stringify(app.data.settings.modeRules);
  set('holiday', false);   // 預設就是不算節數
  assert.equal(JSON.stringify(app.data.settings.modeRules), stored);
  set('holiday', true);
  assert.deepEqual(picked('holiday'), ['算節數']);
  assert.ok(!app.data.settings.modeRules.broad.includes('holiday'));
  set('holiday', false);
  assert.deepEqual([...app.data.settings.modeRules.broad].sort(), JSON.parse(stored).broad.sort());
  assert.equal(totals(), before);
});

test('學生活動設為不算節數：關掉「學校活動一律照常上課」，以選擇為準', () => {
  assert.ok(calRulesOf(app.data.settings).activity);
  set('activity', false);
  assert.equal(calRulesOf(app.data.settings).activity, false);
  assert.ok(modeRulesOf(app.data).broad.includes('activity'));
  assert.deepEqual(picked('activity'), ['不算節數']);
});

test('全部不算節數、全部算節數', () => {
  const types = Object.keys(allMarkTypes(app.data));
  run(settingsClick, 'rule-all', { d: { value: '' } });
  assert.deepEqual([...modeRulesOf(app.data).broad].sort(), [...types].sort());
  run(settingsClick, 'rule-all', { d: { value: '1' } });
  assert.deepEqual(modeRulesOf(app.data).broad, []);
  assert.match(page(), /目前每一類都算節數/);
});
