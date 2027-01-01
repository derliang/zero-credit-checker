// 缺席紀錄「一天一行」（使用者 2026-12-29）：週次、日期（附星期），後面第 0～9 節各一欄，格內填假別。
// 時間欄一律 週次→日期（星期）→節次（使用者 2027-01-01，DESIGN.md §53.4）。
// 缺曠檢核明細與學生頁請假紀錄共用。
import { html, raw, fmtDate, monthLabel } from '../ui.js';
import { ATTENDANCE_CODES } from '../../src/attendance/engine.js';
import { weekNo } from '../../src/weeks.js';
import { sortState, sortHead } from '../weektable.js';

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

/** 清單裡出現的月份（'YYYY-MM'，保持傳入順序） */
export const monthsOf = (days) => [...new Set(days.map((d) => d.date.slice(0, 7)))];
/** 目前選的月份；清單裡沒有這個月就當「全部」（換篩選、換假別後不會變成空表） */
export const pickedMonth = (days, value) => (monthsOf(days).includes(value) ? value : '');
/** 表上方的月份篩選（DESIGN §53.4）；只有一個月時不出現。key＝app.ui 的欄位名 */
export function monthFilter(days, key, current) {
  const months = monthsOf(days);
  if (months.length < 2) return '';
  const one = (value, text) => html`<label><input type="radio" name="${key}" value="${value}" data-action="ui-input" data-key="${key}" ${value === current ? raw('checked') : ''}><span>${text}</span></label>`;
  return html`<fieldset class="pick-radios day-months no-print"><legend class="small">月份</legend>${one('', '全部')}${months.map((m) => one(m, monthLabel(m)))}</fieldset>`;
}

/** 傳入順序中相鄰、同一週的日子併成一組；沒有週次的各自一組 */
function groupByWeek(days, week) {
  const out = [];
  for (const day of days) {
    const w = week(day);
    const last = out[out.length - 1];
    if (last && w !== '' && last.week === w) last.days.push(day);
    else out.push({ week: w, days: [day] });
  }
  return out;
}

/**
 * 週次欄直向合併：同一週的多天只寫一次週次（使用者 2027-01-01 定案 1b）。
 * @param {{ days, cell, week, month?, notes, head?, after?, rowAttrs? }} opt
 *   days＝groupByDay 的結果（全部月份）；month＝只顯示這個月（'' 全部），同一週另一個月的天數寫在週次格
 *   cell(record)→{ text, counted, title }；week(day)→週次或空；notes(day)→附註（html 或字串陣列）
 *   head(day)→日期格後面的東西；after(day, cols)→這一天下面要接的列（cols＝週次欄以外的欄數）；沒有就回 ''
 */
export function dayGrid({ days: given, cell, week = () => '', month = '', notes = () => [], head = () => '', after = () => '', rowAttrs = () => '', ui = null, sortKey = '' }) {
  // 排序只換方向：沒選過照傳入順序，選了就照日期由早到晚或由晚到早（同一週仍相鄰，週次照樣合併）
  const picked = sortKey && ui?.[sortKey] ? sortState(ui, sortKey).dir : 0;
  const days = picked ? [...given].sort((a, b) => a.date.localeCompare(b.date) * picked) : given;
  const extra = [...new Set(days.flatMap((d) => d.list.map((r) => String(r.period))))].filter((p) => !BASE.includes(p));
  const periods = [...BASE, ...extra];
  const cols = periods.length + 3;
  const shown = month ? days.filter((d) => d.date.startsWith(month)) : days;
  const elsewhere = (group) => {
    if (!month || group.week === '') return '';
    const other = days.filter((d) => !d.date.startsWith(month) && week(d) === group.week);
    return other.length ? html`<small>另 ${other.length} 天在 ${monthsOf(other).map(monthLabel).join('、')}</small>` : '';
  };
  const row = (day, weekCell) => {
    const at = new Map();
    for (const r of day.list) (at.get(String(r.period)) ?? at.set(String(r.period), []).get(String(r.period))).push(cell(r));
    return html`<tr ${rowAttrs(day)}>${weekCell}<td class="day-date"><span class="nw">${fmtDate(day.date)}</span>${head(day)}</td>${periods.map((p) => {
      const list = at.get(p) ?? [];
      return html`<td class="num ${list.length && !list.some((c) => c.counted) ? 'nc' : ''}">${list.map((c) => html`<span class="${c.counted ? 'strong' : 'muted'}" title="${c.title ?? ''}">${c.text}</span>`)}</td>`;
    })}<td class="l small muted">${notes(day).filter(Boolean).map((n) => html`<div>${n}</div>`)}</td></tr>`;
  };
  // 一週一個 tbody：合併格不會跨出去，週與週之間的粗線畫在 tbody 上
  return html`<div class="scroll"><table class="t day-grid" data-freeze="2">
    <thead><tr>${sortKey ? html`${sortHead(ui, sortKey, 'week', '週次', 'num')}${sortHead(ui, sortKey, 'date', '日期')}` : html`<th scope="col" class="num">週次</th><th scope="col">日期</th>`}${periods.map((p) => html`<th scope="col" class="num">${p}</th>`)}<th scope="col" class="l">附註</th></tr></thead>
    ${groupByWeek(shown, week).map((group) => {
      const rows = group.days.map((day) => ({ day, under: after(day, cols - 1) }));
      const span = rows.length + rows.filter((r) => r.under).length;
      const weekCell = html`<td class="num week-cell" rowspan="${span}"><b>${group.week}</b>${elsewhere(group)}</td>`;
      return html`<tbody class="week-group">${rows.map((r, i) => html`${row(r.day, i ? '' : weekCell)}${r.under}`)}</tbody>`;
    })}</table></div>`;
}

export const DAY_GRID_HINT = raw('<span class="small muted">數字是節次。灰底＝不計入 1/3，原因寫在附註。</span>');
