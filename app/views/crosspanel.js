// 檢核結果看全校或某一年級時，上方多一列：年級或班級分布、找學生（設計稿第 11 項：缺曠儀表板併入檢核結果）。
import { html } from '../ui.js';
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
/** 登記的節數和計入的節數為什麼不同：按原因分組，可展開看日期節次 */
export function excludedNote(classes) {
  const list = classes.flatMap((c) => c.students.flatMap((s) => (s.pending ? [] : (s.excluded ?? []).map((x) => ({ ...x, who: `${c.name} ${seatName(s.student)}` })))));
  if (!list.length) return '';
  const counted = tally(classes).sum;
  const groups = new Map();
  for (const x of list) { if (!groups.has(x.reason)) groups.set(x.reason, []); groups.get(x.reason).push(x); }
  const md = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
  return html`<details class="dash-excluded small"><summary>缺曠紀錄共 ${counted + list.length} 節：計入 ${counted} 節、不計入 ${list.length} 節　<span class="link">看不計入的原因</span></summary>
    ${[...groups].map(([k, xs]) => html`<details><summary>${reasonOf(k)}：${xs.length} 節</summary><ul>${xs.sort((a, b) => a.date.localeCompare(b.date) || Number(a.period) - Number(b.period)).map((x) => html`<li>${x.who}・${md(x.date)} 第 ${x.period} 節${x.subject ? `・${x.subject}` : ''}</li>`)}</ul></details>`)}
  </details>`;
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
  </section>`;
}
