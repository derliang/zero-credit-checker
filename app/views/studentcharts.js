// 學生頁的圖表卡（缺曠日曆、各科離 1/3 多遠、學分占比）與單科明細的圖表卡（累計曲線、應出席節數怎麼算）。
// DESIGN.md §53.3；模擬頁 V3、V4、V8、V11。資料在 app/studentcharts.js。
import { html, raw, fmtDate, periodLabel, modeLabel, officialOf } from '../ui.js';
import { coverageTab } from './coverage.js';
import { chartCard } from './chartcard.js';
import { seatName } from './overview.js';
import { typeLabel } from '../leavecounts.js';
import { gapSentence, ratioText } from '../../src/wording.js';
import { weekMonday, weekCount, weekNo } from '../../src/weeks.js';
import { addDays, localDay } from '../../src/date.js';
import {
  studentCalendar, dataWeek, cumulativeByWeek, projectReach, thirdOf, remainingLessons, creditShare, denominatorSteps,
} from '../studentcharts.js';

const WEEKDAYS = ['週一', '週二', '週三', '週四', '週五'];
const enc = encodeURIComponent;
const pct = (n, of) => (of > 0 ? Math.round((n / of) * 100) : 0);
const width = (n, of) => (of > 0 ? Math.max(0, Math.min(100, (n / of) * 100)).toFixed(2) : '0');
const short = (d) => fmtDate(d, false);

/** 設計稿 P08：缺課長條＋1/3 虛線刻度；長條以 1/2 應出席節數為滿格，虛線落在 2/3 處 */
export function gapBar(m, level) {
  const full = Math.max(1, m.total / 2);
  const w = Math.min(100, Math.round((m.numerator / full) * 100));
  const tone = level === 'reached' ? 'danger' : level === 'near' ? 'warn' : level === 'watch' ? 'info' : '';
  return html`<div class="gap-bar ${tone}" aria-hidden="true"><i style="width:${w}%"></i><b class="gap-third"></b></div>`;
}

// ---------- 缺曠日曆 ----------

const dayText = (d) => `第 ${d.week} 週・${fmtDate(d.date)}`;
const kinds = (list) => {
  const n = new Map();
  for (const x of list) n.set(x.type, (n.get(x.type) ?? 0) + 1);
  return [...n].map(([t, c]) => `${typeLabel(t)} ${c} 節`).join('、');
};

/** until＝缺曠資料到哪一天；之後的日子畫虛線框，不能看成「沒缺課」（#245） */
function calendarCell(app, d, until) {
  const pending = d.future || !until || d.date > until;
  if (!d.inTerm) return html`<td class="cal-out"></td>`;
  if (d.n) return html`<td class="${d.hard ? 'cal-hard' : 'cal-soft'}"><button type="button" data-action="ui" data-key="stuDay" data-value="${d.date}" aria-pressed="${app.ui.stuDay === d.date}" aria-label="${dayText(d)}：${kinds(d.list)}" title="${dayText(d)}：${kinds(d.list)}">${d.n}</button></td>`;
  if (d.off) return html`<td class="cal-off">放假</td>`;
  if (d.exam) return html`<td class="cal-off${pending ? ' cal-future' : ''}">考</td>`;
  return pending ? html`<td class="cal-future"></td>` : html`<td>·</td>`;
}

function dayDetail(app, cls, studentId, day) {
  if (!day) return '';
  return html`<div class="stu-day" role="status"><b>${dayText(day)}</b>
    <ul class="plain-list">${day.list.map((x) => html`<li>${periodLabel(x.period)}・${typeLabel(x.type)}</li>`)}</ul>
    <a class="btn sm no-print" href="#/student/${enc(studentId)}?class=${enc(cls.id)}&tab=leave&at=${day.date}">看缺曠紀錄 ›</a></div>`;
}

