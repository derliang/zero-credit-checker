// 「目前檢視／目前範圍」卡：大字寫範圍，旁邊用按鈕組切換。檢核結果與缺曠儀表板共用（DESIGN.md §4〈範圍卡〉）。
import { html, raw } from '../ui.js';
import { trackedClasses } from '../model.js';
import { gradeOfClass, GRADE_NAMES } from '../dashboard.js';

export function rangeCard({ eyebrow, title, label, controls, extra = '', level = 'h1' }) {
  return html`<section class="scope-card">
    <div><span class="lbl small muted">${eyebrow}</span><${raw(level)} class="scope-title">${title}</${raw(level)}></div>
    <nav class="scope-nav no-print" aria-label="${label}">${controls}</nav>
    ${extra}
  </section>`;
}

/** 檢核結果跨班時看哪幾班：某年級、自選幾班，或全部 0 學分檢核對象（選不到任何班就看全部） */
export function rangeClasses(data, range) {
  const all = trackedClasses(data);
  const hit = range?.grade != null ? all.filter((c) => gradeOfClass(data, c) === range.grade)
    : range?.ids ? all.filter((c) => range.ids.includes(c.id)) : all;
  return hit.length ? hit : all;
}

export function rangeName(data, ui, cls) {
  if (!ui.cross) return cls?.name ?? '';
  const n = rangeClasses(data, ui.range).length;
  if (ui.range?.grade != null) return `${GRADE_NAMES[ui.range.grade]}（${n} 班）`;
  if (ui.range?.ids) return `自選 ${n} 班`;
  return `全部 0 學分檢核對象（${n} 班）`;
}

/** 檢核結果的範圍卡：全部 0 學分檢核對象／某年級／某班／自選幾班 */
export function overviewRange(app, cls) {
  const { data, ui } = app;
  const tracked = trackedClasses(data);
  const grades = [1, 2, 3].filter((g) => tracked.some((c) => gradeOfClass(data, c) === g));
  const picking = ui.cross && !!ui.range?.ids;
  const btn = (kind, label, on, extra = '') => html`<button type="button" class="btn" data-action="range" data-kind="${kind}" ${extra} aria-pressed="${!!on}">${label}</button>`;
  const controls = html`
    ${tracked.length > 1 ? btn('all', '全部 0 學分檢核對象', ui.cross && ui.range?.grade == null && !ui.range?.ids) : ''}
    ${tracked.length > 1 ? grades.map((g) => btn('grade', GRADE_NAMES[g], ui.cross && ui.range?.grade === g, raw(`data-grade="${g}"`))) : ''}
    <label class="field">班級<select id="range-class" data-action="range-class">${ui.cross ? html`<option value="" selected>選班級…</option>` : ''}${data.classes.map((c) => html`<option value="${c.id}" ${!ui.cross && c.id === cls?.id ? raw('selected') : ''}>${c.name}${c.scope === 'none' ? '（不檢核）' : ''}</option>`)}</select></label>
    ${tracked.length > 1 ? btn('pick', '自選幾班', picking) : ''}`;
  const extra = picking ? html`<div class="scope-picks no-print" role="group" aria-label="勾選要看的班級">${tracked.map((c) => {
    const on = ui.range.ids.includes(c.id);
    return html`<button type="button" class="btn sm" data-action="range-pick" data-id="${c.id}" aria-pressed="${on}">${on ? '✓ ' : ''}${c.name}</button>`;
  })}</div>` : '';
  return rangeCard({ eyebrow: '檢核結果・目前範圍', title: rangeName(data, ui, cls), label: '切換檢核範圍', controls, extra, level: 'h2' });
}
