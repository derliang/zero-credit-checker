// 檢核結果看全校或某一年級時，上方多一列：年級或班級分布、找學生（設計稿第 11 項：缺曠儀表板併入檢核結果）。
import { html, raw } from '../ui.js';
import { dashboardData, tally, searchStudents, GRADE_NAMES, gradeOfClass, compareClassName } from '../dashboard.js';
import { trackedStudents, trackedClasses } from '../model.js';
import { STATUS } from './student.js';
import { seatName } from './overview.js';
import { rangeName } from './rangecard.js';
import { homeroomTag } from '../homeroom.js';

const enc = encodeURIComponent;
export const gradeHref = (g) => `#/overview?range=grade:${g}`;
export const classHref = (id) => `#/overview?class=${enc(id)}`;
export const SCHOOL_HREF = '#/overview?range=school';

/** 檢核結果上方的「全校 › 年級 › 班級」（#263）：上層可點回，目前這層不是連結。全校那一層不畫 */
export function scopeTrail(app, cls, cross) {
  const range = app.ui.range;
  const link = (href, text) => html`<a href="${href}" data-nav="root">${text}</a>`;
  const here = (text) => html`<b aria-current="page">${text}</b>`;
  let parts;
  if (cross) {
    if (!range) return '';
    parts = [link(SCHOOL_HREF, '全校'), here(rangeName(app.data, app.ui))];
  } else {
    if (trackedClasses(app.data).length < 2) return '';
    const g = gradeOfClass(app.data, cls);
    parts = [link(SCHOOL_HREF, '全校'), ...(g ? [link(gradeHref(g), GRADE_NAMES[g])] : []), here(cls.name)];
  }
  return html`<nav class="scope-trail no-print" aria-label="檢視範圍">${parts.map((x, i) => html`${i ? html`<span aria-hidden="true">›</span>` : ''}${x}`)}</nav>`;
}
export const stuHref = (s) => `#/student/${enc(s.student.id)}?class=${enc(s.classId)}`;

/** 已達、預警、其餘的比例條 */
function split(x) {
  const t = x.n - x.noData || 1;
  const w = (n) => `width:${(n / t) * 100}%`;
  return html`<div class="dash-split" aria-hidden="true"><i class="r" style="${w(x.reached)}"></i><i class="n" style="${w(x.near)}"></i><i class="s" style="${w(Math.max(0, x.n - x.noData - x.pending - x.reached - x.near))}"></i></div>`;
}

const reasonOf = (k) => ({ ...STATUS, deducted: '落在假日、考試等扣掉的節次', major: '重大變故事假（已選排除）' })[k] ?? k;
const md = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
/** 同一天併成一段：有科目寫「第 3 節 國文、第 4 節 英文」，沒科目寫「第 3、4 節」 */
function datesOf(xs) {
  const days = new Map();
  for (const x of [...xs].sort((a, b) => a.date.localeCompare(b.date) || Number(a.period) - Number(b.period))) {
    if (!days.has(x.date)) days.set(x.date, []);
    days.get(x.date).push(x);
  }
  // 「第 3 節」裡用不換行空格，窄螢幕不會斷成「第 3／節」
  const NB = '\u00a0';
  return [...days].map(([d, list]) => `${md(d)} ${list.some((x) => x.subject)
    ? list.map((x) => `第${NB}${x.period}${NB}節${x.subject ? ` ${x.subject}` : ''}`).join('、')
    : `第${NB}${list.map((x) => x.period).join('、')}${NB}節`}`).join('；');
}
/** 不計入的紀錄：班級 → 學生 → 紀錄（只收有紀錄的班和學生） */
function excludedRows(classes) {
  return classes.map((c) => ({ id: c.id, name: c.name, students: c.students.filter((s) => !s.pending && s.excluded?.length).map((s) => ({ name: seatName(s.student), items: s.excluded })) })).filter((c) => c.students.length);
}
const itemsOf = (rows) => rows.flatMap((c) => c.students.flatMap((s) => s.items));
function reasonCounts(items) {
  const n = new Map();
  for (const x of items) n.set(x.reason, (n.get(x.reason) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]);
}
const reasonChips = (items, attrs, on) => html`${[['', items.length], ...reasonCounts(items)].map(([k, n]) => html`<button type="button" class="chip exc-chip" ${attrs} data-v="${k}" ${on == null ? '' : raw(`aria-pressed="${on === k}"`)}>${k ? reasonOf(k) : '全部'} ${n}</button>`)}`;

