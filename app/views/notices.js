// 學生頁「各科判定」下方的兩張卡（#330，模擬稿「預警通知與申復」）：預警通知紀錄、申復・申訴結果。
// 只記日期、方式、科目、結果與依據，不存通知內容。定案鎖定時按鈕由 main.js 的唯讀規則一併停用。
import { html, fmtDate, todayIso } from '../ui.js';
import { warningsOf, appealsOf, NOTICE_METHODS, APPEAL_RESULTS } from '../decisions.js';

const mine = (list, cls, studentId) => list.filter((x) => x.classId === cls.id && x.studentId === studentId)
  .sort((a, b) => a.date.localeCompare(b.date));

const delButton = (app, kind, id) => {
  const armed = app.ui.armed === `${kind}-del:${id}`;
  return html`<button type="button" class="btn sm row-del no-print ${armed ? 'confirm' : ''}" data-action="${kind}-del" data-id="${id}">${armed ? '確定刪除？' : '刪除'}</button>`;
};
const openButton = (kind, studentId, text) => html`<button type="button" class="btn sm no-print" data-action="rec-open" data-value="${kind}|${studentId}">＋ ${text}</button>`;
const formActions = (kind, studentId) => html`<div class="actions"><button type="button" class="btn primary" data-action="${kind}-add" data-student="${studentId}">儲存</button><button type="button" class="btn" data-action="rec-cancel">取消</button></div>`;
const subjectOptions = (subjects) => subjects.map((s) => html`<option value="${s}">${s}</option>`);

/** 預警通知：清單＋記一次。下載預警單不會自動記（使用者 2027-01-01） */
export function warningCard(app, cls, studentId, subjects) {
  const list = mine(warningsOf(app.data), cls, studentId);
  const open = app.ui.recForm === `warn|${studentId}`;
  return html`<section class="card rec-card" aria-label="預警通知">
    <div class="card-head"><h2>預警通知</h2>${open ? '' : openButton('warn', studentId, '記一次通知')}</div>
    ${list.map((w) => html`<div class="rec-row"><span>${fmtDate(w.date)}</span><span>${w.method}</span><span class="muted">${w.subject || '不分科'}</span>${delButton(app, 'warn', w.id)}</div>`)}
    ${list.length ? '' : html`<p class="small muted">還沒有通知紀錄。</p>`}
    <p class="small muted">只記日期、方式、科目，不存通知內容。刪除要按兩下；刪掉的也會記在「人工決定紀錄」。</p>
    ${open ? html`<div class="rec-form no-print" data-rec-form>
      <div class="review-form">
        <label class="field">通知日期<input type="date" data-rec="date" value="${todayIso()}"></label>
        <label class="field">方式<select data-rec="method">${NOTICE_METHODS.map((m) => html`<option value="${m}">${m}</option>`)}</select></label>
        <label class="field">科目<select data-rec="subject"><option value="">不分科</option>${subjectOptions(subjects)}</select></label>
      </div>
      ${formActions('warn', studentId)}
    </div>` : ''}
  </section>`;
}

const RESULT_TEXT = { upheld: '維持（照原判定）', changed: '改判：不以零分計' };

/** 申復・申訴：只記學校的決定，計算出的缺課事實不改 */
export function appealCard(app, cls, studentId, subjects) {
  const list = mine(appealsOf(app.data), cls, studentId);
  const open = app.ui.recForm === `appeal|${studentId}`;
  return html`<section class="card rec-card" aria-label="申復・申訴">
    <div class="card-head"><h2>申復・申訴</h2>${open || !subjects.length ? '' : openButton('appeal', studentId, '記錄結果')}</div>
    ${list.map((a) => html`<div class="rec-row"><span>${fmtDate(a.date)}</span><span>${a.subject}・<b>${APPEAL_RESULTS[a.result]}</b></span><span class="muted">${a.basis}</span>${delButton(app, 'appeal', a.id)}</div>`)}
    ${list.length ? '' : html`<p class="small muted">還沒有申復或申訴結果。</p>`}
    ${open ? html`<div class="rec-form no-print" data-rec-form>
      <div class="review-form">
        <label class="field">科目<select data-rec="subject">${subjectOptions(subjects)}</select></label>
        <label class="field">日期<input type="date" data-rec="date" value="${todayIso()}"></label>
        <label class="field">結果<select data-rec="result">${Object.keys(APPEAL_RESULTS).map((k) => html`<option value="${k}">${RESULT_TEXT[k]}</option>`)}</select></label>
        <label class="field">依據（必填）<input type="text" data-rec="basis" maxlength="100" placeholder="例如：學生申訴評議委員會決議"></label>
      </div>
      ${formActions('appeal', studentId)}
    </div>` : ''}
  </section>`;
}
