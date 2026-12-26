// 缺曠儀表板（DESIGN.md §5〈缺曠儀表板〉、mockups/缺曠儀表板.html）：全校 → 年級 → 班級 → 學生。
// 路由：#/dashboard、#/dashboard/grade/1、#/dashboard/class/班級、#/dashboard/student/班級/學生
import { MODE_LABELS } from '../../src/index.js';
import { rangeCard } from './rangecard.js';
import { html, raw, fmtDate, todayIso, officialOf } from '../ui.js';
import {
  dashboardData, tally, attentionList, searchStudents, findGaps, gapsInScope, calendarBasis, movesBasis, movesReach,
  schoolDays, uncoveredRuns, mdRange, localDate, GRADE_NAMES, ATT_BREAK_DAYS,
} from '../dashboard.js';
import { timetableOf, trackedClasses, canCompute, addDays, compute } from '../model.js';
import { variantSeg, seatName } from './overview.js';
import { fileButton } from './shell.js';
import { canMiss } from '../../src/report/warning.js';
import { halfListNote, halfStudentNote } from '../half.js';

const md = (iso) => (iso ? fmtDate(iso, false) : '—');
const enc = encodeURIComponent;
const gradeHref = (g) => `#/dashboard/grade/${g}`;
const classHref = (id) => `#/dashboard/class/${enc(id)}`;
const stuHref = (s) => `#/dashboard/student/${enc(s.classId)}/${enc(s.student.id)}`;

const LEVEL_ROW = { reached: 'row-danger', near: 'row-warn' };
const pill = (level) => (level === 'reached' ? html`<span class="badge v-all">✕ 已達</span>`
  : level === 'near' ? html`<span class="badge v-near">! 預警</span>`
    : level === 'remind' ? html`<span class="badge v-remind">△ 提醒</span>`
    : level === 'safe' ? html`<span class="badge v-safe">注意</span>`
      : level === 'no_sessions' ? html`<span class="badge v-safe">無課</span>`
        : level === 'held' ? '' : html`<span class="small muted">沒有計入缺課</span>`);
const heldPill = (s) => (s.held?.length ? html` <span class="pill danger">✕ ${s.held.length} 科暫停判定</span>` : '');
const pendBadge = html`<span class="pill danger">✕ 待驗算</span>`;

const ratio = (s) => (s.total > 0 ? (s.counted / s.total) * 100 : 0);
const meter = (s) => html`<div class="dash-meter" role="img" aria-label="缺課 ${s.ratio}，刻度為三分之一"><b class="${s.level}" style="width:${Math.min(100, ratio(s))}%"></b><s></s></div>`;
function split(x) {
  const t = x.n - x.noData || 1;
  const w = (n) => `width:${(n / t) * 100}%`;
  return html`<div class="dash-split" aria-hidden="true"><i class="r" style="${w(x.reached)}"></i><i class="n" style="${w(x.near)}"></i><i class="s" style="${w(Math.max(0, x.n - x.noData - x.pending - x.reached - x.near))}"></i></div>`;
}

const attButton = (primary = false) => fileButton('att', '匯入缺曠 .xls…', '.xls', primary);

function tiles(x, through, near = { numerator: 1, denominator: 4 }) {
  return html`<section class="dash-tiles" aria-label="摘要">
    <div class="tile all"><span class="t">✕ 有科目已達 1/3</span><span class="n">${x.reached} 人</span><span class="d">${x.held ? `✕ 另 ${x.held} 人有科目暫停判定` : '該科缺課節數到門檻'}</span></div>
    <div class="tile near"><span class="t">! 預警（≥ ${near.numerator}/${near.denominator}）</span><span class="n">${x.near} 人</span><span class="d">${x.remind ? `另有 ${x.remind} 人達提醒（1/5）` : '尚無已達科目者'}</span></div>
    <div class="tile plain"><span class="t">有計入缺曠</span><span class="n">${x.any} 人</span><span class="d">共 ${x.sum} 節</span></div>
    <div class="tile plain"><span class="t">檢核學生</span><span class="n">${x.n} 人</span><span class="d">${x.noData ? `! ${x.noData} 人沒有缺曠資料` : through ? `缺曠紀錄到 ${md(through)}` : '還沒有缺曠紀錄'}${x.pending ? `・✕ ${x.pending} 人待驗算` : ''}</span></div>
  </section>`;
}
const throughOf = (classes) => classes.reduce((m, c) => (c.through > m ? c.through : m), '');

