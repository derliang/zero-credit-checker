// 補登和學務處缺曠檔的差異圖（DESIGN §53.3、模擬頁 ui-第二輪/V9-roll-diff.html）。差異不是「已達」也不是「預警」，不用紅黃：
// ＋ 補登多記（實心）、− 補登改成到課（空心框）、改 假別不同（虛線框）。diff＝fullDiff() 的結果。
import { html, raw, fmtDate } from '../ui.js';
import { PRESENT, codeLabel } from '../roll.js';
import { chartCard } from './chartcard.js';
import { seatName } from './overview.js';

const KINDS = [['add', '＋', '補登多記'], ['del', '−', '改成到課'], ['chg', '改', '假別改記']];
export const diffKind = (r) => (!r.was || r.was === PRESENT ? 'add' : r.now === PRESENT ? 'del' : 'chg');
const count = (list) => Object.fromEntries(KINDS.map(([k]) => [k, list.filter((r) => diffKind(r) === k).length]));
const countText = (n) => `＋${n.add}　−${n.del}${n.chg ? `　改 ${n.chg}` : ''}`;
const was = (r) => (r.was ? codeLabel(r.was) : '沒有紀錄');

/** 一格裡的差異：每一類一個可點開的標記，點開看兩邊各記什麼 */
function cell(list, line) {
  if (!list.length) return html`<td><span class="muted">·</span></td>`;
  return html`<td>${KINDS.map(([k, mark, name]) => {
    const mine = list.filter((r) => diffKind(r) === k);
    return mine.length ? html`<details><summary class="${k}" aria-label="${name} ${mine.length} 節">${mark}${mine.length > 1 ? mine.length : ''}</summary>${mine.map((r) => html`<p class="small">${line(r)}：學務處 ${was(r)}／補登 ${codeLabel(r.now)}</p>`)}</details>` : '';
  })}</td>`;
}

const LEGEND = html`<p class="small muted">＋ 補登多記的缺曠（學務處沒有）　− 補登改成到課（學務處記了）　改 兩邊假別不同　· 兩邊一致。<span class="no-print">點格子看兩邊各記什麼。</span></p>`;

export function diffCard(app, cls, diff) {
  if (!diff.length) return '';
  const dates = [...new Set(diff.map((r) => r.date))].sort();
  const extra = diff.map((r) => String(r.period)).filter((p) => Number(p) > 7);
  const periods = ['0', '1', '2', '3', '4', '5', '6', '7', ...new Set(extra)];
  const students = [...new Map(diff.map((r) => [r.studentId, r])).values()].sort((a, b) => (Number(a.seat) || 999) - (Number(b.seat) || 999));
  const bySlot = html`<div class="scroll"><table class="grid diff-grid" data-freeze="1"><thead><tr><th>日期＼節次</th>${periods.map((p) => html`<th>${p}</th>`)}</tr></thead>
    <tbody>${dates.map((d) => html`<tr><th scope="row" class="nw">${fmtDate(d)}</th>${periods.map((p) => cell(diff.filter((r) => r.date === d && String(r.period) === p), seatName))}</tr>`)}</tbody></table></div>${LEGEND}`;
  const byStudent = html`<div class="scroll"><table class="grid diff-grid" data-freeze="1"><thead><tr><th>學生＼日期</th>${dates.map((d) => html`<th class="nw">${fmtDate(d)}</th>`)}</tr></thead>
    <tbody>${students.map((s) => html`<tr><th scope="row" class="nw">${seatName(s)}</th>${dates.map((d) => cell(diff.filter((r) => r.date === d && r.studentId === s.studentId), (r) => `第 ${r.period} 節`))}</tr>`)}</tbody></table></div>${LEGEND}`;
  const n = count(diff);
  const point = `兩邊有 ${diff.length} 節不一致：補登多記 ${n.add} 節，改成到課 ${n.del} 節${n.chg ? `，假別改記 ${n.chg} 節` : ''}。`;
  return chartCard({ id: 'diff', ui: app.ui, title: `${cls.name}・補登和學務處缺曠檔的差異`, tabs: [{ key: 'slot', label: '日期×節次', body: bySlot, point }, { key: 'student', label: '學生×日期', body: byStudent, point }] });
}

/** 全校、年級：每班一條，差異多的排上面。groups＝[{ cls, diff }] */
export function diffClassesCard(app, title, groups) {
  const rows = groups.filter((g) => g.diff.length).sort((a, b) => b.diff.length - a.diff.length);
  if (!rows.length) return '';
  const max = rows[0].diff.length;
  const seg = (cls, n) => (n ? raw(`<i class="${cls}" style="width:${((n / max) * 100).toFixed(1)}%"></i>`) : '');
  const body = html`<ul class="mix-rows">${rows.map((g) => { const n = count(g.diff); return html`<li><div class="mix-line"><a class="strong" href="#/roll?class=${encodeURIComponent(g.cls.id)}">${g.cls.name} ›</a><span class="home-bar" aria-hidden="true">${seg('hard', n.add)}${seg('gov', n.del)}${seg('soft', n.chg)}</span><span class="small">${countText(n)}</span></div></li>`; })}</ul>
    <p class="small muted">實心＝補登多記、虛線框＝改成到課、淺色＝假別改記。點班級看是哪幾天、哪幾節。</p>`;
  const total = rows.reduce((sum, g) => sum + g.diff.length, 0);
  return chartCard({ id: 'diff', ui: app.ui, title: `${title}・補登和學務處缺曠檔的差異`, tabs: [{ key: 'class', label: '各班', body, point: `${rows.length} 個班共 ${total} 節不一致，${rows[0].cls.name}最多（${max} 節）。` }] });
}
