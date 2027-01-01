// 缺席紀錄「一天一行」（使用者 2026-12-29）：週次、日期（附星期），後面第 0～9 節各一欄，格內填假別。
// 時間欄一律 週次→日期（星期）→節次（使用者 2027-01-01，DESIGN.md §53.4）。
// 缺曠檢核明細與學生頁請假紀錄共用。
import { html, raw, fmtDate, monthLabel } from '../ui.js';
import { ATTENDANCE_CODES } from '../../src/attendance/engine.js';
import { weekNo } from '../../src/weeks.js';

const CODE_OF = Object.fromEntries(Object.entries(ATTENDANCE_CODES).map(([code, type]) => [type, code]));
/** 格子裡的一個字（曠、事、病…）；不認得的假別寫全名 */
export const shortType = (type, fallback) => CODE_OF[type] ?? fallback ?? type;

const BASE = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
/** dayGrid 的 week：這一天是本學期第幾週；沒設開學日或早於第 1 週留白 */
export const semesterWeek = (data) => (day) => {
  const w = data.semester?.startDate ? weekNo(data, day.date) : 0;
  return w >= 1 ? w : '';
};

/** 依日期併成一天一筆（保持傳入順序） */
export function groupByDay(records) {
  const out = new Map();
  for (const r of records) (out.get(r.date) ?? out.set(r.date, []).get(r.date)).push(r);
  return [...out.entries()].map(([date, list]) => ({ date, list }));
}

/**
 * @param {{ days, cell, week, notes, head?, after?, rowAttrs?, label? }} opt
 *   days＝groupByDay 的結果；cell(record)→{ text, counted, title }；week(day)→週次或空；notes(day)→附註（html 或字串陣列）
 *   head(day)→日期格後面的東西；after(day, cols)→這一天下面要接的列
 */
export function dayGrid({ days, cell, week = () => '', notes = () => [], head = () => '', after = () => '', rowAttrs = () => '', monthRow }) {
  const extra = [...new Set(days.flatMap((d) => d.list.map((r) => String(r.period))))].filter((p) => !BASE.includes(p));
  const periods = [...BASE, ...extra];
  const cols = periods.length + 3;
  let last = '';
  const month = (day) => {
    const ym = day.date.slice(0, 7);
    if (ym === last) return '';
    last = ym;
    return monthRow ? monthRow(ym, cols) : html`<tr class="month-row"><th colspan="${cols}" scope="colgroup">${monthLabel(ym)}</th></tr>`;
  };
  return html`<div class="scroll"><table class="t day-grid" data-freeze="2">
    <thead><tr><th scope="col" class="num">週次</th><th scope="col">日期</th>${periods.map((p) => html`<th scope="col" class="num">${p}</th>`)}<th scope="col" class="l">附註</th></tr></thead>
    <tbody>${days.map((day) => {
      const at = new Map();
      for (const r of day.list) (at.get(String(r.period)) ?? at.set(String(r.period), []).get(String(r.period))).push(cell(r));
      return html`${month(day)}<tr ${rowAttrs(day)}><td class="num">${week(day)}</td><td class="day-date"><span class="nw">${fmtDate(day.date)}</span>${head(day)}</td>${periods.map((p) => {
        const list = at.get(p) ?? [];
        return html`<td class="num ${list.length && !list.some((c) => c.counted) ? 'nc' : ''}">${list.map((c) => html`<span class="${c.counted ? 'strong' : 'muted'}" title="${c.title ?? ''}">${c.text}</span>`)}</td>`;
      })}<td class="l small muted">${notes(day).filter(Boolean).map((n) => html`<div>${n}</div>`)}</td></tr>${after(day, cols)}`;
    })}</tbody></table></div>`;
}

export const DAY_GRID_HINT = raw('<span class="small muted">數字是節次。灰底＝不計入 1/3，原因寫在附註。</span>');