/** 頁首「目前檢視」卡：大字寫範圍，旁邊切換全校、年級、班級 */
function scopeCard(classes, { title, grade, classId }) {
  const grades = [1, 2, 3].filter((g) => classes.some((c) => c.grade === g));
  const link = (href, label, on) => html`<a class="btn" href="${href}" ${on ? raw('aria-current="page"') : raw('')}>${label}</a>`;
  return rangeCard({ eyebrow: '缺曠儀表板・目前檢視', title, label: '切換檢視範圍', controls: html`
      ${link('#/dashboard', '全校', !grade && !classId)}
      ${grades.map((g) => link(gradeHref(g), GRADE_NAMES[g], grade === g && !classId))}
      <label class="field">班級<select id="dash-class" data-action="dash-class"><option value="">選班級…</option>${classes.map((c) => html`<option value="${c.id}" ${c.id === classId ? raw('selected') : ''}>${c.name}</option>`)}</select></label>` });
}

function toolbar(app, { search }) {
  const mode = app.ui.slipMode ?? officialOf(app.data);
  return html`<div class="toolbar no-print">
    <label class="field">節數算法<select id="dash-mode" data-action="slip-mode">${Object.entries(MODE_LABELS).map(([k, l]) => html`<option value="${k}" ${k === mode ? raw('selected') : ''}>${l}${k === officialOf(app.data) ? '（正式）' : ''}</option>`)}</select></label>
    ${variantSeg(app.ui)}
    ${search ? html`<label class="field">找學生<input type="search" id="dash-q" data-action="dash-search" placeholder="姓名、學號或座號" value="${app.ui.dashQuery ?? ''}"></label>` : ''}
  </div>`;
}

function crumbs(parts) {
  return html`<nav class="crumbs no-print" aria-label="層次">${parts.map((p, i) => html`${i ? html`<span>›</span>` : ''}${p.href ? html`<a href="${p.href}">${p.label}</a>` : html`<span aria-current="page">${p.label}</span>`}`)}</nav>`;
}

function strip(gaps, onStudent = false) {
  if (!gaps.length) return '';
  const danger = gaps.filter((g) => g.kind === 'danger');
  return html`<div class="note ${danger.length ? 'danger' : 'warn'} no-print">${danger.length ? '✕' : '!'} 目前計算基準有 ${gaps.length} 項要注意${danger.length ? `：${danger[0].text}${danger.length > 1 ? ` 等 ${danger.length} 個缺口` : ''}` : ''}。 <button class="dash-link" data-action="dash-basis">${onStudent ? '到全校頁看計算基準 →' : '看目前計算基準 ↓'}</button></div>`;
}

// ---------- 名單 ----------
const canMissText = (x) => { const v = canMiss(x); return typeof v === 'number' ? `${v} 節` : v; };

const stuCard = (s, title, line) => html`<a class="dash-stu ${s.pending ? 'reached' : s.level}" href="${stuHref(s)}">
  <span class="dash-stu-head"><b>${title}</b>${s.pending ? pendBadge : html`<span>${pill(s.level)}${heldPill(s)}</span>`}</span>${line ? html`<span class="small">${line} ›</span>` : ''}</a>`;

/** 零分與預警名單附缺席的日期與節次（使用者 2026-12-26）：最接近門檻那一科 */
const datesOf = (s) => (s.model?.detail ?? []).filter((d) => d.subject === s.top.subject).map((d) => d.dates).join('、') || '—';

function attention(classes) {
  const list = attentionList(classes);
  const { held } = tally(classes);
  const heldNote = held ? `另有 ${held} 位學生有科目暫停判定，處理後才知道是否達到。` : '';
  if (!list.length) return html`<section class="card"><h2>需要注意的學生</h2><div class="empty-state">${held ? '可以判定的科目裡，' : ''}目前沒有學生達提醒、預警或 1/3。${heldNote}</div></section>`;
  return html`<section class="card">
    <div class="card-head"><h2>需要注意的學生（${list.length}）</h2><span class="small muted">已達在前，再依還能再缺幾節由少到多</span></div>
    <div class="scroll dash-wide"><table class="t"><thead><tr><th>班級</th><th>座號</th><th>姓名</th><th>最接近門檻的科目</th><th class="num">已累計／門檻</th><th class="num">還能再缺</th><th>狀態</th></tr></thead>
      <tbody>${list.map((s) => html`<tr class="${LEVEL_ROW[s.level] ?? ''}"><td>${s.className}</td><td>${s.student.seat ?? ''}</td><td><a class="dash-name" href="${stuHref(s)}">${s.student.name}</a></td><td>${s.top.subject}<div class="small muted">缺席（節次）：${datesOf(s)}</div></td><td class="num">${s.top.counted}／${s.top.threshold}</td><td class="num">${canMissText(s.top)}</td><td>${pill(s.level)}${heldPill(s)}</td></tr>`)}</tbody></table></div>
    ${heldNote ? html`<p class="small muted">${heldNote}</p>` : ''}
    <div class="dash-cards">${list.map((s) => stuCard(s, `${s.className} ${seatName(s.student)}`, `${s.top.subject} ${s.top.counted}／${s.top.threshold} 節・還能再缺 ${canMissText(s.top)}`))}</div>
  </section>`;
}

