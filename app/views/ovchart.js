// 檢核結果的圖表卡（DESIGN.md §53.3；模擬頁 ui-第二輪/V1、V2）：全校、年級＝風險熱度圖；班級＝節次熱度圖；各有每週人數趨勢。
// 點列往下一層，點格子在圖下列出是誰。資料在 app/ovchart.js。
import { html, fmtDate, periodLabel, officialOf } from '../ui.js';
import { riskRows, riskGrid, weeklyLevels, slotDetail } from '../ovchart.js';
import { homeModel, allLeaves, weekdayPeriod } from '../home.js';
import { studentWeekTab } from './home.js';
import { chartCard, heatCell, heatLevel } from './chartcard.js';
import { coverageTab } from './coverage.js';
import { seatName, subjHref, stuHref } from './overview.js';
import { gradeHref, classHref } from './crosspanel.js';
import { remindFor } from '../../src/constants.js';
import { waivedTag } from '../decisionlist.js';
import { weekNo, weekCount, weekMonday } from '../../src/weeks.js';

const WEEKDAYS = ['週一', '週二', '週三', '週四', '週五'];
const NAMES_CAP = 40;

// ---------- 風險熱度 ----------

function riskTab(app, cls, result, students, { cross, unknown, variant, mode }) {
  const ui = app.ui;
  const rows = riskRows(app.data, { cross, cls, members: cls.members ?? [], range: ui.range });
  const order = cross ? undefined : (name) => result.subjects.find((s) => s.subject === name)?.credits;
  const grid = riskGrid(rows, students, { variant, mode, fallbackId: cls.id, creditsOf: order });
  if (unknown || !grid.subjects.length) {
    const text = unknown ? `—（${unknown}）` : '目前沒有科目有人已達 1/3 或要預警。';
    return { body: html`<p class="muted">${text}</p>`, point: unknown ? `${unknown}，不代表沒有缺課。` : text };
  }
  const hrefOf = (r) => (!cross ? '' : r.grade != null ? gradeHref(r.grade) : classHref(r.classId));
  const text = (c) => [c.reached.length ? `✕${c.reached.length}` : '', c.near.length ? `!${c.near.length}` : ''].filter(Boolean).join(' ');
  const cell = (row, subject) => {
    const c = row.cells.get(subject);
    if (!c) return html`<td class="risk-none">·</td>`;
    const key = `${row.key}|${subject}`;
    const label = `${row.label} ${subject}：${[c.reached.length ? `已達 1/3 ${c.reached.length} 人` : '', c.near.length ? `預警 ${c.near.length} 人` : ''].filter(Boolean).join('、')}`;
    return html`<td class="${c.reached.length ? 'risk-all' : 'risk-near'}"><button type="button" aria-pressed="${ui.ovCell === key}" aria-label="${label}" data-action="ui" data-key="ovCell" data-value="${ui.ovCell === key ? '' : key}">${text(c)}</button></td>`;
  };
  const head = cross ? (grid.rows[0]?.grade != null ? '年級' : '班級') : '班級';
  const picked = grid.rows.flatMap((r) => grid.subjects.map((s) => ({ r, s, c: r.cells.get(s) }))).find((x) => x.c && `${x.r.key}|${x.s}` === ui.ovCell);
  const people = (list, subject, reached = false) => html`<ul class="plain-list risk-names">${list.slice(0, NAMES_CAP).map((st) => html`<li><a href="${subjHref(st, subject)}">${cross ? `${st.className} ` : ''}${seatName(st.student)} ›</a>${reached ? waivedTag(app.data, st.classId ?? cls.id, st.student.id, subject) : ''}</li>`)}${list.length > NAMES_CAP ? html`<li class="muted">等 ${list.length} 人</li>` : ''}</ul>`;
  const body = html`<div class="scroll"><table class="grid risk-heat" data-freeze="1"><thead><tr><th scope="col">${head}</th>${grid.subjects.map((s) => html`<th scope="col">${s}</th>`)}</tr></thead>
    <tbody>${grid.rows.map((r) => html`<tr><th scope="row">${hrefOf(r) ? html`<a href="${hrefOf(r)}">${r.label}<span class="no-print"> ›</span></a>` : r.label}</th>${grid.subjects.map((s) => cell(r, s))}</tr>`)}</tbody></table></div>
    <p class="small muted">✕n 已達 1/3 人數，!n 預警人數，· 沒有人；只列有人已達或預警的科目。<span class="no-print">${cross ? '點列往下一層、點格子看名單。' : '點格子看名單。'}</span></p>
    ${picked ? html`<div class="risk-detail" role="status"><b>${picked.r.label}・${picked.s}</b>
      ${picked.c.reached.length ? html`<p class="small">✕ 已達 1/3 ${picked.c.reached.length} 人</p>${people(picked.c.reached, picked.s, true)}` : ''}
      ${picked.c.near.length ? html`<p class="small">! 預警 ${picked.c.near.length} 人</p>${people(picked.c.near, picked.s)}` : ''}</div>` : ''}`;
  return { body, point: riskPoint(grid, cross) };
}

