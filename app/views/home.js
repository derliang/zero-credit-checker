// 首頁 #/home（DESIGN.md §52；模擬頁 H1～H4）：上半請假儀表板（跟著「目前查看」換全校、年級、班級、個人），下半控制中心。
// 首頁只放數字和連結；判定表與名單在第 6 步檢核結果。
import { fileIcon } from '../filebtn.js';
import { html, raw, fmtDate } from '../ui.js';
import { officialModeOf } from '../../src/constants.js';
import { movesOf } from '../model.js';
import { GRADE_NAMES } from '../dashboard.js';
import { homeroomOf } from '../homeroom.js';
import { mondayOf, addDays } from '../../src/date.js';
import {
  MIX, allLeaves, weekly, weekTotals, reachedAsOf, levelStudents, halfSummary, topClasses, streaks,
  weekdayPeriod, typeMix, studentWeeks, WEEK_PAGE, calendarGrid, subjectMargins, rollEditCount,
} from '../home.js';
import { weekNo, weekMonday } from '../../src/weeks.js';
import { chartCard, heatCell, heatLevel } from './chartcard.js';
import { seatName } from './overview.js';
import { typeLabel } from '../leavecounts.js';
import { TERMS } from '../../src/wording.js';
import { printHead } from '../printhead.js';
import { WAIVED_TEXT, waivedNote, waivedTag } from '../decisionlist.js';

const enc = encodeURIComponent;
export const homeClassHref = (id) => `#/home?class=${enc(id)}`;
export const homeGradeHref = (g) => `#/home?range=grade:${g}`;
export const homeStudentHref = (classId, sid) => `#/home/${enc(sid)}?class=${enc(classId)}`;


const WEEKDAYS = ['週一', '週二', '週三', '週四', '週五'];
const day = (iso) => fmtDate(iso);
const nameOf = (s) => seatName(s);

// ---------- 四格數字 ----------

const stat = (label, value, note = '') => html`<div class="home-stat card"><span class="small muted">${label}</span><b class="home-num">${value}</b>${note ? html`<span class="small">${note}</span>` : ''}</div>`;
const asOfNote = (model) => (model.stale ? html`<span class="pill warn">! 資料到 ${day(model.through)}</span>` : '');
const pill = (cls, text) => html`<span class="pill ${cls}">${text}</span>`;

function stats(app, model, leaves, view) {
  const mode = officialModeOf(app.data.settings.officialMode);
  const stale = asOfNote(model);
  const wk = weekTotals(app.data, leaves, model);
  const weekStat = view.kind === 'student'
    ? stat('列入各科（全學期）', `${view.row.counted} 節`, html`${['absent', 'personal', 'missing'].map((t) => `${typeLabel(t)} ${view.row.types?.[t] ?? 0}`).join('・')} ${stale}`)
    : stat(view.kind === 'class' ? `本週請假（${view.cls.name}）` : '本週請假', wk ? `${wk.now} 節` : '—',
      wk ? (wk.prev == null ? '第一週' : wk.now === wk.prev ? '和上週相同' : `比上週${wk.now > wk.prev ? '多' : '少'} ${Math.abs(wk.now - wk.prev)} 節`)
        : html`${stale} ${model.stale ? '本週還沒有缺曠資料' : '還沒有缺曠資料'}`);
  const half = halfSummary(model);
  if (view.kind === 'student') {
    const row = view.row;
    const reached = row.model?.subjects.filter((s) => s.level === 'reached') ?? [];
    const closest = row.model?.subjects.filter((s) => s.level !== 'reached' && s.left != null).sort((a, b) => a.left - b.left)[0];
    const h = view.cls.half.get(row.student.id);
    return html`<div class="home-stats">${weekStat}
      ${stat('已達 1/3', `${reached.length} 科`, html`${reached.length ? html`${pill('danger', '✕ 已達')} ${reached.map((s, i) => html`${i ? '、' : ''}${s.subject}${waivedTag(app.data, view.cls.id, row.student.id, s.subject)}`)}` : ''} ${stale}`)}
      ${stat('最接近的科目', closest?.subject ?? '—', html`${closest ? html`${closest.level === 'near' ? pill('warn', '! 預警') : ''} 再缺 ${closest.left} 節就達 1/3` : ''} ${stale}`)}
      ${stat('1/2 適性輔導', h?.total ? `${Math.round((h.missed / h.total) * 100)}%` : '—', html`${h?.total ? `${h.missed} 節／${h.total} 節，門檻 ${Math.ceil(h.total / 2)} 節（公假除外）` : ''} ${stale}`)}</div>`;
  }
  const reached = levelStudents(model, 'reached');
  const subjects = reached.reduce((n, s) => n + s.model.subjects.filter((x) => x.level === 'reached').length, 0);
  const prevEnd = model.week > 1 ? addDays(weekMonday(app.data, model.week), -1) : '';
  const before = prevEnd ? reachedAsOf(model, mode, prevEnd) : null;
  const diff = before ? reached.length - before.students : 0;
  const near = levelStudents(model, 'near');
  const who = (list) => (view.kind === 'class' && list.length ? `${nameOf(list[0].student)}${list.length > 1 ? ' 等' : ''}` : '');
  return html`<div class="home-stats">${weekStat}
    ${stat('已達 1/3', `${reached.length} 人・${subjects} 科次`, html`${reached.length ? pill('danger', '✕ 已達') : ''} ${who(reached) || (diff > 0 ? `比上週多 ${diff} 人` : '')} ${stale}`)}
    ${stat('預警', `${near.length} 人`, html`${near.length ? pill('warn', '! 預警') : ''} ${who(near) || (near.length ? '再缺幾節就達 1/3' : '')} ${stale}`)}
    ${stat('達 1/2 要適性輔導', `${half.reached} 人`, html`${half.reached ? '公假除外' : half.closest ? `最接近達 ${half.closest}%` : ''} ${stale}`)}</div>`;
}