/** 登記的節數和計入的節數為什麼不同（#261 定案 1b）：頁面上只放摘要，明細開右側抽屜 */
export function excludedNote(classes) {
  const list = itemsOf(excludedRows(classes));
  if (!list.length) return '';
  const counted = tally(classes).sum;
  const num = (label, n) => html`<span><small>${label}</small><b>${n}</b> 節</span>`;
  return html`<div class="exc">
    <div class="exc-head"><div class="exc-nums">${num('缺曠紀錄', counted + list.length)}<span class="exc-op">＝</span>${num('計入', counted)}<span class="exc-op">＋</span>${num('不計入', list.length)}</div>
      <button type="button" class="btn no-print" data-action="peek" data-what="excluded">看不計入明細 ›</button></div>
    <div class="exc-chips no-print" aria-label="不計入的原因">${reasonChips(list, raw('data-action="peek" data-what="excluded"'))}</div>
  </div>`;
}

/** ui.peek＝'excluded' 時的右側抽屜：依原因、班級篩選；明細在抽屜裡捲動，頁面長度不變 */
export function excludedDrawer(app, classes) {
  if (app.ui.peek !== 'excluded') return '';
  const all = excludedRows(classes);
  if (!all.length) return '';
  const cls = all.some((c) => c.id === app.ui.excClass) ? app.ui.excClass : '';
  const inClass = cls ? all.filter((c) => c.id === cls) : all;
  const items = itemsOf(inClass);
  const reason = items.some((x) => x.reason === app.ui.excReason) ? app.ui.excReason : '';
  const keep = (xs) => (reason ? xs.filter((x) => x.reason === reason) : xs);
  const groups = inClass.map((c) => ({ ...c, students: c.students.map((s) => ({ ...s, items: keep(s.items) })).filter((s) => s.items.length) })).filter((c) => c.students.length);
  return html`<div class="drawer-back no-print" data-action="peek-close"></div>
  <aside class="drawer exc-drawer no-print" role="dialog" aria-modal="true" aria-labelledby="pk-title">
    <div class="row"><h2 id="pk-title" tabindex="-1">不計入明細・${itemsOf(groups).length} 節</h2><button type="button" class="btn ghost sm" data-action="peek-close" aria-label="關閉不計入明細">✕</button></div>
    <div class="exc-chips">${reasonChips(items, raw('data-action="exc-reason"'), reason)}</div>
    ${all.length > 1 ? html`<label class="field-inline exc-class"><span class="small muted">班級</span><select data-action="exc-class"><option value="">全部班級</option>${all.map((c) => html`<option value="${c.id}" ${c.id === cls ? 'selected' : ''}>${c.name}</option>`)}</select></label>` : ''}
    <div tabindex="0" role="region" aria-label="不計入明細清單" class="exc-scroll">${groups.map((c) => html`<h3><span>${c.name}</span><span class="small muted">${itemsOf([c]).length} 節</span></h3>
      ${c.students.map((s) => html`<div class="exc-stu"><div class="exc-who"><b>${s.name}</b><span class="small muted">${s.items.length} 節</span></div>
        <div>${reasonCounts(s.items).map(([k, n]) => html`<div class="exc-why"><span class="muted">${reasonOf(k)} ${n}</span><span>${datesOf(s.items.filter((x) => x.reason === k))}</span></div>`)}</div></div>`)}`)}</div>
  </aside>`;
}