function calendarTab(app, cls, result, st, week, today, through) {
  const data = app.data;
  const id = st.student.id;
  const cal = studentCalendar(data, cls, result, id, today);
  const until = through || (st.absences ?? []).filter((a) => !a.planned).reduce((m, a) => (a.date > m ? a.date : m), '');
  const picked = cal.weeks.flatMap((w) => w.days).find((d) => d.date === app.ui.stuDay && d.n);
  const body = html`<div class="scroll"><table class="grid stu-cal"><thead><tr><th>週次</th>${cal.weeks.map((w) => html`<th>${w.week}</th>`)}</tr></thead>
    <tbody>${WEEKDAYS.map((name, i) => html`<tr><th scope="row">${name}</th>${cal.weeks.map((w) => calendarCell(app, w.days[i], until))}</tr>`)}</tbody></table></div>
    <p class="small muted">實色格＝曠課、事假、缺；淡色格＝其他假別；數字＝節數；考＝考試；虛線框＝還沒到或缺曠資料還沒匯入。點有數字的一天看節次。${cal.weekend ? `另有 ${cal.weekend} 節在週末（補課日），列在表格版。` : ''}</p>
    ${dayDetail(app, cls, id, picked)}`;
  const table = html`<div class="scroll"><table class="t"><thead><tr><th>週次</th><th>日期</th><th>節次</th><th>假別</th></tr></thead>
    <tbody>${cal.leaves.map((x) => html`<tr><td>${weekNo(data, x.date)}</td><td class="nw">${fmtDate(x.date)}</td><td>${periodLabel(x.period)}</td><td>${typeLabel(x.type)}</td></tr>`)}</tbody></table></div>`;
  const hardDays = cal.weeks.flatMap((w) => w.days).filter((d) => d.hard);
  const byDay = WEEKDAYS.map((_, i) => cal.weeks.filter((w) => w.days[i].hard).length);
  const top = Math.max(...byDay);
  const recent = hardDays.filter((d) => week && d.week > week - 4 && d.week <= week).length;
  const point = !week ? '還沒有缺曠資料。' : !hardDays.length ? '到目前沒有曠課、事假、缺。'
    : `${WEEKDAYS[byDay.indexOf(top)]}缺得最多（有 ${top} 天）；資料最後 4 週有 ${recent} 天曠課、事假、缺。`;
  return { body, table, point };
}

// ---------- 各科離 1/3 多遠 ----------

function projectionText(data, p) {
  if (!p) return '';
  return p.within ? `照最近 ${p.span} 週速度，預計第 ${p.week} 週（${short(weekMonday(data, p.week))} 那週）達 1/3（推估）` : `照最近 ${p.span} 週速度，本學期結束前不會達（推估）`;
}

function marginTab(app, result, st, week, { mode, variant, today }) {
  const data = app.data;
  const total = weekCount(data);
  const rows = st.subjects.map((sr) => {
    const held = !!sr.hold?.length;
    const m = sr.modes[mode][variant];
    const left = remainingLessons(result.subjects.find((s) => s.subject === sr.subject), st.student, mode, today);
    const p = held || !m.total ? null : projectReach(cumulativeByWeek(data, result, st.student.id, sr.subject, mode, variant), week, thirdOf(m.total), total);
    return { sr, held, m, left, p };
  });
  const state = (r) => (r.held ? html`<span class="pill danger">✕ 暫停判定</span>` : r.m.level === 'no_sessions' ? '—'
    : r.m.reached ? html`<span class="pill danger">✕ 已達 1/3</span>`
      : html`${r.m.level === 'near' ? html`<span class="pill warn">! 預警</span> ` : ''}${gapSentence(r.m.remaining)}`);
  const body = html`<div class="scroll"><table class="t stack stu-margin"><thead><tr><th class="l">科目</th><th class="l gap-col">缺課／應出席（虛線＝1/3）</th><th class="l">狀態</th><th class="num">本學期還剩</th><th class="l">推估</th></tr></thead>
    <tbody>${rows.map((r) => html`<tr><td class="td-head l">${r.sr.subject}</td>
      <td class="l gap-col" data-label="缺課">${r.held ? '—' : html`${gapBar(r.m, r.m.level)}<span class="small muted">${r.m.numerator}／${r.m.total}</span>`}</td>
      <td class="l" data-label="狀態">${state(r)}</td><td class="num nw" data-label="本學期還剩">${r.left} 節課</td>
      <td class="l small" data-label="推估">${projectionText(data, r.p) || '—'}</td></tr>`)}</tbody></table></div>`;
  const reached = rows.filter((r) => !r.held && r.m.reached).map((r) => r.sr.subject);
  const soon = rows.filter((r) => r.p?.within).sort((a, b) => a.p.week - b.p.week)[0];
  const point = [reached.length ? `${reached.join('、')}已達 1/3。` : '目前沒有科目達 1/3。',
    soon ? `照最近的速度，${soon.sr.subject}最早在第 ${soon.p.week} 週達 1/3（推估）。` : ''].join('');
  return { body, point };
}