// ---------- 圖 ----------

function trendChart(data, model, leaves, narrow) {
  const weeks = weekly(data, leaves, model.week);
  const total = model.totalWeeks;
  if (!weeks.length) return { body: html`<p class="muted">還沒有缺曠資料。</p>`, table: null, point: '匯入缺曠檔後，這裡顯示每週的請假節數。' };
  const max = Math.max(1, ...weeks.flatMap((w) => [w.hard, w.soft]));
  const top = Math.ceil(max / 10) * 10;
  // 手機用窄的畫布（字才不會縮到看不清），兩條線的名稱改寫在圖下
  const width = narrow ? 340 : 720;
  const right = narrow ? 328 : 600;
  const x = (w) => 40 + ((w - 1) / Math.max(1, total - 1)) * (right - 40);
  const y = (n) => 200 - (n / top) * 180;
  const line = (key) => weeks.map((w) => `${x(w.week).toFixed(1)},${y(w[key]).toFixed(1)}`).join(' ');
  const last = weeks.at(-1);
  const missing = model.stale?.weeks ?? [];
  const ticks = [0, top / 2, top];
  const svg = html`<div><svg class="trend" viewBox="0 0 ${width} 220" role="img" aria-label="每週請假節數折線圖，第 1 到第 ${model.week} 週">
    <defs><pattern id="nodata" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" class="hatch"/></pattern></defs>
    ${ticks.map((t) => html`<line class="axis" x1="40" x2="${right}" y1="${y(t)}" y2="${y(t)}"/><text x="34" y="${y(t) + 4}" text-anchor="end">${t}</text>`)}
    ${missing.length ? html`<rect x="${x(missing[0]) - 10}" y="20" width="${x(missing.at(-1)) - x(missing[0]) + 20}" height="180" fill="url(#nodata)"/>` : ''}
    ${Array.from({ length: total }, (_, i) => i + 1).filter((w) => w === 1 || w % 5 === 0).map((w) => html`<text x="${x(w)}" y="216" text-anchor="middle">${w}</text>`)}
    <polyline class="soft" points="${line('soft')}"/><polyline class="hard" points="${line('hard')}"/>
    <circle class="soft" cx="${x(last.week)}" cy="${y(last.soft)}" r="4"/><circle class="hard" cx="${x(last.week)}" cy="${y(last.hard)}" r="4"/>
    ${narrow ? '' : html`<text class="lab" x="610" y="${y(last.hard) + 4}">曠課・事假・缺 ${last.hard}</text>
    <text class="lab" x="610" y="${y(last.soft) + (Math.abs(y(last.soft) - y(last.hard)) < 14 ? 20 : 4)}">其他假別 ${last.soft}</text>`}
  </svg>${narrow ? html`<p class="small muted">實線＝曠課・事假・缺（第 ${last.week} 週 ${last.hard} 節）；虛線＝其他假別（${last.soft} 節）。</p>` : ''}</div>`;
  const table = html`<div class="scroll"><table class="t"><thead><tr><th>週次</th><th>曠課・事假・缺</th><th>其他假別</th><th>合計</th></tr></thead>
    <tbody>${weeks.map((w) => html`<tr><td>${w.week}</td><td>${w.hard}</td><td>${w.soft}</td><td>${w.hard + w.soft}</td></tr>`)}</tbody></table></div>`;
  const peak = weeks.reduce((a, b) => (b.hard + b.soft > a.hard + a.soft ? b : a));
  const point = model.stale
    ? `第 ${missing[0]}～${missing.at(-1)} 週沒有缺曠資料，這段不能判斷趨勢；先匯入缺曠檔。`
    : peak.hard + peak.soft ? `第 ${peak.week} 週請假最多（${peak.hard + peak.soft} 節）；最近一週（第 ${last.week} 週）${last.hard + last.soft} 節。` : '目前沒有請假紀錄。';
  return { body: svg, table, point };
}