function searchResult(app, classes) {
  const q = (app.ui.dashQuery ?? '').trim();
  if (!q) return '';
  const hits = searchStudents(classes, q);
  return html`<section class="card"><h2>找到 ${hits.length} 位</h2>
    ${hits.length ? html`<div class="dash-hits">${hits.slice(0, 50).map((s) => stuCard(s, `${s.className} ${seatName(s.student)}`, s.student.studentNo ? `學號 ${s.student.studentNo}` : ''))}</div>`
      : html`<p class="small muted">這個範圍裡沒有符合「${q}」的 0 學分檢核對象。</p>`}
  </section>`;
}

// ---------- 全校／年級 ----------
function gradeCards(classes) {
  const keys = [1, 2, 3, ...(classes.some((c) => !c.grade) ? [0] : [])];
  const empty = keys.filter((g) => !classes.some((c) => c.grade === g));
  return html`<section style="display:flex;flex-direction:column;gap:12px"><h2>年級</h2><div class="dash-grid">${keys.filter((g) => !empty.includes(g)).map((g) => {
    const list = classes.filter((c) => c.grade === g);
    const x = tally(list);
    return html`<a class="dash-pick" href="${gradeHref(g)}">
      <span class="dash-stu-head"><h3>${GRADE_NAMES[g]}</h3><span class="small muted">${list.length} 班・${x.n} 人 ›</span></span>${split(x)}
      <span class="actions"><span class="pill danger">✕ 已達 ${x.reached} 人</span><span class="pill warn">! 預警 ${x.near} 人</span></span>
      ${x.noData ? html`<span class="small" style="color:var(--danger-text)">✕ ${x.noData} 人沒有缺曠資料</span>` : ''}</a>`;
  })}</div>
    ${empty.length ? html`<p class="small muted">${empty.map((g) => GRADE_NAMES[g]).join('、')}沒有 0 學分檢核對象。到<a href="#/classes">班級與學生</a>設定。</p>` : ''}</section>`;
}

