// 每週節數與學分表（課表頁、計算設定共用；DESIGN.md §5 第 25 輪頁面規則）
import { html, fmtDate } from '../ui.js';
import { countedPeriodsOf } from '../model.js';
import { compareSubjectRows } from '../../src/subject-order.js';
import { periodsText } from '../../src/wording.js';
import { creditStats, creditCheck, creditDoubt, weeklyText, versionNo } from '../credits.js';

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
  const shown = (r) => ({ subject: r.subject, credits: cls.subjectSettings?.[r.subject]?.credits ?? r.credits });   // 畫面上顯示的學分
  return [...rows].sort((a, b) => Number(b.credited) - Number(a.credited) || compareSubjectRows(shown(a), shown(b)));
}

/** 課表頁下方的檢核卡：只看合計與要處理的科目，修改一律到「設定 → 科目與學分」（#306）。version＝節數看哪一版 */
export function creditStatsCard(app, cls, version) {
  const stats = creditStats(app.data, cls, version);
  if (!stats.rows.length) return '';
  const v = stats.version;
  const bad = sortedRows(cls, stats.rows).filter((r) => r.credited && (r.credits == null || creditDoubt(r)));
  return html`<section class="card" id="credit-stats">
    <div class="card-head"><h2>每週節數與學分</h2>${creditBadge(stats)}<a class="small" href="#/settings?tab=rules">到設定改學分 ›</a></div>
    <p class="small muted">節數看的是版本 ${versionNo(stats.versions, v.id)}（${fmtDate(v.startDate, false)} 起），只算${periodsText(countedPeriodsOf(app.data.settings))}。${stats.expected == null ? html`<a href="#/classes">到第 1 步設定年級</a>後才能核對應有學分。` : '應有學分：高一每學期 31、高二高三每學期 30，三年 182。'}</p>
    ${bad.length ? html`<ul class="small">${bad.map((r) => html`<li><b>${r.subject}</b>${alsoAs(r)}：每週 ${weeklyText(r.weekly)} 節<span class="st-warn">　! ${creditDoubt(r) || '算不出學分'}</span></li>`)}</ul>` : ''}
  </section>`;
}