/** 一列長條：深色段＋淺色段 */
const bar = (parts, max) => html`<span class="home-bar" aria-hidden="true">${parts.map(([cls, n]) => (n ? raw(`<i class="${cls}" style="width:${((n / max) * 100).toFixed(1)}%"></i>`) : ''))}</span>`;

function rankTab(model) {
  const rows = model.classes.map((c) => ({ c, hard: c.leaves.filter((x) => x.hard).length, soft: c.leaves.filter((x) => !x.hard).length }))
    .sort((a, b) => b.hard - a.hard || b.soft - a.soft);
  const max = Math.max(1, ...rows.map((r) => r.hard + r.soft));
  const body = html`<div class="scroll"><table class="t home-rank"><thead><tr><th class="l">班級</th><th class="l">本學期</th><th>曠課・事假・缺</th><th>其他假別</th></tr></thead>
    <tbody>${rows.map(({ c, hard, soft }) => html`<tr><td class="l"><a href="${homeClassHref(c.id)}">${c.name} ›</a></td><td class="l">${bar([['hard', hard], ['soft', soft]], max)}</td><td>${hard}</td><td>${soft}</td></tr>`)}</tbody></table></div>`;
  const first = rows[0];
  return { body, point: first && first.hard + first.soft ? `${first.c.name}本學期曠課、事假、缺最多（${first.hard} 節）。` : '目前沒有請假紀錄。' };
}

function slotTab(data, leaves) {
  const grid = weekdayPeriod(data, leaves);
  const max = Math.max(0, ...grid.flatMap((r) => r.days));
  const body = html`<div class="scroll"><table class="grid home-heat"><thead><tr><th>節次</th>${WEEKDAYS.map((w) => html`<th>${w}</th>`)}</tr></thead>
    <tbody>${grid.map((r) => html`<tr><th scope="row">${r.period}</th>${r.days.map((n) => heatCell(heatLevel(n, max), n || '·'))}</tr>`)}</tbody></table></div>
    <p class="small muted">全部假別的節數；少 → 多顏色愈深。</p>`;
  let best = null;
  for (const r of grid) r.days.forEach((n, i) => { if (!best || n > best.n) best = { n, i, p: r.period }; });
  return { body, point: best?.n ? `${WEEKDAYS[best.i]}第 ${best.p} 節請假最多（${best.n} 節）。` : '目前沒有請假紀錄。' };
}

const MIX_CLASS = { absent: 'hard', personal: 'hard', missing: 'hard', official: 'gov', sick: 'soft', other: 'soft' };