/** 重點：哪一格最集中 */
function riskPoint(grid, cross) {
  const cells = grid.rows.flatMap((r) => [...r.cells].map(([s, c]) => ({ r, s, c })));
  const top = (key) => cells.filter((x) => x.c[key].length).sort((a, b) => b.c[key].length - a.c[key].length)[0];
  const reached = top('reached');
  const near = top('near');
  const who = (x) => (cross ? `${x.r.label}${x.s}` : x.s);
  return [reached ? `${who(reached)}已達 1/3 的人最多（${reached.c.reached.length} 人）` : '目前沒有人已達 1/3',
    near ? `${who(near)}預警的人最多（${near.c.near.length} 人）` : '目前沒有人要預警'].join('；') + '。';
}

// ---------- 每週人數趨勢 ----------

const SERIES = [['reached', '已達'], ['near', '預警'], ['remind', '提醒']];

function trendTab(app, students, { lastDate, unknown, variant, mode }) {
  const data = app.data;
  const total = weekCount(data);
  const lastWeek = lastDate ? Math.min(total, Math.max(1, weekNo(data, lastDate))) : 0;
  if (unknown || !lastWeek) {
    const why = unknown || '還沒有缺曠資料';
    return { body: html`<p class="muted">—（${why}）</p>`, point: '匯入缺曠檔後，這裡顯示每週結束時已達、預警的人數。' };
  }
  const near = data.settings.near;
  const weeks = weeklyLevels(data, students, { variant, mode, near, lastWeek });
  const narrow = !!globalThis.window?.matchMedia?.('(max-width: 719px)').matches;
  const names = { reached: '已達', near: '預警', remind: `提醒 ${remindFor(near).numerator}/${remindFor(near).denominator}` };
  const top = Math.max(5, Math.ceil(Math.max(...weeks.flatMap((w) => SERIES.map(([k]) => w[k]))) / 5) * 5);
  const width = narrow ? 340 : 720;
  const right = narrow ? 328 : 620;
  const x = (w) => 40 + ((w - 1) / Math.max(1, total - 1)) * (right - 40);
  const y = (n) => 200 - (n / top) * 180;
  const last = weeks.at(-1);
  // 線尾的名字照數值由大到小排，太近就往下推開
  const labels = SERIES.map(([k]) => ({ k, at: y(last[k]) + 4 })).sort((a, b) => a.at - b.at);
  labels.forEach((l, i) => { if (i) l.at = Math.max(l.at, labels[i - 1].at + 14); });
  const now = x(lastWeek);
  const svg = html`<div><svg class="trend" viewBox="0 0 ${width} 226" role="img" aria-label="每週已達、預警、提醒人數折線圖，第 1 到第 ${lastWeek} 週">
    ${[0, top / 2, top].map((t) => html`<line class="axis" x1="40" x2="${right}" y1="${y(t)}" y2="${y(t)}"/><text x="34" y="${y(t) + 4}" text-anchor="end">${Number.isInteger(t) ? t : ''}</text>`)}
    ${Array.from({ length: total }, (_, i) => i + 1).filter((w) => w === 1 || w % 5 === 0).map((w) => html`<text x="${x(w)}" y="218" text-anchor="middle">${w}</text>`)}
    <line class="now" x1="${now}" x2="${now}" y1="20" y2="200"/><text x="${now}" y="14" text-anchor="${now > width - 60 ? 'end' : now < 70 ? 'start' : 'middle'}">資料到這週</text>
    ${SERIES.map(([k]) => html`<polyline class="${k}" points="${weeks.map((w) => `${x(w.week).toFixed(1)},${y(w[k]).toFixed(1)}`).join(' ')}"/><circle class="${k}" cx="${x(last.week)}" cy="${y(last[k])}" r="4"/>`)}
    ${narrow ? '' : labels.map((l) => html`<text class="lab" x="${Math.min(now + 8, 628)}" y="${l.at}">${names[l.k]} ${last[l.k]}</text>`)}
  </svg>${narrow ? html`<p class="small muted">粗實線＝已達（${last.reached} 人）；長虛線＝預警（${last.near} 人）；點線＝${names.remind}（${last.remind} 人）。</p>` : ''}</div>`;
  const table = html`<div class="scroll"><table class="t"><thead><tr><th>週次</th><th>週一日期</th><th>已達 1/3</th><th>預警</th><th>${names.remind}</th></tr></thead>
    <tbody>${weeks.map((w) => html`<tr><td>${w.week}</td><td>${fmtDate(weekMonday(data, w.week))}</td><td>${w.reached}</td><td>${w.near}</td><td>${w.remind}</td></tr>`)}</tbody></table></div>`;
  const before = weeks.at(-3) ?? weeks[0];
  const point = !last.reached ? `到第 ${lastWeek} 週沒有人已達 1/3。`
    : last.reached > before.reached ? `第 ${before.week} 週到第 ${lastWeek} 週，已達 1/3 從 ${before.reached} 人增加到 ${last.reached} 人。`
      : `到第 ${lastWeek} 週已達 1/3 共 ${last.reached} 人，最近沒有增加。`;
  return { body: svg, table, point };
}