function classTable(classes, gaps) {
  const rows = classes.map((c) => {
    const x = tally([c]);
    const broken = gaps.some((g) => g.classId === c.id && g.action === 'att' && g.kind === 'danger');
    const note = !c.hasData ? '沒有資料' : !c.imported ? `只有手動登記 ${c.manualCount} 節` : `到 ${md(c.through)}${broken ? '・有中斷' : ''}`;
    return { c, x, note, bad: !c.hasData || broken };
  });
  const status = (r) => (r.bad ? html`<span class="pill danger">✕ ${r.note}</span>` : html`<span class="small">${r.note}</span>`);
  return html`<section class="card"><h2>班級</h2>
    <div class="scroll dash-wide"><table class="t"><thead><tr><th>班級</th><th class="num">檢核人數</th><th class="num">已達</th><th class="num">預警</th><th class="num">提醒</th><th class="num">計入節數</th><th style="width:180px">分布</th><th>缺曠紀錄</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr><td><a class="dash-name" href="${classHref(r.c.id)}">${r.c.name}</a></td><td class="num">${r.x.n}</td><td class="num">${r.c.hasData ? r.x.reached : '—'}</td><td class="num">${r.c.hasData ? r.x.near : '—'}</td><td class="num">${r.c.hasData ? r.x.remind : '—'}</td><td class="num">${r.c.hasData ? r.x.sum : '—'}</td><td>${r.c.hasData ? split(r.x) : ''}</td><td>${status(r)}</td></tr>`)}</tbody></table></div>
    <div class="dash-cards">${rows.map((r) => html`<a class="dash-stu" href="${classHref(r.c.id)}">
      <span class="dash-stu-head"><b>${r.c.name}</b><span class="small muted">${r.x.n} 人 ›</span></span>
      ${r.c.hasData ? html`${split(r.x)}<span class="small">✕ 已達 ${r.x.reached}・! 預警 ${r.x.near}・△ 提醒 ${r.x.remind}・計入 ${r.x.sum} 節</span>` : ''}
      <span class="small muted">缺曠紀錄：${r.note}</span></a>`)}</div>
  </section>`;
}

// ---------- 班級 ----------
function classBody(app, c) {
  if (!c.hasData) return html`<section class="card empty-state"><h2>${c.name}還沒有缺曠紀錄</h2><p class="small">匯入這班學校系統的缺曠 .xls 後，這裡會列出每位學生的缺曠情形。沒有資料不代表沒有缺課。</p><div class="actions">${attButton(true)}</div></section>`;
  const only = app.ui.dashOnly === '1';
  const list = c.students.filter((s) => !only || s.pending || s.held.length || ['reached', 'near', 'remind'].includes(s.level));
  return html`${tiles(tally([c]), c.through, app.data.settings.near)}<section class="card">
    <div class="card-head"><h2>學生</h2><div class="seg no-print"><button data-action="ui" data-key="dashOnly" data-value="" aria-pressed="${!only}">全班 ${c.students.length} 人</button><button data-action="ui" data-key="dashOnly" data-value="1" aria-pressed="${only}">只看已達與預警</button></div></div>
    <div class="scroll dash-wide"><table class="t"><thead><tr><th>座號</th><th>姓名</th><th class="num">全部缺曠</th><th class="num">計入 1/3</th><th>最接近門檻的科目</th><th style="width:160px">缺課比例</th><th class="num">還能再缺</th><th>狀態</th></tr></thead>
      <tbody>${list.map((s) => (s.pending
        ? html`<tr class="row-danger"><td>${s.student.seat ?? ''}</td><td><a class="dash-name" href="${stuHref(s)}">${s.student.name}</a></td><td class="num">—</td><td class="num">—</td><td colspan="3">缺曠驗算不一致，先不顯示數字</td><td>${pendBadge}</td></tr>`
        : html`<tr class="${LEVEL_ROW[s.level] ?? ''}"><td>${s.student.seat ?? ''}</td><td><a class="dash-name" href="${stuHref(s)}">${s.student.name}</a></td><td class="num">${s.all}</td><td class="num">${s.counted}</td>
          <td>${s.top ? html`${s.top.subject} <span class="small muted">${s.top.counted}／${s.top.threshold ?? '—'}</span>` : '—'}</td><td>${s.top ? meter(s.top) : ''}</td><td class="num">${s.top ? canMissText(s.top) : '—'}</td><td>${pill(s.level)}${heldPill(s)}</td></tr>`))}</tbody></table></div>
    <div class="dash-cards">${list.map((s) => stuCard(s, seatName(s.student),
      s.pending ? '缺曠驗算不一致，先不顯示數字' : s.top ? `${s.top.subject} ${s.top.counted}／${s.top.threshold ?? '—'} 節・還能再缺 ${canMissText(s.top)}・計入共 ${s.counted} 節` : s.counted ? `計入共 ${s.counted} 節` : ''))}</div>
    ${list.length ? '' : html`<div class="empty-state">這班沒有達提醒、預警或 1/3 的學生。</div>`}
    <p class="small muted">刻度線＝1/3。點姓名看線上版預警單。</p>
  </section>`;
}

// ---------- 學生 ----------
function studentBody(app, c, s) {
  const i = c.students.indexOf(s);
  const prev = c.students[i - 1];
  const next = c.students[i + 1];
  const nav = html`<div class="actions no-print">${prev ? html`<a class="btn sm" href="${stuHref(prev)}">‹ ${prev.student.name}</a>` : ''}${next ? html`<a class="btn sm" href="${stuHref(next)}">${next.student.name} ›</a>` : ''}</div>`;
  const stuPage = `#/student/${enc(s.student.id)}?class=${enc(c.id)}`;
  if (!c.hasData) return html`${nav}<section class="card empty-state"><h2>這位學生沒有缺曠紀錄</h2><p class="small">這班還沒匯入缺曠 .xls，所以無法判斷，不能當成全勤。</p><div class="actions">${attButton(true)}</div></section>`;
  if (!s.pending && !s.model) return html`${nav}<section class="card att-bad"><span class="pill danger" style="align-self:flex-start">✕ 不能計算</span><h2>先不顯示缺課數字，也不能下載預警單</h2><p class="small muted">${s.problem}。</p></section>`;
  if (s.pending) return html`${nav}<section class="card att-bad"><span class="pill danger" style="align-self:flex-start">✕ 驗算不一致</span><h2>先不顯示缺課數字，也不能下載預警單</h2><p class="small muted">${s.problem}。到學生頁「缺曠檢核」看差在哪裡，修正來源檔後重新匯入。</p><div class="actions"><a class="btn" href="${stuPage}&tab=att">到學生頁看缺曠檢核</a></div></section>`;
  const m = s.model;
  const dl = (kind, label) => html`<button class="btn" data-action="slip-dl" data-kind="${kind}" data-cls="${c.id}" data-student="${s.student.id}">${label}</button>`;
  return html`${nav}
    ${s.held.length ? html`<section class="card att-bad"><span class="pill danger" style="align-self:flex-start">✕ ${s.held.length} 科暫停判定</span><h2>這些科目處理好才會判定，現在不能下載預警單</h2>
      <ul class="small">${s.held.map((h) => html`<li><b>${h.subject}</b>（計入 ${h.counted} 節，處理後可能會變）：${h.reasons.map((x) => x.message).join('；')}</li>`)}</ul></section>` : ''}
    <section class="card">
      <div class="card-head"><h2>線上版預警單</h2><span class="small muted">缺曠紀錄到 ${md(m.through)}・${m.modeLabel}</span></div>
      <p class="dash-headline">${m.headline}</p>
      <div class="actions no-print">${s.held.length ? '' : html`${dl('docx', '下載預警單 Word')}${dl('xlsx', '下載預警單 Excel')}`}<a class="btn ghost" href="${stuPage}&tab=att">學生頁（假別×節次檢核）›</a></div>
    </section>
    ${m.subjects.length ? html`
    <section class="card"><h2>一、各科累計 <span class="small muted">只列有計入缺曠的科目</span></h2>
      <div class="scroll dash-wide"><table class="t"><thead><tr><th>科目</th><th class="num">學期總節數</th><th class="num">1/3 門檻</th><th class="num">已累計</th><th class="num">還能再缺</th><th class="num">缺課比例</th><th style="width:160px"></th><th>狀態</th></tr></thead>
        <tbody>${m.subjects.map((x) => html`<tr class="${LEVEL_ROW[x.level] ?? ''}"><td class="strong dash-nw">${x.subject}</td><td class="num">${x.total}</td><td class="num">${x.threshold ?? '—'}</td><td class="num strong">${x.counted}</td><td class="num">${canMiss(x)}</td><td class="num">${x.ratio}</td><td>${meter(x)}</td><td>${pill(x.level)}</td></tr>`)}</tbody></table></div>
      <div class="dash-cards">${m.subjects.map((x) => html`<div class="dash-stu ${x.level}"><span class="dash-stu-head"><b>${x.subject}</b>${pill(x.level)}</span>${meter(x)}<span class="small">已累計 ${x.counted} 節・門檻 ${x.threshold ?? '—'}・還能再缺 ${canMissText(x)}<br>學期總節數 ${x.total}・缺課比例 ${x.ratio}</span></div>`)}</div>
    </section>
    <section class="card"><h2>二、缺曠日期明細 <span class="small muted">括號為節次</span></h2>
      <div class="scroll dash-wide"><table class="t"><thead><tr><th>科目</th><th>假別</th><th>日期（節次）</th><th class="num dash-nw">節數</th></tr></thead>
        <tbody>${m.detail.map((d) => html`<tr><td class="strong dash-nw">${d.subject}</td><td class="dash-nw">${d.type}</td><td>${d.dates}</td><td class="num">${d.count}</td></tr>`)}</tbody></table></div>
      <div class="dash-cards">${m.detail.map((d) => html`<div class="dash-stu"><b>${d.subject}・${d.type} ${d.count} 節</b><span class="small">${d.dates}</span></div>`)}</div>
    </section>` : ''}
    <section class="card">${m.other ? html`<p class="small">另有未列入上表的紀錄（假別不計入、${m.periodText ?? '計入節次'}以外、該節沒課或該日已扣除）：${m.other}。</p>` : ''}<h2>三、說明</h2>${m.notes.map((n) => html`<p class="small muted">${n}</p>`)}</section>`;
}