function mixTab(data, model, leaves) {
  const single = model.classes.length === 1;
  const rows = (single ? [{ name: model.classes[0].name, mix: typeMix(leaves) }] : model.classes.map((c) => ({ name: c.name, id: c.id, mix: typeMix(c.leaves.length ? c.leaves : []) })))
    .map((r) => ({ ...r, total: [...r.mix.values()].reduce((a, b) => a + b, 0) })).sort((a, b) => b.total - a.total);
  const all = typeMix(leaves);
  const max = Math.max(1, ...rows.map((r) => r.total));
  const body = html`<div class="scroll"><table class="t home-rank"><thead><tr><th class="l">班級</th><th class="l">組成</th>${MIX.map(([, l]) => html`<th>${l}</th>`)}</tr></thead>
    <tbody>${rows.map((r) => html`<tr><td class="l">${r.id ? html`<a href="${homeClassHref(r.id)}">${r.name} ›</a>` : r.name}</td><td class="l">${bar(MIX.map(([k]) => [MIX_CLASS[k], r.mix.get(k)]), max)}</td>${MIX.map(([k]) => html`<td>${r.mix.get(k)}</td>`)}</tr>`)}</tbody></table></div>
    <p class="small muted">深色＝曠課、事假、缺；淺色＝其他假別；虛線框＝公假。</p>`;
  const hard = MIX.slice(0, 3).reduce((n, [k]) => n + all.get(k), 0);
  const total = [...all.values()].reduce((a, b) => a + b, 0);
  return { body, point: total ? `曠課、事假、缺占全部請假的 ${Math.round((hard / total) * 100)}%（${hard}／${total} 節）。` : '目前沒有請假紀錄。' };
}

/**
 * 學生×週熱度格；href＝點學生要去哪（首頁是個人視角，檢核結果是學生頁）。
 * ui：stuWeekHalf（'1'／'2'，沒選＝今天所在那一段）、stuWeekAll（全部週次）、stuWeekSort、stuWeekTypes（'all'＝全部假別）。
 */
export function studentWeekTab(data, model, cls, { href = homeStudentHref, ui = {} } = {}) {
  const total = model.totalWeeks;
  const paged = total > WEEK_PAGE;
  const full = paged && !!ui.stuWeekAll;
  const half = !paged ? '1' : ui.stuWeekHalf || (weekNo(data, model.today) > WEEK_PAGE ? '2' : '1');
  const from = full || half === '1' ? 1 : WEEK_PAGE + 1;
  const to = full || half === '2' ? total : Math.min(total, WEEK_PAGE);
  const all = ui.stuWeekTypes === 'all';
  const sort = ui.stuWeekSort || 'sum';
  const { weeks, rows, max } = studentWeeks(data, cls, { from, to, all, sort });
  const set = (key, value, label, attrs = '') => html`<button type="button" ${raw(attrs)} data-action="ui" data-key="${key}" data-value="${value}">${label}</button>`;
  const typeBtn = (value, label) => set('stuWeekTypes', value, label, `aria-pressed="${all === !!value}"`);
  const types = all ? '全部假別（含病假、公假等）' : '曠課、事假、缺';
  const tools = html`<div class="stu-week-tools no-print">
    ${paged ? html`${full ? '' : set('stuWeekHalf', half === '1' ? '2' : '1', half === '1' ? '後十週 ›' : '‹ 前十週', 'class="btn sm"')}${set('stuWeekAll', full ? '' : '1', '全部週次', `class="btn sm" aria-pressed="${full}"`)}` : ''}
    <div class="seg sm" role="group" aria-label="熱度算哪些假別">${typeBtn('', '事缺曠')}${typeBtn('all', '全部假別')}</div></div>`;
  // 點表頭排序：同一欄再點一次反向
  const head = (key, label) => {
    const desc = key === 'sum' ? sort === 'sum' : sort === 'seat-desc';
    const on = sort === key || sort === `${key}-asc` || sort === `${key}-desc`;
    const next = key === 'sum' ? (sort === 'sum' ? 'sum-asc' : 'sum') : (sort === 'seat' ? 'seat-desc' : 'seat');
    return html`<th aria-sort="${on ? (desc ? 'descending' : 'ascending') : 'none'}">${set('stuWeekSort', next, html`${label}<span aria-hidden="true">${on ? (desc ? ' ▼' : ' ▲') : ' ↕'}</span>`, 'class="th-sort"')}</th>`;
  };
  const day = (w) => { const d = weekMonday(data, w); return `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`; };
  const body = html`${tools}<p class="small stu-week-note">第 ${weeks[0]}～${weeks.at(-1)} 週，格內是每週<b>${types}</b>節數，顏色愈深愈多；合計＝本學期累計。<span class="no-print">點學生看個人。</span></p>
    <div class="scroll"><table class="grid home-heat stu-week" data-freeze="1"><thead><tr>${head('seat', '座號・學生')}${weeks.map((w) => html`<th class="wk">第${w}週${data.semester.startDate ? html`<small>${day(w)}</small>` : ''}</th>`)}${head('sum', '合計')}</tr></thead>
    <tbody>${rows.map((r) => html`<tr><th scope="row"><a href="${href(cls.id, r.student.id)}">${nameOf(r.student)}</a></th>${r.cells.map((n) => heatCell(heatLevel(n, max), n || ''))}<td class="sum">${r.sum}</td></tr>`)}</tbody></table></div>`;
  const top = [...rows].sort((a, b) => b.sum - a.sum)[0];
  const what = all ? '請假' : '缺';
  return { body, point: top?.sum ? `${nameOf(top.student)}本學期${what}最多（${top.sum} 節）。` : `本學期沒有${types.replace(/（.*/, '')}。` };
}

