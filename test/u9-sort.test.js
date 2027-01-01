// U9（DESIGN.md §53.4）：週次首欄直向合併、排序欄頭、調課紀錄欄位。全部虛構資料
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute } from '../app/model.js';
import { freshUi } from '../app/ui-state.js';
import { drawerView } from '../app/views/drawer.js';
import { officialModeOf } from '../src/constants.js';
import { html } from '../app/ui.js';
import { sortState, sortRows, mergesWeeks, sortHead, weekBodies } from '../app/weektable.js';

const data = demoData();
const rows = [
  { date: '2026-09-07', period: 2, s: '數學' },
  { date: '2026-09-08', period: 1, s: '國文' },
  { date: '2026-09-14', period: 1, s: '英文' },
];
const cols = { week: (x) => x.date, date: (x) => x.date, period: (x) => x.period, subject: (x) => x.s };
const render = (list, merge) => String(html`${weekBodies(data, list, { date: (x) => x.date, merge, row: (x, i) => ({ cells: html`<td>${x.s}</td>`, after: i === 0 ? [html`<tr><td>明細</td></tr>`, ''] : [] }) })}`);

test('同一週只寫一次週次，rowspan 含下面接的明細列；按非日期欄排序每列都寫', () => {
  const merged = render(rows, true);
  assert.equal((merged.match(/week-cell/g) ?? []).length, 2);
  assert.match(merged, /rowspan="3" data-label="週次">2</);
  const split = render(rows, false);
  assert.equal((split.match(/week-cell/g) ?? []).length, 3);
});

test('排序：預設日期由早到晚，可換欄與方向，只有週次、日期排序時合併', () => {
  assert.deepEqual(sortState({}, 'x'), { col: 'date', dir: 1 });
  assert.deepEqual(sortRows(rows, { col: 'date', dir: -1 }, cols).map((r) => r.date), ['2026-09-14', '2026-09-08', '2026-09-07']);
  assert.deepEqual(sortRows(rows, { col: 'period', dir: 1 }, cols).map((r) => r.date), ['2026-09-08', '2026-09-14', '2026-09-07']);
  assert.equal(mergesWeeks({ col: 'week' }), true);
  assert.equal(mergesWeeks({ col: 'subject' }), false);
  const th = String(sortHead({ x: 'date:1' }, 'x', 'date', '日期'));
  assert.match(th, /aria-sort="ascending"/);
  assert.match(th, /data-action="ui" data-key="x" data-value="date:-1"/);
});

test('明細抽屜缺曠紀錄：按假別排序時每列自己寫週次，按日期時一週只寫一次', () => {
  const app = { data, rev: 'drsort', ui: {} };
  const result = compute(data, data.classes[0], 'drsort');
  const st = [...result.students].sort((a, b) => b.absentTotal - a.absentTotal)[0];
  const subject = [...st.subjects].sort((a, b) => b.modes.broad.noExclusion.numerator - a.modes.broad.noExclusion.numerator)[0].subject;
  const draw = (drSort) => {
    const ui = { ...freshUi(), drawer: { student: st.student.id, subject }, ...(drSort ? { drSort } : {}) };
    const out = String(drawerView({ ...app, ui }, result, { variant: 'noExclusion', mode: officialModeOf(data.settings.officialMode), seatName: (x) => x.name, actions: () => '' }));
    return out.slice(out.indexOf('dr-days'), out.indexOf('</table>', out.indexOf('dr-days')));
  };
  const byType = draw('type:1');
  assert.equal((byType.match(/week-cell/g) ?? []).length, (byType.match(/<tr class="(nc)?">/g) ?? []).length);
  assert.match(byType, /aria-sort="ascending"><button[^>]*data-value="type:-1">假別 ▲/);
  assert.ok((draw().match(/week-cell/g) ?? []).length <= (byType.match(/week-cell/g) ?? []).length);
});