function grades(classes) {
  const keys = [1, 2, 3, 0].filter((g) => classes.some((c) => c.grade === g));
  return html`<div class="dash-grid">${keys.map((g) => {
    const list = classes.filter((c) => c.grade === g);
    const x = tally(list);
    return html`<a class="dash-pick" href="${gradeHref(g)}">
      <span class="dash-stu-head"><b>${GRADE_NAMES[g]}</b><span class="small muted">${list.length} 班・${x.n} 人 ›</span></span>${split(x)}
      <span class="small">✕ 已達 ${x.reached} 人・! 預警 ${x.near} 人${x.noData ? `・${x.noData} 人沒有缺曠資料` : ''}</span></a>`;
  })}</div>`;
}

/** 班卡上的班名＋導師 */
const classTitle = (data, c) => html`<b>${c.name}${homeroomTag(data, c.cls ?? c)}</b>`;

function classes(data, list, off = []) {
  return html`<div class="dash-grid">${list.map((c) => {
    const x = tally([c]);
    return html`<a class="dash-pick" href="${classHref(c.id)}">
      <span class="dash-stu-head">${classTitle(data, c)}<span class="small muted">${x.n} 人</span></span>
      ${c.hasData ? html`<span class="dash-pills"><span class="pill ${x.reached ? 'danger' : 'ok'}">✕ 已達 ${x.reached}</span><span class="pill warn">! 預警 ${x.near}</span>${x.remind ? html`<span class="pill info">提醒 ${x.remind}</span>` : ''}</span>` : html`<span class="small muted">沒有缺曠資料</span>`}${c.blocked ? html`<span class="small st-warn">! ${c.blocked === '還沒匯入課表' ? c.blocked : '暫定：課表不完整'}</span>` : ''}</a>`;
  })}${off.map((c) => html`<div class="dash-pick dash-off">
      <span class="dash-stu-head">${classTitle(data, c)}<span class="small muted">名單是空的</span></span>
      <a class="small" href="#/classes">到第 1 步匯入名單</a></div>`)}</div>`;
}

function hits(app, list) {
  const q = (app.ui.dashQuery ?? '').trim();
  if (!q) return '';
  const found = searchStudents(list, q);
  return found.length ? html`<ul class="plain-list dash-hits">${found.slice(0, 50).map((s) => html`<li><a href="${stuHref(s)}">${s.className} ${seatName(s.student)}</a>${s.student.studentNo ? html` <span class="small muted">學號 ${s.student.studentNo}</span>` : ''}</li>`)}</ul>`
    : html`<p class="small muted">這個範圍裡沒有符合「${q}」的 0 學分檢核對象。</p>`;
}

/** 範圍裡沒有在檢核的班（名單是空的）：照樣列出，用虛線框，連到能改的地方 */
function offClasses(data, grade, ids) {
  return data.classes.filter((c) => !ids.has(c.id) && (grade == null || gradeOfClass(data, c) === grade) && !trackedStudents(c).length)
    .sort((a, b) => compareClassName(a.name, b.name));
}

/**
 * @param {{data:object,rev:any,ui:object}} app
 * @param {{id:string}[]} members 範圍裡的班級
 * @param {number|null} grade 看某一年級時是哪一年級
 */
export function crossPanel(app, members, grade = null) {
  const data = dashboardData(app.data, app.rev, { variant: 'noExclusion' });
  if (!data.ready) return '';
  const ids = new Set(members.map((c) => c.id));
  const list = data.classes.filter((c) => ids.has(c.id));
  if (!list.length) return '';
  const byGrade = grade == null && new Set(list.map((c) => c.grade)).size > 1;
  return html`<section class="card cross-panel" aria-label="分布與找學生">
    <div class="card-head"><h2>${byGrade ? '各年級' : '各班'}</h2>
      <label class="field-inline no-print"><span class="sr-only">找學生</span><input type="search" id="dash-q" data-action="dash-search" placeholder="找學生：姓名、學號或座號" value="${app.ui.dashQuery ?? ''}"></label></div>
    ${hits(app, list)}
    ${byGrade ? grades(list) : classes(app.data, list, offClasses(app.data, grade, new Set(list.map((c) => c.id))))}
    ${excludedNote(list)}
  </section>
  ${excludedDrawer(app, list)}`;
}