function calendarTab(data, model, cls, sid) {
  const rows = calendarGrid(data, cls, sid, model.week);
  const max = Math.max(0, ...rows.flatMap((r) => r.days.map((d) => d.n)));
  const short = (t) => (typeLabel(t) || '').slice(0, 1);
  const body = html`<div class="scroll"><table class="grid home-cal"><thead><tr><th>週次</th>${WEEKDAYS.map((w) => html`<th>${w}</th>`)}</tr></thead>
    <tbody>${rows.map((r) => html`<tr><th scope="row">${r.week}</th>${r.days.map((d) => html`<td class="${d.n ? (d.hard ? 'cal-hard' : 'cal-soft') : d.off ? 'cal-off' : ''}">${d.n ? html`<a href="#/student/${enc(sid)}?class=${enc(cls.id)}&tab=leave&month=${d.date.slice(0, 7)}" title="${day(d.date)}">${short(d.type)}${d.n}</a>` : d.off ? '放假' : '·'}</td>`)}</tr>`)}</tbody></table></div>
    <p class="small muted">深色＝計入 1/3（曠課、事假、缺），淺色＝其他假別，數字＝節數<span class="no-print">；點一天看節次</span>。</p>`;
  const byDay = [0, 0, 0, 0, 0];
  for (const r of rows) r.days.forEach((d, i) => { if (d.hard) byDay[i] += 1; });
  const top = Math.max(...byDay);
  return { body, point: top && max ? `${WEEKDAYS[byDay.indexOf(top)]}缺得最多（最近 ${rows.length} 週有 ${top} 天）。` : '這幾週沒有曠課、事假、缺。' };
}

function marginTab(row, noteOf) {
  const list = subjectMargins(row);
  const body = list.length ? html`<div class="scroll"><table class="t home-rank"><thead><tr><th class="l">科目</th><th class="l">缺課節數／1/3 門檻</th><th>節數</th><th>狀態</th></tr></thead>
    <tbody>${list.map((s) => {
    const max = Math.max(s.threshold ?? 1, s.counted);
    return html`<tr><td class="l">${s.subject}${s.level === 'reached' && noteOf(s.subject) ? html` <span class="tag waived">${noteOf(s.subject)}</span>` : ''}</td><td class="l">${bar([[s.level === 'reached' ? 'over' : s.level === 'near' ? 'near' : 'soft', s.counted]], max)}</td><td>${s.counted}／${s.threshold ?? '—'}</td>
      <td>${s.level === 'reached' ? pill('danger', '✕ 已達') : s.left != null ? html`${s.level === 'near' ? pill('warn', '! 預警') : ''} 再缺 ${s.left} 節` : '—'}</td></tr>`;
  })}</tbody></table></div>` : html`<p class="muted">沒有缺課紀錄。</p>`;
  const reached = list.filter((s) => s.level === 'reached').map((s) => (noteOf(s.subject) ? `${s.subject}（${noteOf(s.subject)}）` : s.subject));
  return { body, point: reached.length ? `${reached.join('、')}已達 1/3。` : list.length ? '目前沒有科目達 1/3。' : '目前沒有缺課紀錄。' };
}

