// 資料覆蓋時間軸（DESIGN.md §53.3；模擬頁 ui-第二輪 V5）：檢核結果圖表卡的分頁、請假與缺曠頁頂端、學生頁（本班一列加轉入、休學）。
// 缺口用黃色＋「!」，紅色只留給已達 1/3。資料在 app/coverage.js。
import { html, raw, fmtDate } from '../ui.js';
import { coverageModel, coveragePoint, manyGaps, place, monthTicks, awaySegments } from '../coverage.js';
import { chartCard } from './chartcard.js';

const MOVES_CAP = 12;
const span = (data, from, to) => { const p = place(data, from, to); return raw(`style="left:${p.left}%;width:${p.width}%"`); };
const point = (data, date) => raw(`style="left:${place(data, date).left}%"`);
const dates = (a, b) => (a === b ? fmtDate(a) : `${fmtDate(a)}～${fmtDate(b)}`);
const leaveHref = (id) => `#/leave?class=${encodeURIComponent(id)}`;
const SEGMENT = { off: '放假', exam: '考試' };

const todayLine = (data, model) => (model.today ? html`<i class="cov-today" ${point(data, model.today)}></i>` : '');

function classTrack(data, model, r, away) {
  return html`<div class="cov-track">
    ${r.ranges.map((x, i) => html`<i class="cov-seg cov-data" ${span(data, x.from, x.to)} title="缺曠資料 ${dates(x.from, x.to)}">${i ? '' : '缺曠資料'}</i>`)}
    ${r.gaps.map((g) => html`<a class="cov-seg cov-gap" ${span(data, g.from, g.to)} href="${leaveHref(r.classId)}" title="${r.name}：${g.text}（點一下到請假與缺曠匯入）" aria-label="${r.name}：${g.text}，到請假與缺曠匯入">! ${g.text}</a>`)}
    ${away.map((x) => html`<i class="cov-seg cov-away" ${span(data, x.from, x.to)} title="${x.label} ${dates(x.from, x.to)}">${x.label}</i>`)}
    ${r.changes.map((x) => html`<i class="cov-change" ${point(data, x.date)} title="${fmtDate(x.date)} 起課表換 ${x.label}"><b>${x.label}</b></i>`)}
    ${r.moves.map((x) => html`<i class="cov-move${x.pending ? ' pending' : ''}" ${point(data, x.date)} title="${fmtDate(x.date)} 有調課${x.pending ? '（待確認）' : ''}"></i>`)}
    ${todayLine(data, model)}
  </div>`;
}

const GAP_HINT = '點黃色缺口到「請假與缺曠」匯入那段日期。';

function timeline(data, model, away, hint) {
  const todayAt = model.today ? place(data, model.today).left : 0;
  return html`<div class="cov" role="group" aria-label="資料覆蓋時間軸">
    <div class="cov-row cov-axis" aria-hidden="true"><span class="cov-name"></span><div class="cov-track">
      ${monthTicks(data).map((t) => html`<span class="cov-tick" ${point(data, t.date)}>${t.month}月</span>`)}
      ${model.today ? html`<span class="cov-now${todayAt > 75 ? ' end' : todayAt < 15 ? ' start' : ''}" ${point(data, model.today)}>今天 ${fmtDate(model.today, false)}</span>` : ''}
    </div></div>
    <div class="cov-row"><span class="cov-name"><b>行事曆</b><span class="small muted">放假・考試</span></span><div class="cov-track">
      ${model.calendar.map((s) => html`<i class="cov-seg cov-${s.kind}" ${span(data, s.from, s.to)} title="${SEGMENT[s.kind]} ${dates(s.from, s.to)}"></i>`)}${todayLine(data, model)}</div></div>
    ${model.rows.map((r) => html`<div class="cov-row"><span class="cov-name"><b>${r.name}</b>
      <span class="small muted">${r.versions ? `課表 ${r.versions} 版` : ''}</span>
      ${!r.versions ? html`<span class="small t-warn">! 沒有課表</span>` : r.noTimetable?.length ? html`<span class="small t-warn">! ${r.noTimetable.map((x) => dates(x.from, x.to)).join('、')} 沒有課表</span>` : ''}</span>
      ${classTrack(data, model, r, away)}</div>`)}
  </div>
  <p class="small muted cov-legend">
    <span><i class="cov-sw cov-data"></i>有缺曠資料</span><span><i class="cov-sw cov-gap"></i>缺口（! 待補）</span>
    <span><i class="cov-sw cov-off"></i>放假</span><span><i class="cov-sw cov-exam"></i>考試</span>
    <span>｜ 課表換版</span><span><i class="cov-sw cov-move"></i>有調課的日子</span>
    ${model.rows.some((r) => r.moves.some((x) => x.pending)) ? html`<span><i class="cov-sw cov-move pending"></i>調課待確認</span>` : ''}
    <span class="no-print">${hint}</span></p>`;
}

