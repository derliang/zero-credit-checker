// 學期週曆（DESIGN.md §53.3；模擬頁 ui-第二輪 V6）：第 3 步行事曆頁的主圖，逐筆清單在另一個分頁。
// 寬螢幕橫向是週次、直向是星期；手機改成一週一列。資料在 app/weekcal.js。
import { html, fmtDate } from '../ui.js';
import { KINDS, hasSemester, calendarBlocks, semesterGrid, makeupDays, calendarPoint } from '../weekcal.js';
import { listEntries } from '../calendar-list.js';
import { localDate } from '../dashboard.js';
import { monthDay as md } from '../../src/date.js';
import { dayEntryList } from './deductions.js';
import { chartCard } from './chartcard.js';

const WEEKDAYS = ['週一', '週二', '週三', '週四', '週五'];
const TABS = [['week', '週曆'], ['list', '逐筆清單']];

/** 行事曆頁開哪一個分頁。有待確認的項目（要在清單上採用）或剛在清單上篩選過：開清單 */
export function calendarTab(app) {
  const ui = app.ui;
  if (ui.calMain) return ui.calMain;
  return ui.calView || ui.calType || ui.calGrade || listEntries(app.data).some((e) => e.pending) ? 'list' : 'week';
}

export const calendarTabs = (tab) => html`<div class="seg cal-main no-print" role="group" aria-label="行事曆的呈現方式">${TABS.map(([k, label]) => html`<button type="button" class="btn sm" data-action="ui" data-key="calMain" data-value="${k}" aria-pressed="${tab === k}">${label}</button>`)}</div>`;

export function weekCalendarCard(app, cls, scoped = {}) {
  const data = app.data;
  if (!hasSemester(data)) return '';
  const ui = app.ui;
  const real = scoped.cross ? null : data.classes.find((c) => c.id === cls?.id) ?? null;
  const blocks = calendarBlocks(data, { cls: real, grade: ui.cross ? ui.range?.grade ?? null : null });
  const weeks = semesterGrid(data);
  const today = localDate(new Date().toISOString());
  const narrow = !!globalThis.window?.matchMedia?.('(max-width: 719px)').matches;
  const [pickKey, pickDate] = String(ui.calDay || '').split('|');
  // 改過項目後年級的併法可能變了：找不到原來那一塊，就找含同一個年級的
  const pickedBlock = pickDate ? blocks.find((b) => b.key === pickKey) ?? blocks.find((b) => pickKey.startsWith('g') && b.key.includes(pickKey[1])) : null;

  const cell = (b, d, no) => {
    if (!d) return html`<td class="wk-out"></td>`;
    const now = d === today ? ' wk-today' : '';
    const hit = b.days.get(d);
    const value = `${b.key}|${d}`;
    const open = b === pickedBlock && d === pickDate;
    if (!hit) return html`<td class="wk-plain${now}" title="${fmtDate(d)}"></td>`;
    const what = `${fmtDate(d)}：${[...new Set(hit.items.map((e) => e.label || KINDS[hit.kind].name))].join('、')}（${KINDS[hit.kind].name}）`;
    return html`<td class="wk-${hit.kind}${now}"><button type="button" aria-pressed="${open}" aria-label="第 ${no} 週 ${what}" title="${what}" data-action="ui" data-key="calDay" data-value="${open ? '' : value}">${KINDS[hit.kind].mark}</button></td>`;
  };
  const wide = (b) => html`<div class="scroll"><table class="weekcal"><thead><tr><th scope="col">週次</th>${weeks.map((w) => html`<th scope="col" title="${md(w.monday)} 起">${w.no}</th>`)}</tr></thead>
    <tbody>${WEEKDAYS.map((name, i) => html`<tr><th scope="row">${name}</th>${weeks.map((w) => cell(b, w.dates[i], w.no))}</tr>`)}</tbody></table></div>`;
  const tall = (b) => html`<table class="weekcal tall"><thead><tr><th scope="col">週次</th>${WEEKDAYS.map((name) => html`<th scope="col">${name}</th>`)}</tr></thead>
    <tbody>${weeks.map((w) => html`<tr><th scope="row">${w.no}<span class="small muted"> ${md(w.monday)}</span></th>${w.dates.map((d) => cell(b, d, w.no))}</tr>${b === pickedBlock && w.dates.includes(pickDate) ? html`<tr class="wk-detail-row no-print"><td colspan="6">${detail()}</td></tr>` : ''}`)}</tbody></table>`;

  const detail = () => {
    const hit = pickedBlock?.days.get(pickDate);
    const week = weeks.find((w) => w.dates.includes(pickDate));
    if (!pickedBlock || !week) return '';
    return html`<div class="risk-detail no-print" role="status"><b>${pickedBlock.label}・第 ${week.no} 週 ${fmtDate(pickDate)}</b>
      ${hit ? dayEntryList(data, hit.items) : html`<p class="small muted">這一天沒有扣節的項目。</p>`}
      <button type="button" class="btn sm" data-action="cal-new" data-date="${pickDate}">＋ 在這天新增項目</button></div>`;
  };
  const makeup = makeupDays(data);
  // 明細緊接在點到的地方：手機在那一週底下，寬螢幕在那一塊底下
  const body = html`${blocks.map((b) => html`<div class="wk-block"><h3>${b.label}</h3>${narrow ? tall(b) : html`${wide(b)}${b === pickedBlock ? detail() : ''}`}</div>`)}
    <p class="small muted wk-legend">${Object.entries(KINDS).map(([k, v]) => html`<span><b class="wk-key wk-${k}">${v.mark}</b> ${v.name}</span>`)}<span class="no-print">點有字的格子看那天的項目、改上不上課。</span></p>
    ${real ? '' : html`<p class="small muted">只標全校與年級的項目；單一班級的調整，請在頁首「目前查看」選那一班看。</p>`}
    ${makeup.length ? html`<p class="small muted">補課日（不在週一到週五的格子裡）：${makeup.map((e) => fmtDate(e.date)).join('、')}</p>` : ''}`;
  return chartCard({ id: 'wkc', ui, title: `學期週曆（第 1～${weeks.length} 週）`, tabs: [{ key: 'week', label: '週曆', body, point: calendarPoint(data, blocks) }] });
}
