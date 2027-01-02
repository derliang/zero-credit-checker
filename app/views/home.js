// 首頁的圖卡（和檢核結果合併後由 app/views/overview.js 使用），以及個人視角、「還差幾步」畫面（DESIGN.md §52、§61）。
import { fileIcon } from '../filebtn.js';
import { html, raw, fmtDate } from '../ui.js';
import { addDays } from '../../src/date.js';
import {
  MIX, weekly, topClasses, streaks,
  weekdayPeriod, typeMix, studentWeeks, WEEK_PAGE, calendarGrid, subjectMargins,
} from '../home.js';
import { weekNo, weekMonday } from '../../src/weeks.js';
import { chartCard, heatCell, heatLevel } from './chartcard.js';
import { seatName } from './overview.js';
import { typeLabel } from '../leavecounts.js';
import { printHead } from '../printhead.js';
import { homeBar, quickDownloads } from './homebar.js';
import { waivedNote, waivedTag } from '../decisionlist.js';

const enc = encodeURIComponent;
export const homeClassHref = (id) => `#/home?class=${enc(id)}`;
export const homeGradeHref = (g) => `#/home?range=grade:${g}`;
export const homeStudentHref = (classId, sid) => `#/home/${enc(sid)}?class=${enc(classId)}`;


const WEEKDAYS = ['週一', '週二', '週三', '週四', '週五'];
const day = (iso) => fmtDate(iso);
const nameOf = (s) => seatName(s);

// ---------- 個人視角的四格數字 ----------

const stat = (label, value, note = '') => html`<div class="home-stat card"><span class="small muted">${label}</span><b class="home-num">${value}</b>${note ? html`<span class="small">${note}</span>` : ''}</div>`;
const asOfNote = (model) => (model.stale ? html`<span class="pill warn">! 資料到 ${day(model.through)}</span>` : '');
const pill = (cls, text) => html`<span class="pill ${cls}">${text}</span>`;