function table(data, model) {
  return html`<div class="scroll"><table class="t stack cov-table">
    <thead><tr><th>班級</th><th>缺曠資料</th><th>缺口</th><th>課表</th><th>有調課的日子</th></tr></thead>
    <tbody>${model.rows.map((r) => html`<tr>
      <td class="td-head">${r.name}</td>
      <td data-label="缺曠資料">${r.ranges.length ? r.ranges.map((x) => dates(x.from, x.to)).join('、') : '—'}</td>
      <td data-label="缺口">${r.gaps.length ? r.gaps.map((g, i) => html`${i ? '、' : ''}<a href="${leaveHref(r.classId)}">! ${g.text}</a>`) : '沒有'}</td>
      <td data-label="課表">${r.versions ? `${r.versions} 版` : '! 沒有課表'}${r.changes.map((x) => html`<div class="small muted">${fmtDate(x.date)} 起 ${x.label}</div>`)}${(r.noTimetable ?? []).map((x) => html`<div class="small t-warn">! ${dates(x.from, x.to)} 沒有課表</div>`)}</td>
      <td data-label="有調課的日子">${r.moves.length ? html`${r.moves.slice(0, MOVES_CAP).map((x) => `${fmtDate(x.date)}${x.pending ? '（待確認）' : ''}`).join('、')}${r.moves.length > MOVES_CAP ? `等 ${r.moves.length} 天` : ''}` : '—'}</td></tr>`)}</tbody></table></div>`;
}

/**
 * 「資料覆蓋」分頁；學期起訖還沒填＝null。
 * @param {object[]} classes data.classes 裡的班
 * @param {{ student?: object, today?: string }} [o]
 */
export function coverageTab(app, classes, { student = null, today, hint = GAP_HINT } = {}) {
  const data = app.data;
  const found = coverageModel(data, classes, today ? { today } : {});
  if (!found) return null;
  const away = student ? awaySegments(data, student) : [];
  // 整段落在這位學生不在校期間的缺口，跟他無關：不畫、不寫進重點
  const model = away.length ? { ...found, rows: found.rows.map((r) => ({ ...r, gaps: r.gaps.filter((g) => !away.some((x) => g.from >= x.from && g.to <= x.to)) })) } : found;
  const said = away.map((x) => `${x.atLabel}：${dates(x.from, x.to)}${x.label === x.atLabel ? '' : '不在校'}`);
  return {
    key: 'cov', label: '資料覆蓋', many: manyGaps(model),
    body: timeline(data, model, away, hint), table: table(data, model),
    point: `${coveragePoint(model)}${said.length ? `${said.join('；')}。` : ''}`,
  };
}

/** 請假與缺曠頁頂端 */
export function coverageCard(app, classes) {
  const ids = new Set(classes.map((c) => c.id));
  const tab = coverageTab(app, app.data.classes.filter((c) => ids.has(c.id)), { hint: '黃色缺口那段日期，用上面的「匯入缺曠檔」補。' });
  return tab ? html`<div class="no-print">${chartCard({ id: 'covc', ui: app.ui, title: '資料覆蓋', tabs: [tab] })}</div>` : '';
}
