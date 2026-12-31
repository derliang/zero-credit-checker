// 欄名認不出來時，讓使用者指定哪一欄是什麼（#319，DESIGN.md §43 第 10 點；模擬頁 修正規則-欄名與略過.html ①）。
import { html } from '../ui.js';
import { USER_FIELDS } from '../../src/import/clean.js';
import { parseAttendanceDate } from '../../src/attendance/import.js';
import { columnFields, columnsReady, recognizedColumn } from '../readcols.js';

const KIND = { att: ['缺曠檔預覽', '缺曠記錄'], roster: ['名單預覽', '名單'] };

/** 範例值；日期欄的 Excel 序號換成民國日期 */
function sample(value, field) {
  const iso = field === 'date' && typeof value === 'number' && value > 30000 && value < 80000 ? parseAttendanceDate(value) : null;
  return iso ? `${Number(iso.slice(0, 4)) - 1911}/${iso.slice(5, 7)}/${iso.slice(8)}` : String(value);
}
const columnText = (c, field) => `${c.letter} 欄「${c.title}」${c.sample === '' ? '' : `・例 ${sample(c.sample, field)}`}`;

const hint = (kind, field) => (field === 'studentNo' || field === 'seat' ? '學號、座號至少一個' : (kind === 'att' && field === 'date') || (kind === 'roster' && field === 'name') ? '必填' : '可以不指定');

/** 還缺哪幾個必填欄 */
function missingText(state) {
  const has = (f) => recognizedColumn(state, f) != null;   // 只看內建認得的，指定中不改標題
  const out = [];
  if (state.kind === 'att' && !has('date')) out.push('日期');
  if (state.kind === 'roster' && !has('name')) out.push('姓名');
  if (!has('studentNo') && !has('seat')) out.push('學號或座號');
  return out.join('、') || '欄位';
}

export function columnsView(state) {
  const [title, what] = KIND[state.kind];
  const rows = columnFields(state.kind).map((field) => {
    const known = recognizedColumn(state, field);
    const label = USER_FIELDS[field];
    if (known != null) return html`<div class="col-pick"><span class="strong">${label}</span><span class="small">${columnText(known, field)}（已認出）</span></div>`;
    const chosen = state.chosen[field] ?? '';
    const taken = new Set(Object.entries(state.chosen).filter(([f]) => f !== field).map(([, t]) => t));
    return html`<div class="col-pick"><span class="strong">${label}</span><span class="small muted">${hint(state.kind, field)}</span>
      <span class="rule-pick-do"><select class="btn" data-action="col-pick" data-key="${field}" aria-label="${label}是哪一欄"><option value="">${field === 'date' || field === 'name' ? '請選欄位' : '沒有這一欄'}</option>${state.free.filter((c) => !taken.has(c.title)).map((c) => html`<option value="${c.title}" ${c.title === chosen ? 'selected' : ''}>${columnText(c, field)}</option>`)}</select>
      ${chosen ? html`<label class="check"><input type="checkbox" data-action="col-keep" data-key="${field}" ${state.keep[field] === false ? '' : 'checked'}> 以後都這樣</label>` : ''}</span></div>`;
  });
  return {
    title: `${title}：先指定欄位`,
    sub: state.fileName,
    pills: '',
    body: html`<div class="note warn"><strong>! 看不出哪一欄是${missingText(state)}</strong><br>指定後才讀得出${what}。標題列是第 ${state.headerRow + 1} 列。</div>${rows}`,
    note: '按套用前不會改動任何資料。',
    apply: html`<button class="btn primary" data-action="col-apply" ${columnsReady(state) ? '' : 'disabled'}>照這樣讀</button>`,
  };
}
