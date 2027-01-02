// 人工決定紀錄的畫面（#330，模擬稿「人工決定紀錄」）：重大變故審議資料、事實與學校決定、設定頁的紀錄清單。
import { fileLabel } from '../filebtn.js';
import { html, fmtDate, periodLabel, officialOf } from '../ui.js';
import { isReviewed, majorReviewOf } from '../decisions.js';
import { decisionRows, decisionText, schoolDecision, reviewText } from '../decisionlist.js';
import { formalResult, majorMarksOf } from '../model.js';
import { ratioText } from '../../src/wording.js';

/** 某位學生標了重大變故的節次，一天一組 */
export function majorDays(cls, studentId) {
  const slots = new Map();
  for (const m of [...majorMarksOf(cls), ...(cls.absences ?? []).filter((a) => a.majorEvent)]) {
    if (m.studentId !== studentId) continue;
    slots.set(`${m.date}|${m.period}`, { date: m.date, period: String(m.period) });
  }
  const days = new Map();
  for (const s of [...slots.values()].sort((a, b) => a.date.localeCompare(b.date) || Number(a.period) - Number(b.period))) {
    days.set(s.date, [...(days.get(s.date) ?? []), s.period]);
  }
  return [...days].map(([date, periods]) => {
    const reviews = periods.map((p) => majorReviewOf(cls, studentId, date, p));
    return { date, periods, review: reviews.find(Boolean) ?? null, done: reviews.every(isReviewed) };
  });
}

const field = (key, label, value, type = 'text') => html`<label class="field">${label}<input type="${type}" data-review="${key}" value="${value ?? ''}"></label>`;

function reviewBox(app, studentId, day) {
  const key = `${studentId}|${day.date}`;
  const open = !day.done || app.ui.majorEdit === key;
  const periods = day.periods.map((p) => periodLabel(/^\d+$/.test(p) ? Number(p) : p)).join('、');
  const attrs = html`data-student="${studentId}" data-date="${day.date}" data-periods="${day.periods.join(',')}"`;
  return html`<div class="review-box" data-review-box>
    <div class="card-head"><h3>${fmtDate(day.date)} ${periods}　事假・重大變故</h3>${day.done ? html`<span class="pill ok">✓ 已填審議資料</span>` : html`<span class="pill warn">! 缺審議資料</span>`}</div>
    ${open ? html`<div class="review-form">
      ${field('meeting', '會議名稱', day.review?.meeting)}
      ${field('date', '會議日期', day.review?.date, 'date')}
      ${field('resolution', '決議', day.review?.resolution)}
      ${field('docNo', '字號（可不填）', day.review?.docNo)}
    </div>
    <div class="actions"><button type="button" class="btn primary" data-action="major-review" ${attrs}>儲存審議資料</button><button type="button" class="btn" data-action="major-cancel" ${attrs}>取消重大變故</button></div>`
    : html`<p class="small">${reviewText(day.review)}</p><div class="actions"><button type="button" class="btn sm" data-action="ui" data-key="majorEdit" data-value="${key}">修改</button><button type="button" class="btn sm" data-action="major-cancel" ${attrs}>取消重大變故</button></div>`}
  </div>`;
}

/** 缺曠紀錄分頁最上方：重大變故的審議資料 */
export function majorReviewCard(app, cls, studentId) {
  const days = majorDays(cls, studentId);
  if (!days.length) return '';
  return html`<section class="card no-print" aria-label="重大變故審議資料">
    <h2>重大變故審議資料</h2>
    ${days.some((d) => !d.done) ? html`<div class="note warn">! 還沒填會議名稱、日期、決議的節次：畫面上可以預覽不計入的結果，正式報表照常計入。</div>` : ''}
    ${days.map((d) => reviewBox(app, studentId, d))}
  </section>`;
}

/** 各科判定分頁：有學校決定的科目，事實和決定兩欄並列。pend＝缺曠待驗算（只列申復結果） */
export function factCard(app, cls, result, studentId, pend) {
  const formal = formalResult(app.data, cls, result);
  const mode = officialOf(app.data);
  const st = formal?.students?.find((s) => s.student.id === studentId);
  const unreviewed = pend ? 0 : majorDays(cls, studentId).filter((d) => !d.done).reduce((n, d) => n + d.periods.length, 0);
  const rows = (st?.subjects ?? []).map((sr) => ({ sr, d: schoolDecision(app.data, cls, formal, studentId, sr.subject, mode) })).filter((x) => x.d && (!pend || x.d.appeal));
  const warn = unreviewed ? html`<div class="note warn no-print">! 有 ${unreviewed} 節重大變故還沒填審議資料，正式報表照常計入。<button type="button" class="btn ghost sm" data-action="ui" data-key="stuTab" data-value="leave">填審議資料</button></div>` : '';
  if (!rows.length) return warn;
  return html`${warn}<section class="card" aria-label="事實與學校決定">
    <h2>事實與學校決定</h2>
    ${rows.map(({ sr, d }) => {
      const stop = pend ? '待驗算' : sr.hold?.length ? '暫停判定' : '';
      const fact = stop ? null : sr.modes[mode].noExclusion;
      return html`<div class="fact-row"><h3>${sr.subject}</h3>
        <div><p class="small muted">依校務系統資料計算</p><p>${stop ? html`<span class="pill danger">✕ ${stop}</span>` : html`<b>缺課 ${fact.numerator}／${fact.total} 節</b> ${fact.reached ? html`<span class="pill warn">已達 ${ratioText({ numerator: 1, denominator: 3 })}</span>` : html`<span class="pill info">未達</span>`}`}</p></div>
        <div><p class="small muted">學校決定</p><p><b>${decisionText(pend ? { ...d, excluded: 0 } : d)}</b></p>${d.basis.length ? html`<p class="small muted">${d.basis.join('；')}</p>` : ''}</div></div>`;
    })}
  </section>`;
}

const SHOWN = 100;

/** 設定 → 資料與備份：人工決定紀錄 */
export function decisionLogCard(app) {
  const rows = decisionRows(app.data);
  return html`<section class="card" id="decisions" tabindex="-1">
    <h2>人工決定紀錄</h2>
    <p class="small muted">程式自動記下，只能看、不能改刪。缺課明細表與總表會附「人工決定清單」（和該報表學生有關的，加上全校性的設定與行事曆）。</p>
    <label class="field w220">操作者姓名（定案時必填）<input type="text" value="${app.data.operator ?? ''}" data-action="operator" maxlength="20"></label>
    <div class="actions"><button type="button" class="btn" data-action="decision-csv" ${rows.length ? '' : 'disabled'}>${fileLabel('csv', '清單')}</button></div>
    ${rows.length ? html`<div class="scroll"><table class="t stack decision-log"><thead><tr><th scope="col">時間</th><th scope="col">操作者</th><th scope="col">決定</th><th scope="col">依據</th></tr></thead>
      <tbody>${rows.slice(0, SHOWN).map((r) => html`<tr><td class="td-head nw">${r.time}</td><td data-label="操作者">${r.by || '—'}</td><td class="l" data-label="決定">${r.what}</td><td class="l small muted" data-label="依據">${r.basis || '未填'}</td></tr>`)}</tbody></table></div>
      ${rows.length > SHOWN ? html`<p class="small muted">只列最新 ${SHOWN} 筆（共 ${rows.length} 筆），完整內容請下載清單。</p>` : ''}` : html`<div class="empty-state">還沒有任何人工決定。</div>`}
  </section>`;
}
