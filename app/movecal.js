// 調課週曆（DESIGN.md §53.3）的資料：週次 × 星期各有幾筆調課、幾筆待確認。純函式。
// 一筆調課算在原訂與改訂兩天（同一天只算一次），和「依日期」檢視看到的筆數一致；已取消、已被取代的不算。
import { weekdayOf, addDays } from '../src/date.js';
import { weekNo, weekMonday } from '../src/weeks.js';

const live = (r) => r.state !== 'cancelled' && r.state !== 'replaced';
const waiting = (r) => !!r.m.pending || r.state === 'conflict';
const datesOf = (r) => [...new Set([r.m.from?.date, r.m.to?.date].filter(Boolean))];

/** rows：moveRows 的結果。回傳 null＝沒有開學日或沒有可畫的調課 */
export function moveCalendar(data, rows) {
  if (!data.semester?.startDate) return null;
  const days = new Map();      // date → { n, wait }
  const weeks = new Map();     // 週次 → { n, wait }（跨兩天的同一筆只算一次）
  const classes = new Map();
  const bump = (map, key, r, seed = {}) => {
    const hit = map.get(key) ?? map.set(key, { ...seed, n: 0, wait: 0 }).get(key);
    hit.n++;
    if (waiting(r)) hit.wait++;
  };
  for (const r of rows.filter(live)) {
    const dates = datesOf(r).filter((d) => weekNo(data, d) >= 1);
    if (!dates.length) continue;
    for (const d of dates) bump(days, d, r);
    for (const w of new Set(dates.map((d) => weekNo(data, d)))) bump(weeks, w, r);
    bump(classes, r.k, r, { k: r.k, name: r.name });
  }
  if (!days.size) return null;
  const first = Math.min(...weeks.keys());
  const last = Math.max(...weeks.keys());
  const weekend = [...days.keys()].map(weekdayOf).filter((d) => d > 5);
  const columns = [1, 2, 3, 4, 5, ...[6, 7].filter((d) => weekend.includes(d))];
  const grid = [];
  for (let week = first; week <= last; week++) {
    const monday = weekMonday(data, week);
    grid.push({
      week, ...(weeks.get(week) ?? { n: 0, wait: 0 }),
      days: columns.map((wd) => { const date = addDays(monday, wd - 1); return { date, ...(days.get(date) ?? { n: 0, wait: 0 }) }; }),
    });
  }
  const peak = [...days].sort(([a, x], [b, y]) => y.n - x.n || y.wait - x.wait || a.localeCompare(b))[0];
  return {
    columns, grid,
    max: Math.max(...[...days.values()].map((x) => x.n)),
    peak: { date: peak[0], week: weekNo(data, peak[0]), weekday: weekdayOf(peak[0]), ...peak[1] },
    classes: [...classes.values()].sort((a, b) => b.n - a.n || b.wait - a.wait || a.name.localeCompare(b.name, 'zh-Hant', { numeric: true })),
  };
}
