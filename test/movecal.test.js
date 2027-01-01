// 調課週曆：資料與畫面，全部虛構資料
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moveCalendar } from '../app/movecal.js';
import { moveCalCard } from '../app/views/movecal.js';

const data = { semester: { startDate: '2026-09-07', endDate: '2026-10-30' } };
const row = (from, to, extra = {}) => ({ k: 'a', name: '高一甲', state: 'applied', m: { from: { date: from, period: 1 }, to: { date: to, period: 2 } }, ...extra });
const rows = [
  row('2026-09-08', '2026-09-08'),
  { k: 'b', name: '高一乙', state: 'pending', m: { pending: true, from: { date: '2026-09-08' }, to: { date: '2026-09-16' } } },
  row('2026-09-09', '2026-09-09', { state: 'replaced' }),
  row('2026-09-10', '2026-09-10', { state: 'cancelled' }),
];

test('週曆：原訂與改訂兩天都算、同一天只算一次，取消與被取代不算', () => {
  const cal = moveCalendar(data, rows);
  assert.deepEqual(cal.grid.map((w) => [w.week, w.n, w.wait]), [[1, 2, 1], [2, 1, 1]]);
  assert.deepEqual(cal.grid[0].days.map((d) => d.n), [0, 2, 0, 0, 0]);
  assert.deepEqual([cal.peak.date, cal.peak.n, cal.peak.wait], ['2026-09-08', 2, 1]);
  assert.deepEqual(cal.classes.map((c) => [c.name, c.n]), [['高一乙', 1], ['高一甲', 1]]);
});

test('週曆：有週末的調課才多出六、日欄；沒開學日或沒調課不畫', () => {
  assert.deepEqual(moveCalendar(data, [row('2026-09-12', '2026-09-12')]).columns, [1, 2, 3, 4, 5, 6]);
  assert.equal(moveCalendar({ semester: {} }, rows), null);
  assert.equal(moveCalendar(data, []), null);
});

test('週曆卡：格子是按鈕、待確認寫 !n、下有重點', () => {
  const page = String(moveCalCard({ data, ui: {} }, rows, '全校'));
  assert.match(page, /調課週曆（全校）/);
  assert.match(page, /data-action="mv-cal-day" data-date="2026-09-08"/);
  assert.match(page, /!1/);
  assert.match(page, /第 1 週星期二/);
});