// ---------- 目前計算基準 ----------
function timeline(app, classes, cal, mv) {
  const { startDate, endDate } = app.data.semester;
  const t = (d) => Date.parse(d);
  const span = t(addDays(endDate, 1)) - t(startDate);
  const pos = (d) => Math.min(100, Math.max(0, ((t(d) - t(startDate)) / span) * 100));
  const bar = (kind, a, b, text = '', tip = '') => {
    const left = pos(a);
    const width = Math.max(0.8, pos(addDays(b, 1)) - left);
    return html`<span class="dash-bar ${kind}" style="left:${Math.min(left, 99.2)}%;width:${width}%" title="${tip || text || mdRange(a, b)}">${width < 10 && text.length > 2 ? '' : text}</span>`;
  };
  const today = todayIso();
  const row = (label, bars) => html`<div class="dash-tl-row"><span class="small">${label}</span><div class="dash-track">${bars}${startDate <= today && today <= endDate ? html`<span class="dash-today" style="left:${pos(today)}%" title="今天 ${md(today)}"></span>` : ''}</div></div>`;
  const months = [];
  for (let d = `${startDate.slice(0, 7)}-01`; d <= endDate; d = `${addDays(d, 32).slice(0, 7)}-01`) if (d >= startDate) months.push(d);

  const calBars = !cal.imported ? bar('gap', startDate, endDate, '✕ 沒有匯入行事曆')
    : !cal.covers ? bar('unknown', startDate, endDate, '涵蓋日期：重新匯入後才有')
      : bar('ok', cal.covers.from, cal.covers.to, `${mdRange(cal.covers.from, cal.covers.to)}${cal.pending ? `・待確認 ${cal.pending}` : ''}`);

  return html`<div class="dash-tl" role="group" aria-label="各類資料涵蓋的日期">
    <div class="dash-tl-row"><span></span><div class="dash-months" aria-hidden="true">${months.map((d) => html`<span style="left:${pos(d)}%">${Number(d.slice(5, 7))} 月</span>`)}</div></div>
    ${row(html`<b>行事曆</b>`, calBars)}
    ${classes.map((c) => {
      const versions = timetableOf(app.data, c.cls);
      const gaps = uncoveredRuns(schoolDays(app.data, c.cls), (d) => versions.some((v) => v.startDate <= d && d <= v.endDate));
      return row(html`<b>課表</b> ${c.name}`, [...versions.filter((v) => v.startDate && v.endDate).map((v) => bar('ok', v.startDate, v.endDate, v.label ?? '')), ...gaps.map((g) => bar('gap', g.from, g.to, '缺', `${mdRange(g.from, g.to)} 沒有課表版本`))]);
    })}
    ${row(html`<b>調課單</b> 全校`, mv.dates.filter((d) => d.date >= startDate && d.date <= endDate).map((d) => (d.pending ? bar('wait', d.date, d.date, '!', `${md(d.date)} 有待確認的調課`) : bar('mv', d.date, d.date, '', `${md(d.date)} 有調課`))))}
    ${classes.map((c) => {
      if (!c.hasData) return row(html`<b>缺曠</b> ${c.name}`, bar('gap', startDate, endDate, '✕ 沒有缺曠資料'));
      if (!c.imported) return row(html`<b>缺曠</b> ${c.name}`, bar('unknown', startDate, endDate, `只有手動登記 ${c.manualCount} 節`));
      const days = schoolDays(app.data, c.cls);
      const holes = uncoveredRuns(days.filter((d) => d > (c.ranges[0]?.from ?? '') && d < (c.ranges.at(-1)?.to ?? '')), (d) => c.ranges.some((r) => r.from <= d && d <= r.to)).filter((r) => r.days >= ATT_BREAK_DAYS);
      return row(html`<b>缺曠</b> ${c.name}`, [...c.ranges.map((r) => bar('ok', r.from, r.to, mdRange(r.from, r.to))), ...holes.map((r) => bar('gap', r.from, r.to, '缺', `${mdRange(r.from, r.to)} 中斷`))]);
    })}
  </div>`;
}

