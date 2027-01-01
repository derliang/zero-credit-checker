// 調課週曆卡（DESIGN.md §53.3；模擬稿 V10）：深淺＝當天筆數，「!n」＝待確認；點一天，下面的調課紀錄只列那天。
import { html, raw, fmtDate } from '../ui.js';
import { chartCard, heatLevel } from './chartcard.js';
import { moveCalendar } from '../movecal.js';

const WEEKDAY = ['', '一', '二', '三', '四', '五', '六', '日'];
const waitTag = (n) => (n ? html` <span class="pill warn">!${n}</span>` : '');

export function moveCalCard(app, rows, scopeName) {
  const cal = moveCalendar(app.data, rows);
  if (!cal) return '';
  const f = app.ui.mvf ?? {};
  const picked = f.from && f.from === f.to ? f.from : '';
  const cell = (d) => (d.n
    ? html`<td class="heat${heatLevel(d.n, cal.max)}"><button type="button" class="cal-day" data-action="mv-cal-day" data-date="${d.date}" aria-pressed="${picked === d.date}" aria-label="${fmtDate(d.date)} 調課 ${d.n} 筆${d.wait ? `，${d.wait} 筆待確認` : ''}">${d.n}${waitTag(d.wait)}</button></td>`
    : html`<td><span class="muted" title="${fmtDate(d.date)}">·</span></td>`);
  const calendar = html`<table class="t move-cal">
    <thead><tr><th scope="col">週次</th>${cal.columns.map((d) => html`<th scope="col">${WEEKDAY[d]}</th>`)}<th scope="col">本週</th></tr></thead>
    <tbody>${cal.grid.map((w) => html`<tr><th scope="row">第 ${w.week} 週</th>${w.days.map(cell)}<td class="strong">${w.n || raw('<span class="muted">·</span>')}</td></tr>`)}</tbody></table>
    <p class="small muted">顏色越深當天調課越多；!n＝其中待確認筆數。點有數字的格子，下面只列那一天${picked ? '（再點一次取消）' : ''}。</p>`;
  const p = cal.peak;
  const tabs = [{ key: 'cal', label: '週曆', body: calendar, point: `第 ${p.week} 週星期${WEEKDAY[p.weekday]}（${fmtDate(p.date)}）調課最多，${p.n} 筆${p.wait ? `，其中 ${p.wait} 筆待確認` : ''}。` }];
  if (cal.classes.length > 1) {
    const top = cal.classes[0];
    tabs.push({
      key: 'classes', label: '各班筆數',
      body: html`<table class="t move-cal-classes"><thead><tr><th scope="col">班級</th><th scope="col" class="num">筆數</th><th scope="col" class="num">待確認</th></tr></thead>
        <tbody>${cal.classes.map((c) => html`<tr><th scope="row">${c.name}</th><td class="num">${c.n}</td><td class="num">${c.wait ? waitTag(c.wait) : '—'}</td></tr>`)}</tbody></table>`,
      point: `${top.name}調課最多，${top.n} 筆。`,
    });
  }
  return chartCard({ id: 'mvcal', ui: app.ui, title: `調課週曆（${scopeName}）`, tabs });
}
