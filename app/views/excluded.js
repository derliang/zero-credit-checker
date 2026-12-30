// 檢核結果（全校／年級）的缺曠「不計入」：頁面上一張摘要卡，明細在右側抽屜（#261，2026-12-30 定案 1b）。
import { html, raw } from '../ui.js';
import { tally } from '../dashboard.js';
import { homeroomTag } from '../homeroom.js';
import { STATUS } from './student.js';
import { seatName } from './overview.js';
import { groupByDay } from './daygrid.js';

const reasonOf = (k) => ({ ...STATUS, deducted: '落在假日、考試等扣掉的節次', major: '重大變故事假（已選排除）' })[k] ?? k;
const md = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const sizeOf = (rows) => rows.reduce((n, c) => n + c.students.reduce((m, s) => m + s.list.length, 0), 0);

/** 有不計入紀錄的班與學生（暫停判定中的學生不列） */
function excludedRows(classes) {
  return classes.map((c) => ({
    id: c.id, name: c.name, cls: c.cls ?? c,
    students: c.students.flatMap((s) => (!s.pending && s.excluded?.length ? [{ who: seatName(s.student), list: s.excluded }] : [])),
  })).filter((c) => c.students.length);
}

/** 依原因分組，節數多的在前 */
function byReason(list) {
  const out = new Map();
  for (const x of list) (out.get(x.reason) ?? out.set(x.reason, []).get(x.reason)).push(x);
  return [...out].sort((a, b) => b[1].length - a[1].length);
}

/** 「9/8 第 3、4 節；10/2 第 5 節」 */
const datesText = (list) => groupByDay([...list].sort((a, b) => a.date.localeCompare(b.date) || Number(a.period) - Number(b.period)))
  .map(({ date, list: day }) => `${md(date)} 第 ${day.map((x) => x.period).join('、')} 節`).join('；');

const chips = (counts, total, on, action) => html`<div class="dr-menu ex-chips">${[['', '全部', total], ...counts.map(([k, n]) => [k, reasonOf(k), n])]
  .map(([k, label, n]) => html`<button type="button" class="cap${on === null && !k ? ' on' : ''}" data-action="${action}" data-reason="${k}"${on === null ? '' : raw(` aria-pressed="${k === on}"`)}>${label} ${n}</button>`)}</div>`;

const countsOf = (rows) => byReason(rows.flatMap((c) => c.students.flatMap((s) => s.list))).map(([k, xs]) => [k, xs.length]);

/** 摘要卡：缺曠紀錄＝計入＋不計入，下面是各原因（點了開抽屜並篩那個原因） */
export function excludedSummary(classes) {
  const rows = excludedRows(classes);
  if (!rows.length) return '';
  const excluded = sizeOf(rows);
  const counted = tally(classes).sum;
  return html`<section class="card ex-sum" aria-label="缺曠紀錄計入與不計入">
    <div class="ex-head">
      <div class="ex-nums"><span><small>缺曠紀錄</small><b>${counted + excluded}</b> 節</span><span aria-hidden="true">＝</span><span><small>計入</small><b>${counted}</b> 節</span><span aria-hidden="true">＋</span><span><small>不計入</small><b>${excluded}</b> 節</span></div>
      <button type="button" class="btn no-print" data-action="excl-open" data-reason="">看不計入明細 ›</button>
    </div>
    <div class="no-print">${chips(countsOf(rows), excluded, null, 'excl-open')}</div>
  </section>`;
}

/** ui.excl＝{ reason, cls }；右側抽屜，手機是整頁寬 */
export function excludedDrawer(app, classes) {
  const ex = app.ui.excl;
  if (!ex) return '';
  const all = excludedRows(classes);
  if (!all.length) return '';
  const picked = all.some((c) => c.id === ex.cls) ? ex.cls : '';
  const scoped = picked ? all.filter((c) => c.id === picked) : all;
  const reason = ex.reason ?? '';
  const counts = countsOf(scoped);
  if (reason && !counts.some(([k]) => k === reason)) counts.push([reason, 0]);
  const shown = scoped.map((c) => ({ ...c, students: c.students.map((s) => ({ ...s, list: reason ? s.list.filter((x) => x.reason === reason) : s.list })).filter((s) => s.list.length) })).filter((c) => c.students.length);
  return html`<div class="drawer-back no-print" data-action="excl-close"></div>
  <section class="drawer ex-drawer no-print" role="dialog" aria-modal="true" aria-labelledby="ex-title">
    <div class="row ex-top"><h2 id="ex-title" tabindex="-1">不計入明細・${sizeOf(shown)} 節</h2><button type="button" class="btn ghost sm" data-action="excl-close" aria-label="關閉不計入明細">✕</button></div>
    <div class="ex-filters">
      ${chips(counts, sizeOf(scoped), reason, 'excl-reason')}
      ${all.length > 1 ? html`<label><span class="small muted">班級</span><select data-action="excl-cls"><option value="">全部班級</option>${all.map((c) => html`<option value="${c.id}" ${c.id === picked ? raw('selected') : ''}>${c.name}</option>`)}</select></label>` : ''}
    </div>
    <div class="ex-scroll" tabindex="0" role="region" aria-label="不計入的紀錄">
      ${shown.length ? shown.map((c) => html`<h3 class="ex-cls"><span>${c.name}${homeroomTag(app.data, c.cls)}</span><span class="small muted">${sizeOf([c])} 節</span></h3>
        ${c.students.map((s) => html`<div class="ex-stu"><div class="ex-who"><b>${s.who}</b><span class="small muted">${s.list.length} 節</span></div>
          <div>${byReason(s.list).map(([k, xs]) => html`<div class="ex-why small"><span class="muted">${reasonOf(k)} ${xs.length}</span><span>${datesText(xs)}</span></div>`)}</div></div>`)}`) : html`<p class="small muted">這個班沒有這個原因的紀錄。</p>`}
    </div>
  </section>`;
}
