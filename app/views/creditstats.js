// 每週節數與學分表（課表頁、計算設定共用；DESIGN.md §5 第 25 輪頁面規則）
import { html, fmtDate } from '../ui.js';
import { subjectOrder } from '../model.js';
import { creditStats, creditCheck, weeklyText, versionNo } from '../credits.js';

const PILL = { ok: 'ok', over: 'danger', under: 'danger', unfilled: 'warn', nograde: 'info' };

export function creditBadge(stats) {
  const c = creditCheck(stats);
  return html`<span class="pill ${PILL[c.state]} credit-sum" role="status">${c.text}</span>`;
}

export function creditInput(row, cls) {
  const set = cls.subjectSettings?.[row.subject] ?? {};
  const value = row.credited ? (set.credits ?? row.credits ?? '') : 0;
  return html`<input type="number" class="credit" min="0" max="20" value="${value}" placeholder="?" aria-label="${row.subject} 學分" title="${row.credited && row.credits == null ? row.reason ?? '' : ''}" data-action="subj-credits" data-subject="${row.subject}">`;
}

export const creditedBox = (row) => html`<label class="check"><input type="checkbox" data-action="subj-credited" data-subject="${row.subject}" ${row.credited ? 'checked' : ''}> ${row.credited ? '納入' : '不計學分'}</label>`;

export function sortedRows(cls, rows) {
  const order = subjectOrder(cls);
  return [...rows].sort((a, b) => Number(b.credited) - Number(a.credited) || order(a.subject) - order(b.subject));
}

/** 課表頁下方的檢核卡。version＝節數看哪一版 */
export function creditStatsCard(app, cls, version) {
  const stats = creditStats(app.data, cls, version);
  if (!stats.rows.length) return '';
  const v = stats.version;
  const rows = sortedRows(cls, stats.rows);
  return html`<section class="card" id="credit-stats">
    <div class="card-head"><h2>每週節數與學分</h2>${creditBadge(stats)}</div>
    <p class="small muted">節數看的是版本 ${versionNo(stats.versions, v.id)}（${fmtDate(v.startDate, false)} 起），只算第 1～7 節。學分可直接改；不計學分的科目是 0，填大於 0 就會納入檢核。${stats.expected == null ? html`<a href="#/classes">到第 1 步設定年級</a>後才能核對應有學分。` : '應有學分：高一每學期 31、高二高三每學期 30，三年 182。'}</p>
    <div class="scroll"><table class="t stack stats-credit">
      <thead><tr><th>科目</th><th>每週節數</th><th>學分</th><th>納入檢核</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr class="${r.credited && r.credits == null ? 'row-warn' : ''}">
        <td class="td-head nw">${r.subject}</td><td class="nw" data-label="每週節數">${weeklyText(r.weekly)}</td>
        <td data-label="學分">${creditInput(r, cls)}</td><td class="nw">${creditedBox(r)}</td></tr>`)}
        <tr class="tot"><td class="td-head">合計</td><td data-label="每週節數">${weeklyText(rows.reduce((n, r) => ({ odd: n.odd + r.weekly.odd, even: n.even + r.weekly.even }), { odd: 0, even: 0 }))}</td><td data-label="學分">${stats.total}</td><td></td></tr>
      </tbody></table></div>
  </section>`;
}