function gapAction(g) {
  if (g.action === 'att') return html`<label class="btn sm">${g.actionLabel}<input type="file" class="hidden" accept=".xls" data-action="import-file" data-kind="att" multiple></label>`;
  if (g.action === 'moves-list') return html`<button class="btn sm" data-action="dash-unapplied">${g.actionLabel}</button>`;
  const href = { timetable: '#/timetable', moves: '#/moves', calendar: '#/calendar', leave: '#/leave', classes: '#/classes', overview: '#/overview' }[g.action];
  return html`<a class="btn sm" href="${href}" ${g.classId ? raw('data-action="dash-goto"') : ''} data-cls="${g.classId ?? ''}">${g.actionLabel}</a>`;
}

const slot = (x) => (x ? `${md(x.date)} 第 ${x.period} 節` : '—');
const later = html`<span class="small muted">重新匯入後才有</span>`;

function basis(app, classes, gaps) {
  const { startDate, endDate } = app.data.semester;
  const cal = calendarBasis(app.data);
  const mv = movesBasis(app.data);
  const reach = movesReach(app.data, app.rev);
  const unapplied = mv.files.flatMap((f) => f.items.map((x) => ({ ...x, fileName: f.fileName })));
  const unreadable = mv.files.reduce((n, f) => n + f.unreadable, 0);
  return html`<div id="dash-basis" tabindex="-1" style="display:flex;flex-direction:column;gap:24px">
    <section class="card">
      <div class="card-head"><h2>目前計算基準</h2><span class="small muted">學期 ${md(startDate)}～${md(endDate)}・今天 ${md(todayIso())}</span></div>
      ${timeline(app, classes, cal, mv)}
      <p class="small muted">紅虛框＝缺口；黃虛框＝待確認；赤陶直線＝今天。調課單只標有調課的日子，沒有調課單的日子不算缺口。缺曠的區間是由每班最早、最晚的紀錄推得，區間裡少一兩天分不出是沒匯到還是沒人缺（連續 ${ATT_BREAK_DAYS} 個上課日以上才標中斷）。</p>
      <h3>缺口與待處理（${gaps.length}）</h3>
      ${gaps.length ? html`<ul class="dash-gaps">${gaps.map((g) => html`<li class="note ${g.kind}"><span>${g.kind === 'danger' ? '✕' : '!'} ${g.text}</span>${gapAction(g)}</li>`)}</ul>` : html`<div class="note ok">✓ 目前沒有發現缺口。</div>`}
    </section>
    <div class="dash-basis">
      <section class="card"><h3>行事曆</h3>
        <p class="small muted">${cal.fileName ? `${cal.fileName}・${md(cal.importedAt)} 匯入` : cal.imported ? '已匯入（沒有匯入紀錄）' : '還沒有匯入行事曆檔'}</p>
        <table class="t"><tbody>
          <tr><td>檔案涵蓋日期</td><td class="num">${cal.covers ? mdRange(cal.covers.from, cal.covers.to) : cal.imported ? later : '—'}</td></tr>
          <tr><td>已採用的匯入項目</td><td class="num">${cal.adopted}</td></tr>
          <tr><td>手動新增或改過</td><td class="num">${cal.manual}</td></tr>
          <tr><td>待確認（未計入）</td><td class="num">${cal.pending ? html`<span class="pill warn">! ${cal.pending}</span>` : '0'}</td></tr>
        </tbody></table>
        <a class="small" href="#/calendar">到行事曆清單 ›</a>
      </section>
      <section class="card"><h3>課表</h3>
        <div class="scroll"><table class="t"><thead><tr><th>班級</th><th>版本</th><th>適用</th></tr></thead><tbody>${classes.map((c) => {
          const versions = timetableOf(app.data, c.cls);
          return versions.length ? versions.map((v) => html`<tr><td>${c.name}</td><td>${v.label ?? ''}</td><td>${v.startDate && v.endDate ? mdRange(v.startDate, v.endDate) : '—'}</td></tr>`)
            : html`<tr class="row-danger"><td>${c.name}</td><td colspan="2">✕ 沒有課表</td></tr>`;
        })}</tbody></table></div>
      </section>
      <section class="card"><h3>調課單</h3>
        ${mv.files.length ? html`<div class="scroll"><table class="t"><thead><tr><th>匯入檔</th><th>匯入日</th><th class="num">單</th><th>調課日期</th><th class="num">待確認</th><th class="num">未能套用</th></tr></thead>
          <tbody>${mv.files.map((f) => html`<tr><td>${f.fileName}</td><td>${f.importedAt ? md(f.importedAt) : '—'}</td><td class="num">${f.sheets}</td><td>${f.from ? mdRange(f.from, f.to) : '—'}</td><td class="num">${f.pending}</td><td class="num">${f.unapplied ?? (f.importedAt ? later : '—')}</td></tr>`)}</tbody></table></div>
          <p class="small muted">${reach.latestIssued ? `最新調課單 ${md(reach.latestIssued)} 發出` : '沒有發單日資料'}${reach.appliedThrough ? `；檢核班級的調課已反映到 ${md(reach.appliedThrough)}` : ''}。</p>`
          : html`<p class="small muted">${app.data.settings.noMoves ? '本學期沒有調課。' : '還沒有匯入調課單。'}</p>`}
        ${unapplied.length ? html`<details id="dash-unapplied" ${app.ui.dashUnapplied ? raw('open') : ''}><summary class="dash-summary" data-action="ui-toggle" data-key="dashUnapplied">未能套用的 ${unapplied.length} 筆</summary>
          <div class="scroll"><table class="t"><thead><tr><th>班級</th><th>科目</th><th>原訂</th><th>改訂</th><th>原因</th><th>匯入檔</th></tr></thead>
          <tbody>${unapplied.map((x) => html`<tr><td>${x.className}</td><td>${x.subject}</td><td>${slot(x.from)}</td><td>${slot(x.to)}</td><td>${x.reason}</td><td>${x.fileName}</td></tr>`)}</tbody></table></div></details>` : ''}
        ${unreadable ? html`<p class="small muted">另有 ${unreadable} 個表格讀不出是哪張調課單。</p>` : ''}
      </section>
      <section class="card"><h3>缺曠單</h3>
        <div class="scroll"><table class="t"><thead><tr><th>班級</th><th>已匯入區間</th><th>最後匯入</th></tr></thead>
          <tbody>${classes.map((c) => html`<tr class="${!c.hasData ? 'row-danger' : ''}"><td>${c.name}</td><td>${!c.hasData ? '✕ 沒有資料' : c.ranges.length ? c.ranges.map((r) => mdRange(r.from, r.to)).join('、') : `沒有匯入，手動登記 ${c.manualCount} 節`}</td><td>${c.lastImport ? md(localDate(c.lastImport)) : '—'}</td></tr>`)}</tbody></table></div>
      </section>
    </div>
  </div>`;
}