function studentStats(app, model, view) {
  const stale = asOfNote(model);
  const row = view.row;
  const reached = row.model?.subjects.filter((s) => s.level === 'reached') ?? [];
  const closest = row.model?.subjects.filter((s) => s.level !== 'reached' && s.left != null).sort((a, b) => a.left - b.left)[0];
  const h = view.cls.half.get(row.student.id);
  return html`<div class="home-stats">${stat('列入各科（全學期）', `${row.counted} 節`, html`${['absent', 'personal', 'missing'].map((t) => `${typeLabel(t)} ${row.types?.[t] ?? 0}`).join('・')} ${stale}`)}
    ${stat('已達 1/3', `${reached.length} 科`, html`${reached.length ? html`${pill('danger', '✕ 已達')} ${reached.map((s, i) => html`${i ? '、' : ''}${s.subject}${waivedTag(app.data, view.cls.id, row.student.id, s.subject)}`)}` : ''} ${stale}`)}
    ${stat('最接近的科目', closest?.subject ?? '—', html`${closest ? html`${closest.level === 'near' ? pill('warn', '! 預警') : ''} 再缺 ${closest.left} 節就達 1/3` : ''} ${stale}`)}
    ${stat('1/2 適性輔導', h?.total ? `${Math.round((h.missed / h.total) * 100)}%` : '—', html`${h?.total ? `${h.missed} 節／${h.total} 節，門檻 ${Math.ceil(h.total / 2)} 節（公假除外）` : ''} ${stale}`)}</div>`;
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
    <div class="scroll"><table class="grid home-heat stu-week" data-freeze="2"><thead><tr>${head('seat', '座號・學生')}${head('sum', '合計')}${weeks.map((w) => html`<th class="wk">第${w}週${data.semester.startDate ? html`<small>${day(w)}</small>` : ''}</th>`)}</tr></thead>
    <tbody>${rows.map((r) => html`<tr><th scope="row"><a href="${href(cls.id, r.student.id)}">${nameOf(r.student)}</a></th><td class="sum">${r.sum}</td>${r.cells.map((n) => heatCell(heatLevel(n, max), n || ''))}</tr>`)}</tbody></table></div>`;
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

export function homeChart(app, model, leaves, view) {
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

export function streakCard(app, model) {
  const list = streaks(app.data, model);
  return html`<section class="card"><h2>連續缺課 3 天以上</h2>
    ${list.length ? html`<div class="scroll"><table class="t"><thead><tr><th>班級</th><th>學生</th><th>連續天數</th><th>最後到校</th><th class="no-print">操作</th></tr></thead>
      <tbody>${list.map((x) => html`<tr><td>${x.className}</td><td>${nameOf(x.student)}</td><td>${x.days} 天</td><td>${x.lastAt ? day(x.lastAt) : '—'}</td>
        <td class="no-print"><a href="${homeStudentHref(x.classId, x.student.id)}">學生頁</a></td></tr>`)}</tbody></table></div>` : html`<p class="small muted">目前沒有。</p>`}
    <p class="small muted">給輔導室提早介入；不含公假。第 1～7 節都有請假紀錄才算一天，假日不中斷。</p></section>`;
}

export function topCard(app, model) {
  const list = model.stale ? [] : topClasses(app.data, model);
  const max = Math.max(1, ...list.map((c) => c.total));
  return html`<section class="card"><h2>本週請假最多的班</h2>
    ${list.length ? html`<ul class="plain-list home-top">${list.map((c) => html`<li><a href="${homeClassHref(c.id)}">${c.name} ›</a>${bar([['hard', c.used], ['soft', c.total - c.used]], max)}<span class="small muted">${c.total} 節（列入各科 ${c.used}）</span></li>`)}</ul>
      <p class="small muted no-print">點班級，「目前查看」換成那一班。</p>` : html`<p class="small muted">${model.stale ? '本週還沒有缺曠資料。' : '本週沒有請假紀錄。'}</p>`}</section>`;
}

function studentSide(view) {
  const sid = view.row.student.id;
  return html`<section class="card no-print"><h2>這位學生</h2><div class="actions">
    <a class="btn" href="#/student/${enc(sid)}?class=${enc(view.cls.id)}">各科判定</a>
    <button type="button" class="btn" data-action="dl-open-dialog" data-scope="student" data-cls="${view.cls.id}" data-student="${sid}" data-report="slip">${fileIcon('files')}下載預警單</button></div></section>`;
}

// ---------- 五步還沒做完（#505） ----------

const STEP_GO = { classes: '匯入學生名冊', timetable: '匯入全校課表', calendar: '設定學期', moves: '匯入調課單', leave: '匯入缺曠檔' };
const STEP_TODO = { moves: '還沒匯入；這學期沒有調課也可以在調課單頁標記', leave: '還沒有缺曠資料' };

function stepList(flow) {
  const left = flow.steps.filter((s) => s.state === 'todo');
  const title = left.length ? `還差 ${left.length} 步就看得到檢核結果` : `還看不到檢核結果：${flow.result.summary}`;
  return html`<div class="page home"><div class="page-head"><div class="ph-main"><h1>${title}</h1><p class="sub">五步做完，這一頁就是檢核結果。</p></div></div>
    <section class="card" aria-label="五個步驟"><ol class="hm-steps">${flow.steps.map((s) => {
    const todo = s.state === 'todo';
    const now = todo && s === left[0];
    return html`<li class="hm-step"><span class="num ${todo ? (now ? 'now' : '') : s.state === 'attn' ? 'attn' : 'done'}">${s.num}</span>
      <span class="hm-step-t"><b>${s.label}</b><span class="small muted">${todo ? STEP_TODO[s.key] ?? s.summary : `${s.state === 'attn' ? '! ' : '✓ '}${s.summary}`}</span></span>
      ${todo || s.state === 'attn' ? html`<a class="btn sm${now ? ' primary' : ''}" href="${s.route}">${todo ? STEP_GO[s.key] : '去處理'}</a>` : ''}</li>`;
  })}</ol></section></div>`;
}

// ---------- 整頁 ----------

/**
 * 個人視角與「還差幾步」畫面。全校、年級、班級做完五步後由 overviewView 畫（app/render.js 決定）。
 * @param {object} app
 * @param {{ flow: object, issues: object|null, model: object, members: object[], studentId?: string }} o
 */
export function homeView(app, { flow, issues, model, members, studentId }) {
  const cls = model.ready && studentId ? model.classes.find((c) => c.students.some((s) => s.student.id === studentId)) : null;
  if (!cls) return stepList(flow);
  const row = cls.students.find((s) => s.student.id === studentId);
  const view = { kind: 'student', cls, row, label: nameOf(row.student) };
  const leaves = cls.leaves.filter((x) => x.sid === studentId);
  const sub = model.through ? `${cls.name}・缺曠資料到第 ${model.week} 週　${day(model.through)}` : '還沒有缺曠資料';
  return html`<div class="page home">
    <div class="page-head"><div class="ph-main"><h1>${view.label} 請假情形</h1><p class="sub">${sub}</p></div></div>
    ${printHead(app.data, model.through)}
    ${homeBar(app, { classes: members, model, view, issues, downloads: quickDownloads(view) })}
    ${studentStats(app, model, view)}
    <div class="home-main">
      ${homeChart(app, model, leaves, view)}
      <div class="home-side">${studentSide(view)}</div>
    </div>
  </div>`;
}