// ---------- 學分占比 ----------

const LEVEL_TEXT = { reached: '✕ 已達 1/3', near: '! 預警', other: '未達預警', held: '✕ 暫停判定' };

function creditTab(result, st, { mode, variant }) {
  const c = creditShare(result, st, mode, variant);
  const other = c.total - c.reachedCredits - c.nearCredits;
  const names = (list) => list.map((x) => `${x.subject} ${x.credits}`).join('、');
  const ratio = pct(c.missed, c.lessons);
  const body = html`<h3 class="chart-sub">本學期學分</h3>
    <div class="share-bar" aria-hidden="true">${[['reached', c.reachedCredits], ['near', c.nearCredits], ['other', other]].map(([k, n]) => (n > 0 ? raw(`<i class="${k}" style="width:${width(n, c.total)}%"></i>`) : ''))}</div>
    <p class="share-legend small"><b class="t-danger">✕ 已達 1/3 ${c.reachedCredits} 學分（${pct(c.reachedCredits, c.total)}%）</b><b class="st-warn">! 預警 ${c.nearCredits} 學分（${pct(c.nearCredits, c.total)}%）</b><span>其他 ${other} 學分</span><span>共 ${c.total} 學分</span></p>
    ${c.reached.length || c.near.length ? html`<p class="small muted">${[c.reached.length ? `已達：${names(c.reached)}` : '', c.near.length ? `預警：${names(c.near)}` : ''].filter(Boolean).join('　')}</p>` : ''}
    ${c.unknown.length ? html`<p class="small st-warn">! ${c.unknown.join('、')}還沒有學分，不計入上面的比例。</p>` : ''}
    <h3 class="chart-sub">學期缺課比例</h3>
    <div class="ratio-row"><div class="ratio-bar" aria-hidden="true"><i style="width:${width(c.missed, c.lessons)}%"></i><b></b></div>
      <span class="small">${ratio}%　各科缺課節數 ${c.missed}／應出席節數 ${c.lessons}；直線＝1/3</span></div>
    ${c.held.length ? html`<p class="small muted">${c.held.join('、')}暫停判定，不算已達或預警，也不進缺課比例。</p>` : ''}`;
  const table = html`<div class="scroll"><table class="t"><thead><tr><th class="l">科目</th><th class="num">學分</th><th class="l">判定</th></tr></thead>
    <tbody>${c.rows.map((r) => html`<tr><td class="l">${r.subject}</td><td class="num">${r.credits ?? '—'}</td><td class="l">${LEVEL_TEXT[r.level]}</td></tr>`)}</tbody></table></div>`;
  const point = `${c.total} 學分中已有 ${c.reachedCredits} 學分達 1/3、${c.nearCredits} 學分在預警；學期缺課比例 ${ratio}%。`;
  return { body, table, point };
}

/** 學生頁「各科判定」的圖表卡。主圖＝缺曠日曆（§53.3） */
export function studentCharts(app, cls, result, st, { mode, variant, through, today = localDay() }) {
  const week = dataWeek(app.data, st, through);
  // 本班一列，加上這位學生的轉入、休學（模擬頁 V5）
  const cover = coverageTab(app, app.data.classes.filter((c) => c.id === cls.id), { student: st.student, today });
  return chartCard({
    id: 'stuc', ui: app.ui, title: `${seatName(st.student)}・圖表`,
    tabs: [
      { key: 'calendar', label: '缺曠日曆', ...calendarTab(app, cls, result, st, week, today, through) },
      { key: 'margin', label: '各科離 1/3 多遠', ...marginTab(app, result, st, week, { mode, variant, today }) },
      { key: 'credit', label: '學分與缺課比例', ...creditTab(result, st, { mode, variant }) },
      ...(cover ? [cover] : []),
    ],
  });
}