function chartFor(app, model, leaves, view) {
  const ui = app.ui;
  const data = app.data;
  let title;
  let tabs;
  if (view.kind === 'student') {
    const mix = mixTab(data, { ...model, classes: [{ ...view.cls, leaves }] }, leaves);
    title = `${nameOf(view.row.student)}・缺曠`;
    tabs = [{ key: 'calendar', label: '缺曠日曆', ...calendarTab(data, model, view.cls, view.row.student.id) },
      { key: 'margin', label: '各科餘裕', ...marginTab(view.row, (subject) => waivedNote(data, view.cls.id, view.row.student.id, subject)) }, { key: 'mix', label: '假別組成', ...mix }];
  } else if (view.kind === 'class') {
    title = `${view.cls.name}・學生×週`;
    tabs = [{ key: 'stuweek', label: '學生×週', ...studentWeekTab(data, model, view.cls, { ui }) }, { key: 'slot', label: '節次熱度', ...slotTab(data, leaves) },
      { key: 'trend', label: '每週趨勢', ...trendChart(data, model, leaves, ui.narrow) }, { key: 'mix', label: '假別組成', ...mixTab(data, model, leaves) }];
  } else {
    title = `${view.label}・每週請假`;
    tabs = [{ key: 'trend', label: '每週趨勢', ...trendChart(data, model, leaves, ui.narrow) }, { key: 'rank', label: '班級排行', ...rankTab(model) },
      { key: 'slot', label: '星期×節次', ...slotTab(data, leaves) }, { key: 'mix', label: '假別組成', ...mixTab(data, model, leaves) }];
  }
  return chartCard({ id: 'home', ui, title, tabs });
}

// ---------- 右欄 ----------

function streakCard(app, model) {
  const list = streaks(app.data, model);
  return html`<section class="card"><h2>連續缺課 3 天以上</h2>
    ${list.length ? html`<div class="scroll"><table class="t"><thead><tr><th>班級</th><th>學生</th><th>連續天數</th><th>最後到校</th><th class="no-print">操作</th></tr></thead>
      <tbody>${list.map((x) => html`<tr><td>${x.className}</td><td>${nameOf(x.student)}</td><td>${x.days} 天</td><td>${x.lastAt ? day(x.lastAt) : '—'}</td>
        <td class="no-print"><a href="${homeStudentHref(x.classId, x.student.id)}">學生頁</a></td></tr>`)}</tbody></table></div>` : html`<p class="small muted">目前沒有。</p>`}
    <p class="small muted">給輔導室提早介入；不含公假。第 1～7 節都有請假紀錄才算一天，假日不中斷。</p></section>`;
}

function topCard(app, model) {
  const list = model.stale ? [] : topClasses(app.data, model);
  const max = Math.max(1, ...list.map((c) => c.total));
  return html`<section class="card"><h2>本週請假最多的班</h2>
    ${list.length ? html`<ul class="plain-list home-top">${list.map((c) => html`<li><a href="${homeClassHref(c.id)}">${c.name} ›</a>${bar([['hard', c.used], ['soft', c.total - c.used]], max)}<span class="small muted">${c.total} 節（列入各科 ${c.used}）</span></li>`)}</ul>
      <p class="small muted no-print">點班級，「目前查看」換成那一班。</p>` : html`<p class="small muted">${model.stale ? '本週還沒有缺曠資料。' : '本週沒有請假紀錄。'}</p>`}</section>`;
}

function studentSide(view) {
  const sid = view.row.student.id;
  return html`<section class="card no-print"><h2>這位學生</h2><div class="actions">
    <a class="btn" href="#/student/${enc(sid)}?class=${enc(view.cls.id)}">各科判定（第 6 步）</a>
    <button type="button" class="btn" data-action="dl-open-dialog" data-scope="student" data-cls="${view.cls.id}" data-student="${sid}" data-report="slip">${fileIcon('files')}下載預警單</button></div></section>`;
}