// ---------- 頁面 ----------
const emptyPage = (app) => {
  const tracked = trackedClasses(app.data).length;
  const sem = tracked && canCompute(app.data, trackedClasses(app.data)[0]);
  return html`<div class="page"><h1>缺曠儀表板</h1><section class="card empty-state"><h2>還沒有可以看的資料</h2>
    <p class="small">儀表板需要班級名單與 0 學分檢核對象、學期日期、課表、缺曠紀錄。</p>
    <div class="actions">${!tracked ? html`<a class="btn primary" href="#/classes">到第 1 步：班級與學生</a>` : !sem ? html`<a class="btn primary" href="#/calendar">到第 3 步：設定學期</a>` : ''}</div></section></div>`;
};

/** args：路由 #/dashboard/ 後面的部分 */
/** 學生層：第26條的缺課節數（和學生頁同一段字） */
function studentHalf(app, c, s) {
  const cls = app.data.classes.find((x) => x.id === c.id);
  const result = cls && compute(app.data, cls, app.rev);
  return result && !result.error ? halfStudentNote(app.data, cls, result, s.student.id) : '';
}

export function dashboardView(app, args = []) {
  const data = dashboardData(app.data, app.rev, { mode: app.ui.slipMode ?? officialOf(app.data), variant: app.ui.variant, generatedAt: todayIso() });
  if (!data.ready) return emptyPage(app);
  const { classes } = data;
  const gaps = findGaps(app.data, classes);
  const [level, a, b] = args;
  const school = { href: '#/dashboard', label: '全校' };

  if (level === 'class' || level === 'student') {
    const c = classes.find((x) => x.id === a);
    const s = level === 'student' ? c?.students.find((x) => x.student.id === b) : null;
    if (c && (level === 'class' || s)) {
      const grade = { href: gradeHref(c.grade), label: GRADE_NAMES[c.grade] };
      return html`<div class="page">
        ${crumbs([school, grade, s ? { href: classHref(c.id), label: c.name } : { label: c.name }, ...(s ? [{ label: s.student.name }] : [])])}
        ${scopeCard(classes, { title: s ? html`<span class="muted">${c.name}</span> ${seatName(s.student)}` : c.name, grade: c.grade, classId: c.id })}
        ${toolbar(app, { search: !s })}
        ${strip(gapsInScope(gaps, { classId: c.id }), !!s)}
        ${s ? studentHalf(app, c, s) : halfListNote(app.data, app.rev, [c.id])}
        ${s ? studentBody(app, c, s) : html`${searchResult(app, [c])}${classBody(app, c)}${basis(app, classes, gaps)}`}
      </div>`;
    }
  }

  const grade = level === 'grade' ? Number(a) : null;
  const list = grade == null ? classes : classes.filter((c) => c.grade === grade);
  const inGrade = grade != null && list.length;
  const scope = inGrade ? list : classes;
  const noData = scope.every((c) => !c.hasData);
  return html`<div class="page">
    ${inGrade ? crumbs([school, { label: GRADE_NAMES[grade] }]) : ''}
    ${scopeCard(classes, { title: inGrade ? GRADE_NAMES[grade] : '全校', grade: inGrade ? grade : null, classId: null })}
    ${toolbar(app, { search: true })}
    ${strip(gapsInScope(gaps, inGrade ? { grade } : {}))}
    ${searchResult(app, scope)}
    ${halfListNote(app.data, app.rev, scope.map((c) => c.id))}
    ${noData ? html`<section class="card empty-state"><h2>還沒有缺曠紀錄</h2><p class="small">匯入學校系統的缺曠 .xls 後，這裡會列出各年級、各班的缺曠情形。下面可以先看目前計算基準。</p><div class="actions">${attButton(true)}</div></section>`
      : html`${tiles(tally(scope), throughOf(scope), app.data.settings.near)}${inGrade ? classTable(scope, gaps) : gradeCards(scope)}${attention(scope)}`}
    ${basis(app, classes, gaps)}
  </div>`;
}
