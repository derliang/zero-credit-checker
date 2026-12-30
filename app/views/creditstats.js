// 每週節數與學分表（課表頁、計算設定共用；DESIGN.md §5 第 25 輪頁面規則）
import { html, fmtDate } from '../ui.js';
import { subjectOrder, countedPeriodsOf } from '../model.js';
import { periodsText } from '../../src/wording.js';
import { creditStats, creditCheck, creditDoubt, weeklyText, versionNo } from '../credits.js';
import { pickAll } from '../pickall.js';

const PILL = { ok: 'ok', over: 'danger', under: 'danger', unfilled: 'warn', nograde: 'info' };

export function creditBadge(stats) {
  const c = creditCheck(stats);
  return html`<span class="pill ${PILL[c.state]} credit-sum" role="status">${c.text}</span>`;
}

/** 併進這一科的其他寫法（「體育(雙語)」併進「體育」） */
export const alsoAs = (r) => (r.alsoAs?.length ? html`<div class="small muted">含 ${r.alsoAs.join('、')}</div>` : '');

export function creditInput(row, cls) {
  const set = cls.subjectSettings?.[row.subject] ?? {};
  const value = row.credited ? (set.credits ?? row.credits ?? '') : 0;
  return html`<input type="number" class="credit" min="0" max="20" value="${value}" placeholder="?" aria-label="${row.subject} 學分" title="${row.credited && row.credits == null ? row.reason ?? '' : ''}" data-action="subj-credits" data-subject="${row.subject}">`;
}

/** compact：表頭已寫「納入檢核」，每列只放方塊（念給讀屏的字仍有科目名） */
export const creditedBox = (row, { compact = false } = {}) => html`<label class="check"><input type="checkbox" data-action="subj-credited" data-subject="${row.subject}" ${row.credited ? 'checked' : ''}>${compact ? html`<span class="sr-only">${row.subject} 納入檢核</span>` : ' 納入檢核'}</label>`;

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
    <div class="card-head"><h2>每週節數與學分</h2>${creditBadge(stats)}<a class="small" href="#/settings?tab=rules">到設定看學分 ›</a></div>
    <p class="small muted">節數看的是版本 ${versionNo(stats.versions, v.id)}（${fmtDate(v.startDate, false)} 起），只算${periodsText(countedPeriodsOf(app.data.settings))}。學分可直接改；不計學分的科目是 0（灰底），填大於 0 就會納入檢核。${stats.expected == null ? html`<a href="#/classes">到第 1 步設定年級</a>後才能核對應有學分。` : '應有學分：高一每學期 31、高二高三每學期 30，三年 182。'}</p>
    <div class="toolbar">${pickAll('credited', { what: '納入檢核的科目', unit: '科', lead: '納入檢核' })}</div>
    <div class="scroll" data-pick="credited"><table class="t stack stats-credit">
      <thead><tr><th>科目</th><th>每週節數</th><th>學分</th><th>納入檢核</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr class="${r.credited && r.credits == null ? 'row-warn' : r.credited ? '' : 'row-zero'}">
        <td class="td-head nw">${r.subject}${alsoAs(r)}</td><td class="nw" data-label="每週節數">${weeklyText(r.weekly)}</td>
        <td data-label="學分">${creditInput(r, cls)}${creditDoubt(r) ? html`<div class="small st-warn">! 需確認學分：${creditDoubt(r)}</div>` : ''}</td><td class="nw" data-label="納入檢核">${creditedBox(r, { compact: true })}</td></tr>`)}
        <tr class="tot"><td class="td-head">合計</td><td data-label="每週節數">${weeklyText(rows.reduce((n, r) => ({ odd: n.odd + r.weekly.odd, even: n.even + r.weekly.even }), { odd: 0, even: 0 }))}</td><td data-label="學分">${stats.total}</td><td></td></tr>
      </tbody></table></div>
  </section>`;
}