/** 只在列印時出現的「已達 1/3 的學生」（§53.6、模擬頁 E4）：畫面上的名單在第 6 步 */
function printReached(data, model) {
  const rows = model.classes.filter((c) => c.hasData).flatMap((c) => c.students.filter((s) => !s.pending && s.level === 'reached').map((s) => ({
    className: c.name, student: s.student, n: [...c.used].filter((k) => k.startsWith(`${s.student.id}|`)).length, subjects: s.model.subjects.filter((x) => x.level === 'reached').length,
    waived: s.model.subjects.filter((x) => x.level === 'reached' && waivedNote(data, c.id, s.student.id, x.subject)).map((x) => x.subject),
  }))).sort((a, b) => b.n - a.n);
  return html`<section class="card print-only home-print-reached"><h2>已達 1/3 的學生</h2>
    ${rows.length ? html`<table class="t"><thead><tr><th>班級</th><th>學生</th><th>${TERMS.inSubjects}</th><th>狀態</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr><td>${r.className}</td><td>${nameOf(r.student)}</td><td>${r.n}</td><td>✕ ${r.subjects} 科${r.waived.length ? `（${r.waived.join('、')} ${WAIVED_TEXT}）` : ''}</td></tr>`)}</tbody></table>` : html`<p>目前沒有人已達 1/3。</p>`}</section>`;
}

// ---------- 控制中心 ----------

/** 拼圖狀態：ok 完成、warn 待確認、gap 缺資料 */
export function tileOf(step, model) {
  const stale = model.ready ? model.stale : null;
  let kind = step.state === 'done' ? 'ok' : step.state === 'attn' ? 'warn' : step.state === 'info' && step.key === 'overview' && step.summary !== '尚未匯入缺曠' ? 'ok' : 'gap';
  let summary = step.summary;
  let mark = kind === 'ok' ? '✓ 完成' : kind === 'warn' ? `! ${step.summary}` : '! 缺資料';
  if (step.key === 'leave' && model.ready && model.through) {
    summary = `資料到 ${day(model.through)}`;
    if (stale) { kind = 'gap'; mark = `! 少 ${stale.weeks.length || 1} 週`; }
  }
  if (step.key === 'overview' && model.ready && model.through) {
    summary = `已達 ${levelStudents(model, 'reached').length} 人・預警 ${levelStudents(model, 'near').length} 人`;
    if (stale && kind !== 'gap') mark = `! 只算到 ${day(model.through)}`;
  }
  return { kind, summary, mark, stale: !!stale && step.key === 'overview' };
}

function tiles(flow, model) {
  return html`<div class="home-tiles">${flow.steps.map((s) => {
    const t = tileOf(s, model);
    return html`<a class="home-tile ${t.kind}" href="${s.route}" data-nav="root"><span class="small muted">第 ${s.num} 步</span><b>${s.label}</b><span class="small">${t.summary}</span>
      <span class="pill ${t.kind === 'ok' && !t.stale ? 'ok' : 'warn'}">${t.mark}</span></a>`;
  })}</div>`;
}

function todoRows(app, model, members, issues, view) {
  const rows = [];
  const pending = members.reduce((n, c) => n + movesOf(app.data, c, { withPending: true }).filter((m) => m.pending).length, 0);
  if (pending) rows.push({ mark: '!', text: `${view.kind === 'class' ? '本班' : '調課單'}有 ${pending} 筆調課待確認，確認前照原課表計算`, label: '去確認', href: '#/moves?move=pending' });
  if (model.ready) {
    if (!model.through) rows.push({ mark: '!', text: '還沒有缺曠資料', label: '匯入缺曠檔', href: '#/leave' });
    else if (model.stale) rows.push({ mark: '!', text: `缺曠檔少了第 ${model.stale.weeks.join('、')} 週（之後 ${model.stale.days} 個上課日沒有紀錄）`, label: '匯入缺曠檔', href: '#/leave' });
    else if (model.through < mondayOf(model.today) && model.today <= app.data.semester.endDate) rows.push({ mark: '●', text: `本週的缺曠檔還沒匯入（資料到 ${day(model.through)}）`, label: '匯入缺曠檔', href: '#/leave' });
    if (model.behind.length) rows.push({ mark: '!', text: `${model.behind.map((c) => c.name).slice(0, 4).join('、')}${model.behind.length > 4 ? `等 ${model.behind.length} 班` : ''}缺曠資料不完整`, label: '匯入缺曠檔', href: '#/leave' });
    if (view.kind === 'class') {
      const n = rollEditCount(view.cls);
      if (n) rows.push({ mark: '●', text: `本班有 ${n} 格補登，和學務處紀錄不同`, label: '看補登', href: '#/roll' });
    }
  }
  const open = issues?.open.length ?? 0;
  if (open) rows.push({ mark: '●', text: `待處理 ${open} 件`, label: '看待處理', href: '#/todo' });
  return rows;
}

function downloads(view) {
  const attrs = view.kind === 'class' ? raw(`data-scope="class" data-cls="${view.cls.id.replace(/"/g, '&quot;')}"`) : raw('data-scope="school"');
  const btn = (report, label) => html`<button type="button" class="btn sm" data-action="dl-open-dialog" data-report="${report}" ${attrs}>${fileIcon('files')}${label}</button>`;
  return html`<div class="home-downloads"><h3>常用下載</h3>${btn('slip', '預警單')}${view.kind === 'school' ? btn('school', '全校總表') : ''}${btn('evidence', '缺課明細表')}</div>`;
}