// ---------- 單科：累計曲線 ----------

function curveTab(app, result, st, sr, { mode, variant, through }) {
  const data = app.data;
  const total = weekCount(data);
  const week = dataWeek(data, st, through);
  const held = !!sr.hold?.length;
  const m = sr.modes[mode][variant];
  if (!week || !m.total) return { body: html`<p class="muted">${week ? '應出席節數是 0，畫不出曲線。' : '還沒有缺曠資料。'}</p>`, point: '匯入缺曠檔後，這裡顯示每週累計的缺課節數。' };
  const cum = cumulativeByWeek(data, result, st.student.id, sr.subject, mode, variant);
  const third = thirdOf(m.total);
  const near = data.settings.near ?? { numerator: 1, denominator: 4 };
  const warnAt = Math.ceil((m.total * near.numerator) / near.denominator);
  const p = held ? null : projectReach(cum, week, third, total);
  const narrow = !!globalThis.window?.matchMedia?.('(max-width: 719px)').matches;   // 手機用窄的畫布，字才讀得到
  const w = narrow ? 340 : 720;
  const right = w - (narrow ? 58 : 90);
  const top = Math.max(10, Math.ceil((Math.max(third, cum[week]) * 1.25) / 10) * 10);
  const x = (n) => 36 + ((n - 1) / Math.max(1, total - 1)) * (right - 36);
  const y = (n) => 200 - (Math.min(n, top) / top) * 180;
  const points = Array.from({ length: week }, (_, i) => `${x(i + 1).toFixed(1)},${y(cum[i + 1]).toFixed(1)}`).join(' ');
  const line = (cls, value, label) => html`<line class="${cls}" x1="36" x2="${right}" y1="${y(value)}" y2="${y(value)}"/><text class="lab" x="${right + 4}" y="${y(value) + 4}">${label}</text>`;
  const svg = html`<svg class="trend cum-chart" viewBox="0 0 ${w} 220" role="img" aria-label="${sr.subject}每週累計缺課節數，第 1 到第 ${week} 週，目前 ${cum[week]} 節，1/3 門檻 ${third} 節">
    ${[0, top / 2, top].map((t) => html`<line class="axis" x1="36" x2="${right}" y1="${y(t)}" y2="${y(t)}"/><text x="30" y="${y(t) + 4}" text-anchor="end">${t}</text>`)}
    ${Array.from({ length: total }, (_, i) => i + 1).filter((n) => n === 1 || n % 5 === 0).map((n) => html`<text x="${x(n)}" y="216" text-anchor="middle">${n}</text>`)}
    ${line('at-third', third, `1/3＝${third}`)}${warnAt < third ? line('at-near', warnAt, `${ratioText(near)}＝${warnAt}`) : ''}
    <line class="through" x1="${x(week)}" x2="${x(week)}" y1="20" y2="200"/>
    <polyline class="actual" points="${points}"/><circle class="actual" cx="${x(week)}" cy="${y(cum[week])}" r="4"/>
    ${p?.within ? html`<line class="guess" x1="${x(week)}" y1="${y(cum[week])}" x2="${x(p.week)}" y2="${y(third)}"/><circle class="guess" cx="${x(p.week)}" cy="${y(third)}" r="5"/>` : ''}
  </svg>`;
  const body = html`<div>${svg}<p class="small muted">實線＝實際累計（資料到第 ${week} 週）；紅線＝1/3 門檻${warnAt < third ? '、虛線＝預警門檻' : ''}${p?.within ? '；虛點線＝推估' : ''}。橫軸是週次。</p></div>`;
  const table = html`<div class="scroll"><table class="t"><thead><tr><th>週次</th><th>日期</th><th class="num">本週缺課</th><th class="num">累計</th></tr></thead>
    <tbody>${Array.from({ length: week }, (_, i) => i + 1).map((n) => html`<tr><td>${n}</td><td class="nw">${short(weekMonday(data, n))}～${short(addDays(weekMonday(data, n), 4))}</td><td class="num">${cum[n] - cum[n - 1]}</td><td class="num">${cum[n]}</td></tr>`)}</tbody></table></div>`;
  const now = `已缺 ${cum[week]} 節`;
  const point = held ? `${now}；這一科暫停判定，不推估。`
    : m.reached ? `${now}，已達 1/3。`
      : `${now}，${gapSentence(m.remaining)}；${p ? `${projectionText(data, p)}。` : week < 2 ? '資料不到兩週，不推估。' : '最近沒有缺課，不推估。'}`;
  return { body, table, point };
}

