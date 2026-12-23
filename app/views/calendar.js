// 第 3 步 學期與行事曆：開學日、休業式、學期週數；匯入行事曆（預覽對話框）；行事曆標記清單
import { html } from '../ui.js';
import { mondayOf, addDays } from '../model.js';
import { listEntries } from '../calendar-list.js';
import { schoolDeductions, deductionDialogs } from './deductions.js';
import { stepHead, choiceCards, fileButton } from './shell.js';

const ICS = '.ics,text/calendar';

/** 學期涵蓋幾週（零星週算整週） */
export function semesterWeeks(startDate, endDate) {
  if (!startDate || !endDate || startDate > endDate) return 0;
  let n = 0;
  for (let d = mondayOf(startDate); d <= endDate; d = addDays(d, 7)) n++;
  return n;
}

export function calendarView(app, cls) {
  const sem = app.data.semester;
  const ok = !!(sem.startDate && sem.endDate && sem.startDate <= sem.endDate);
  const desc = '系統要知道開學日到休業式，以及哪些天放假、考試，才能算出各科的總節數。標記用在三種算法的扣除（可在計算設定調整）。';
  if (!ok && !listEntries(app.data).length && !app.ui.calForm) {
    return html`<div class="page">${stepHead('calendar', '設定學期與行事曆', desc)}
      ${choiceCards(
        { title: '匯入學校行事曆', desc: 'Google 日曆匯出的 .ics 檔。開學日、休業式、假日、考試會自動判讀，不確定的標黃讓你確認。', action: fileButton('ics', '匯入行事曆檔…', ICS, true) },
        { title: '手動填寫', desc: '假日與考試之後在「課表」上點格子標示。',
          body: html`<div class="actions"><label class="field">開學日<input type="date" id="sem-start" value="${sem.startDate}"></label><label class="field">休業式<input type="date" id="sem-end" value="${sem.endDate}"></label></div>`,
          action: html`<button class="btn" data-action="sem-save">儲存學期日期</button>` },
      )}
      <p><button class="btn ghost" data-action="cal-new">＋ 手動新增行事曆項目</button></p>
      ${deductionDialogs(app, cls)}
    </div>`;
  }
  const weeks = semesterWeeks(sem.startDate, sem.endDate);
  return html`<div class="page">
    ${stepHead('calendar', '學期與行事曆', desc, fileButton('ics', app.data.school?.calendar?.dayMarks?.length ? '重新匯入行事曆檔…' : '匯入行事曆檔…', ICS, true))}
    <section class="card">
      <div class="toolbar">
        <label class="field">學期名稱<input type="text" value="${sem.label}" data-action="sem" data-key="label" placeholder="例如：115 學年度第一學期"></label>
        <label class="field">開學日<input type="date" value="${sem.startDate}" data-action="sem" data-key="startDate"></label>
        <label class="field">休業式<input type="date" value="${sem.endDate}" data-action="sem" data-key="endDate"></label>
      </div>
      ${ok ? html`<p class="small muted">學期涵蓋 ${weeks} 週（零星週算整週）。</p>` : html`<div class="note danger">✕ 開學日與休業式還沒填好，或開學日晚於休業式。</div>`}
    </section>
    ${schoolDeductions(app, cls)}
    ${deductionDialogs(app, cls)}
  </div>`;
}