function controlCenter(app, { flow, model, members, issues, view }) {
  const rows = todoRows(app, model, members, issues, view);
  const body = html`${tiles(flow, model)}
    <div class="home-bottom"><div class="home-week"><h3>本週該做</h3>
      ${rows.length ? html`<ul class="plain-list">${rows.map((r) => html`<li><span>${r.mark} ${r.text}</span><a class="btn sm" href="${r.href}">${r.label}</a></li>`)}</ul>` : html`<p class="small muted">✓ 這週沒有要做的事。</p>`}</div>
      ${model.ready ? downloads(view) : ''}</div>`;
  if (view.kind === 'student') {
    const done = flow.steps.filter((s) => tileOf(s, model).kind === 'ok').length;
    return html`<details class="card home-center"><summary>控制中心　本班六塊拼圖：${done} 塊完成${done < 6 ? `，! ${6 - done} 塊待處理` : ''}</summary>${body}</details>`;
  }
  return html`<section class="card home-center" aria-labelledby="home-center-h"><div class="card-head"><h2 id="home-center-h">控制中心</h2><span class="small muted">六塊拼圖拼齊，上面的數字才完整；點一塊進那一步</span></div>${body}</section>`;
}

// ---------- 整頁 ----------

/**
 * @param {object} app
 * @param {{ flow: object, issues: object|null, model: object, members: object[], scope: { cross: boolean, range?: object, cls?: object }, studentId?: string }} o
 */
export function homeView(app, { flow, issues, model, members, scope, studentId }) {
  const scopeName = scope.cross ? (scope.range?.grade != null ? GRADE_NAMES[scope.range.grade] : '全校') : scope.cls?.name ?? '';
  let view = { kind: scope.cross ? (scope.range?.grade != null ? 'grade' : 'school') : 'class', label: scopeName };
  if (model.ready && !scope.cross) {
    view.cls = model.classes[0];
    const row = studentId ? view.cls.students.find((s) => s.student.id === studentId) : null;
    if (row) view = { kind: 'student', cls: view.cls, row, label: nameOf(row.student) };
  }
  const head = view.kind === 'student' ? `${view.label} 請假情形` : `${scopeName}請假情形`;
  if (!model.ready) {
    return html`<div class="page home"><div class="page-head"><div class="ph-main"><h1>${head}</h1><p class="sub">資料還不齊，拼齊下面幾塊就看得到數字。</p></div></div>
      ${controlCenter(app, { flow, model, members, issues, view })}</div>`;
  }
  const leaves = view.kind === 'student' ? view.cls.leaves.filter((x) => x.sid === view.row.student.id) : allLeaves(model);
  const teacher = view.kind === 'class' ? homeroomOf(app.data, view.cls.cls) : '';
  const sub = model.through
    ? `${view.kind === 'student' ? `${view.cls.name}・` : teacher ? `導師：${teacher}・` : ''}缺曠資料到第 ${model.week} 週　${day(model.through)}`
    : '還沒有缺曠資料';
  const stale = model.stale ? html`<div class="note warn home-stale">! 缺曠資料只到 ${day(model.through)}，少了 ${model.stale.weeks.length || 1} 週。下面的數字都只算到那天。<a class="btn sm primary no-print" href="#/leave">匯入缺曠檔</a></div>`
    : !model.through ? html`<div class="note warn home-stale">! 還沒有缺曠資料。<a class="btn sm primary no-print" href="#/leave">匯入缺曠檔</a></div>` : '';
  return html`<div class="page home">
    <div class="page-head"><div class="ph-main"><h1>${head}</h1><p class="sub">${sub}</p></div></div>
    ${printHead(app.data, model.through)}
    ${stale}
    ${stats(app, model, leaves, view)}
    <div class="home-main">
      ${chartFor(app, model, leaves, view)}
      <div class="home-side">${view.kind === 'student' ? studentSide(view) : html`${view.kind !== 'class' ? topCard(app, model) : ''}${streakCard(app, model)}`}</div>
    </div>
    ${view.kind === 'student' ? '' : printReached(app.data, model)}
    ${controlCenter(app, { flow, model, members, issues, view })}
  </div>`;
}