// ---------- 節次熱度 ----------

function slotTab(app, model, cls, cross) {
  const data = app.data;
  const leaves = model.ready ? allLeaves(model).filter((x) => x.hard) : [];
  const grid = weekdayPeriod(data, leaves);
  const max = Math.max(0, ...grid.flatMap((r) => r.days));
  if (!max) return { body: html`<p class="muted">沒有曠課、事假、缺的紀錄。</p>`, point: '目前沒有曠課、事假、缺。' };
  const picked = app.ui.ovSlot;
  const names = new Map(model.classes.flatMap((c) => c.students.map((s) => [`${c.id}|${s.student.id}`, { student: s.student, classId: c.id, className: c.name }])));
  let detail = '';
  const [wd, p] = String(picked ?? '').split('_').map(Number);
  if (wd && p) {
    const list = slotDetail(leaves, wd, p);
    if (list.length) {
      detail = html`<div class="risk-detail" role="status"><b>${WEEKDAYS[wd - 1]}${periodLabel(p)}・${list.length} 人</b>
        <ul class="plain-list">${list.slice(0, NAMES_CAP).map((x) => { const s = names.get(`${x.classId}|${x.sid}`); return s ? html`<li><a href="${stuHref(s)}">${cross ? `${s.className} ` : ''}${seatName(s.student)} ›</a> <span class="small muted">${x.dates.map((d) => fmtDate(d)).join('、')}</span></li>` : ''; })}${list.length > NAMES_CAP ? html`<li class="muted">等 ${list.length} 人</li>` : ''}</ul></div>`;
    }
  }
  const who = cross ? '全部學生' : '全班';
  const body = html`<div class="scroll"><table class="grid home-heat slot-heat"><thead><tr><th scope="col">節次</th>${WEEKDAYS.map((w) => html`<th scope="col">${w}</th>`)}</tr></thead>
    <tbody>${grid.map((r) => html`<tr><th scope="row">第 ${r.period} 節</th>${r.days.map((n, i) => {
    const key = `${i + 1}_${r.period}`;
    return n ? html`<td class="heat${heatLevel(n, max)}"><button type="button" aria-pressed="${picked === key}" aria-label="${WEEKDAYS[i]}第 ${r.period} 節 ${n} 節" data-action="ui" data-key="ovSlot" data-value="${picked === key ? '' : key}">${n}</button></td>` : heatCell(0, '·');
  })}</tr>`)}</tbody></table></div>
    <p class="small muted">少 → 多顏色愈深；格內數字＝${who}曠課＋事假＋缺節數。<span class="no-print">點格子看是哪些學生、哪幾天。</span></p>${detail}`;
  const slots = grid.flatMap((r) => r.days.map((n, i) => ({ n, i, p: r.period }))).filter((s) => s.n).sort((a, b) => b.n - a.n);
  const say = (s) => `${WEEKDAYS[s.i]}第 ${s.p} 節`;
  return { body, point: `${say(slots[0])}缺 ${slots[0].n} 節最多${slots[1] ? `，其次是${say(slots[1])} ${slots[1].n} 節` : ''}。` };
}

// ---------- 整張卡 ----------

/**
 * @param {object} app
 * @param {object} cls 目前班級，或跨班的範圍（有 members）
 * @param {object} result
 * @param {object[]} students 這一頁列名單用的學生（跨班時帶 classId、className）
 */
export function overviewChart(app, cls, result, students, { cross, variant, mode, unknown, lastDate, title }) {
  const opts = { cross, variant, mode: mode ?? officialOf(app.data), unknown, lastDate };
  const scope = cross ? cls.members ?? [] : [cls];
  const model = homeModel(app.data, app.rev, { classIds: scope.map((c) => c.id) });
  const risk = { key: 'risk', label: '風險分布', ...riskTab(app, cls, result, students, opts) };
  const trend = { key: 'trend', label: '每週趨勢', ...trendTab(app, students, opts) };
  const slot = { key: 'slot', label: '節次熱度', ...slotTab(app, model, cls, cross) };
  let tabs = [risk, trend, slot];
  if (!cross) {
    // 班級：節次熱度是主圖
    const week = model.ready && model.week ? [{ key: 'stuweek', label: '學生×週', ...studentWeekTab(app.data, model, model.classes[0], { all: !!app.ui.stuWeekAll, href: (classId, sid) => `#/student/${encodeURIComponent(sid)}?class=${encodeURIComponent(classId)}` }) }] : [];
    tabs = [slot, risk, trend, ...week];
  }
  const ids = new Set(scope.map((c) => c.id));
  const cover = coverageTab(app, app.data.classes.filter((c) => ids.has(c.id)));
  if (cover) tabs.push(cover);
  // 缺口多的時候先看資料覆蓋：判定看起來沒事，可能只是資料沒匯入（模擬頁 V5）
  return chartCard({ id: 'ovchart', ui: app.ui, title: `${title}・圖表`, tabs, initial: cover?.many ? cover.key : undefined });
}