// ---------- 單科：應出席節數怎麼算 ----------

function breakdownTab(app, subject, sr, { mode, variant, rules, types }) {
  const d = denominatorSteps(subject, sr, mode, variant, rules, types);
  const held = !!sr.hold?.length;
  let running = d.base;
  const scale = Math.max(1, d.base, d.total, ...d.steps.map((s) => (running += s.n)));
  running = d.base;
  const rows = d.steps.map((s) => {
    const left = s.n < 0 ? running + s.n : running;
    running += s.n;
    return { ...s, left, size: Math.abs(s.n) };
  });
  const bar = (cls, left, size, extra = '') => html`<div class="step-track" aria-hidden="true">${size ? raw(`<i class="${cls}" style="left:${width(left, scale)}%;width:${width(size, scale)}%"></i>`) : ''}${extra}</div>`;
  const open = rows.find((s) => s.key === app.ui.subjSeg && s.sessions.length);
  const label = (s) => `${s.n < 0 ? '−' : s.n > 0 ? '＋' : '−'} ${s.label}`;
  const body = html`<div class="steps">
    <p class="small"><b>${modeLabel(mode)}</b> <span class="pill info">${officialOf(app.data) === mode ? '正式' : '參考'}</span> 1/3 門檻＝${d.threshold} 節（紅色刻度）</p>
    <div class="step-row"><span>原定節數</span>${bar('base', 0, d.base)}<b>${d.base}</b></div>
    ${rows.map((s) => html`<div class="step-row">${s.sessions.length
    ? html`<button type="button" class="btn sm ghost step-name" data-action="ui" data-key="subjSeg" data-value="${app.ui.subjSeg === s.key ? '' : s.key}" aria-expanded="${open?.key === s.key}">${label(s)} ${open?.key === s.key ? '▾' : '▸'}</button>`
    : html`<span>${label(s)}</span>`}${bar(s.n < 0 ? 'cut' : 'add', s.left, s.size)}<b>${s.n < 0 ? `−${s.size}` : s.n > 0 ? `＋${s.size}` : '0'}</b></div>`)}
    <div class="step-row total"><span>應出席節數</span>${bar('final', 0, d.total, d.total ? raw(`<s style="left:${width(d.threshold, scale)}%"></s>`) : '')}<b>${d.total}</b></div>
    ${open ? html`<div class="stu-day"><b>${label(open)}（${open.sessions.length} 節）</b><div class="scroll"><table class="t"><thead><tr><th>週次</th><th>日期</th><th>節次</th><th class="l">事由</th></tr></thead>
      <tbody>${open.sessions.map((x) => html`<tr><td>${weekNo(app.data, x.date)}</td><td class="nw">${fmtDate(x.date)}</td><td>${periodLabel(x.period)}</td><td class="l">${x.label}</td></tr>`)}</tbody></table></div></div>` : ''}
  </div>`;
  const cut = rows.filter((s) => s.n < 0).map((s) => `${s.label} ${s.size} 節`);
  const point = `原定 ${d.base} 節${cut.length ? `，扣掉${cut.join('、')}` : ''}，應出席 ${d.total} 節；缺課達 ${d.threshold} 節就是 1/3。${held ? '這一科暫停判定，數字只供核對。' : ''}`;
  return { body, point };
}

/** 單科明細的圖表卡。主圖＝累計曲線（§53.3） */
export function subjectCharts(app, result, st, subject, sr, opts) {
  return chartCard({
    id: 'subjc', ui: app.ui, title: `${sr.subject}・圖表`,
    tabs: [
      { key: 'curve', label: '累計曲線', ...curveTab(app, result, st, sr, opts) },
      { key: 'steps', label: '應出席節數怎麼算', ...breakdownTab(app, subject, sr, opts) },
    ],
  });
}
