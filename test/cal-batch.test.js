// Issue 137：行事曆待確認可勾選多筆一起採用或刪除。只用虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { classView } from '../app/model.js';
import { listEntries, batchPending, pickKey } from '../app/calendar-list.js';
import { calendarView } from '../app/views/calendar.js';
import { freshUi } from '../app/ui.js';

const setup = () => {
  const data = demoData();
  // 這組測批次機制：示範的考試、活動要留在待確認，關掉「考試整天扣」「活動不扣」兩條判讀規則
  data.settings.calRules = { examWholeDay: false, activity: false };
  data.school.calendar.pending = ['甲', '乙', '丙'].map((n, i) => ({ date: `2026-11-0${i + 3}`, type: i < 2 ? 'exam' : 'activity', label: `示範${n}`, source: `ics:x${i}:2026-11-0${i + 3}`, reason: '示範' }));
  return data;
};
const pending = (data) => listEntries(data).filter((e) => e.pending);

test('批次採用、批次刪除：只動勾到的，順序不影響', () => {
  const data = setup();
  const keys = pending(data).map(pickKey);
  assert.deepEqual(batchPending(data, [keys[0], keys[2]], 'adopt'), { done: 2, failed: 0 });
  assert.deepEqual(pending(data).map((e) => e.label), ['示範乙']);
  assert.deepEqual(batchPending(data, pending(data).map(pickKey), 'delete'), { done: 1, failed: 0 });
  assert.equal(pending(data).length, 0);
  assert.ok(listEntries(data).some((e) => e.label === '示範甲' && !e.pending));
  assert.equal(listEntries(data).some((e) => e.label === '示範乙'), false);
});

test('清單有全選、依類型勾選，勾了才出現採用／刪除／不上課', () => {
  const data = setup();
  const app = { data, ui: freshUi(), rev: 1 };
  const page = () => String(calendarView(app, classView(data, data.classes[0])));
  assert.match(page(), /data-action="cal-pick-all" data-value="1"[^>]*>全選</);
  // #302：全選涵蓋清單裡每一列（不只待確認）
  const boxes = () => [...page().matchAll(/data-action="cal-pick" data-key="([^"]*)"/g)].map((m) => m[1]);
  assert.ok(boxes().length > 3);
  assert.match(page(), new RegExp(`共 ${boxes().length} 筆`));
  assert.match(page(), /data-action="cal-pick-type"/);
  assert.doesNotMatch(page(), /data-action="cal-batch-adopt"/);
  app.ui.calPicked = [pickKey(pending(data)[0])];
  assert.match(page(), /採用勾選的 1 筆/);
  assert.match(page(), /刪除勾選的 1 筆/);
  app.ui.calPicked = boxes();
  assert.match(page(), /data-action="cal-pick-all" data-value=""[^>]*>全不選</);
});
