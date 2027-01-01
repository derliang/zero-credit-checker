// 以日期為列的表共用（DESIGN §53.4）：週次首欄直向合併、排序欄頭。按非日期欄排序時每列都寫週次、不合併。
import { html, raw } from './ui.js';
import { weekNo } from '../src/weeks.js';

export const weekOf = (data, date) => (data.semester?.startDate && date ? weekNo(data, date) : '');

/** 排序狀態存在 app.ui[key]＝「欄:1」或「欄:-1」；沒選過照日期由早到晚 */
export function sortState(ui, key, fallback = 'date') {
  const [col, dir] = String(ui[key] || '').split(':');
  return { col: col || fallback, dir: dir === '-1' ? -1 : 1 };
}
/** 週次、日期排序時同一週仍相鄰，可以合併 */
export const mergesWeeks = (state) => state.col === 'week' || state.col === 'date';

const compare = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a ?? '').localeCompare(String(b ?? ''), 'zh-Hant', { numeric: true }));
/** cols＝{ 欄代號: (x) => 排序值 }；同值照日期、節次 */
export function sortRows(list, state, cols) {
  const key = cols[state.col] ?? cols.date;
  const tie = (a, b) => compare(cols.date(a), cols.date(b)) || (cols.period ? compare(Number(cols.period(a)), Number(cols.period(b))) : 0);
  return [...list].sort((a, b) => compare(key(a), key(b)) * state.dir || tie(a, b) * (mergesWeeks(state) ? state.dir : 1));
}

export function sortHead(ui, key, col, label, cls = '') {
  const s = sortState(ui, key);
  const on = s.col === col;
  return html`<th scope="col" class="${cls}" aria-sort="${on ? (s.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" class="btn ghost sm" data-action="ui" data-key="${key}" data-value="${col}:${on && s.dir > 0 ? -1 : 1}">${label} ${on ? (s.dir > 0 ? '▲' : '▼') : '⇅'}</button></th>`;
}

/** 窄螢幕表頭收起（卡片列），改用下拉 */
export function sortPick(ui, key, options) {
  const s = sortState(ui, key);
  const now = `${s.col}:${s.dir}`;
  return html`<label class="field-inline leave-sort no-print"><span class="small muted">排序</span><select data-action="ui-input" data-key="${key}">${options.flatMap(([col, label]) => [[`${col}:1`, label], [`${col}:-1`, `${label}（反向）`]])
    .map(([value, text]) => html`<option value="${value}" ${value === now ? raw('selected') : ''}>${text}</option>`)}</select></label>`;
}

/**
 * 一週一個 tbody，週次格 rowspan＝這週實際列數（含下面接的明細列）。
 * @param row (x, i) => { attrs?, cells, after?: any[] }　cells＝週次格以外的 <td>；after＝接在下面的整列（colspan 不含週次欄）
 */
export function weekBodies(data, list, { date, row, merge = true }) {
  const groups = [];
  for (const x of list) {
    const week = weekOf(data, date(x));
    const last = groups[groups.length - 1];
    if (merge && last && week !== '' && last.week === week) last.list.push(x);
    else groups.push({ week, list: [x] });
  }
  let i = 0;
  return groups.map((g) => {
    const items = g.list.map((x) => row(x, i++));
    const span = items.reduce((n, it) => n + 1 + (it.after ?? []).filter(Boolean).length, 0);
    return html`<tbody class="week-group">${items.map((it, j) => html`<tr${it.attrs ? html` ${it.attrs}` : ''}>${j ? '' : html`<td class="num week-cell" rowspan="${span}" data-label="週次">${g.week}</td>`}${it.cells}</tr>${it.after ?? ''}`)}</tbody>`;
  });
}
