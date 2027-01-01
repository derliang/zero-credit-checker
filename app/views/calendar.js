// 第 3 步 學期與行事曆：開學日、休業式、學期週數；匯入行事曆（預覽對話框）；行事曆標記清單
import { html, icon } from '../ui.js';
import { wipeButton, wipeUndoNote } from './wipe.js';
import { semesterWeeks } from '../../src/weeks.js';
import { listEntries } from '../calendar-list.js';
import { schoolDeductions, deductionDialogs } from './deductions.js';
import { weekCalendarCard, calendarTab, calendarTabs } from './weekcal.js';
import { stepHead, choiceCards, fileButton } from './shell.js';
import { calendarLinks } from '../gcal.js';
import { canStartInDownloads } from '../pickfile.js';
import { fixedTable, semesterNote, fixedDateDialog, fixedNewDialog } from './fixedtable.js';

const ICS = '.ics,text/calendar';

const downloadLinks = (links) => links.map((href, i) => html` <a class="btn sm" href="${href}" target="_blank" rel="noopener noreferrer">${icon('download', 16)} 下載 .ics${links.length > 1 ? ` ${i + 1}` : ''}</a>`);
const PICK = '選剛下載的行事曆檔…';
/** 選檔視窗停在哪裡，照瀏覽器做得到的說 */
const pickHint = () => (canStartInDownloads(globalThis.window)
  ? '選檔視窗會直接停在「下載」資料夾；本站不能自己去下載資料夾找檔案，要由你點選。也可以把檔案拖進這個視窗。'
  : '本站不能自己去下載資料夾找檔案，請在選檔視窗到「下載」資料夾點選，或把檔案拖進這個視窗。');

/** 「新增線上行事曆」：貼網址 → 下載 .ics → 匯入。網址只存在使用者自己的資料裡 */
function onlineCalendar(app) {
  const g = app.ui.gcal;
  const saved = app.data.school?.calendarUrl ?? '';
  // 記住了網址：更新時直接下載、選檔，不必先展開卡片再轉一次
  const known = !g && saved ? calendarLinks(saved).links : null;
  if (known) return html`<div class="no-print">
    <div class="toolbar"><span class="strong">更新線上行事曆</span> ${downloadLinks(known)} ${fileButton('ics', PICK, ICS)} <button class="btn ghost sm" data-action="gcal-open">${icon('link', 16)} 換網址</button></div>
    <p class="small muted">已記住上次的網址：先下載，再選檔。${pickHint()}</p>
  </div>`;
  if (!g) return '';   // 入口放在頁首，不單獨飄一顆
  return html`<section class="card no-print" id="gcal">
    <div class="card-head"><h2>新增線上行事曆</h2><button class="btn sm" data-action="gcal-close">收起</button></div>
    <div class="toolbar"><label class="field grow">公開 Google 日曆網址<input type="url" id="gcal-url" value="${g.url}" placeholder="https://calendar.google.com/calendar/…"></label>
      <button class="btn primary" data-action="gcal-go">轉成下載連結</button></div>
    ${g.error ? html`<div class="note danger">✕ ${g.error}</div>` : ''}
    ${g.links?.length ? html`<ol class="gcal-steps">
      <li>下載行事曆檔：${downloadLinks(g.links)}</li>
      <li>匯入剛下載的檔案： ${fileButton('ics', PICK, ICS)}</li>
    </ol><p class="small muted">${pickHint()}</p>` : ''}
    ${g.secret ? html`<div class="note warn">! 這是秘密網址，知道網址的人都能看日曆內容，所以程式不把它記下來。</div>` : ''}
    <p class="small muted">瀏覽器不允許本站直接讀別的網站，所以要下載後再匯入。下載不到時，請確認日曆網址、分享權限與網路連線。</p>
  </section>`;
}

export function calendarView(app, cls, scoped = {}) {
  // 第 8 項：範圍只看頁首。全校／年級時不拿任何一班當代表
  if (scoped.cross) cls = null;
  const sem = app.data.semester;
  const ok = !!(sem.startDate && sem.endDate && sem.startDate <= sem.endDate);
  const desc = '設定開學日到休業式，標出放假、考試等不上課的節次。';
  if (!ok && !listEntries(app.data).length && !app.ui.calForm) {
    return html`<div class="page">${stepHead('calendar', '設定學期與行事曆', desc, '', [], wipeButton(app, 'calendar'))}${wipeUndoNote(app, 'calendar')}
      ${choiceCards(
        { title: '匯入學校行事曆', desc: 'Google 日曆匯出的 .ics 檔。開學日、休業式、假日、考試會自動判讀，不確定的標黃讓你確認。', action: fileButton('ics', '匯入行事曆檔…', ICS, true) },
        { title: '手動填寫', desc: '假日與考試之後在「課表」上點格子標示。',
          body: html`<div class="actions"><label class="field">開學日<input type="date" id="sem-start" value="${sem.startDate}"></label><label class="field">休業式<input type="date" id="sem-end" value="${sem.endDate}"></label></div>`,
          action: html`<button class="btn" data-action="sem-save">儲存學期日期</button>` },
      )}
      ${onlineCalendar(app)}
      <div class="actions"><button class="btn ghost" data-action="cal-new">＋ 手動新增行事曆項目</button>${app.ui.gcal || app.data.school?.calendarUrl ? '' : html`<button type="button" class="btn ghost" data-action="gcal-open">${icon('link', 18)} 新增線上行事曆</button>`}</div>
      ${fixedTable(app)}
      ${deductionDialogs(app, cls)}${fixedDateDialog(app)}${fixedNewDialog(app)}
    </div>`;
  }
  const weeks = semesterWeeks(sem.startDate, sem.endDate);
  const cal = app.data.school?.calendar;
  const has = !!(cal?.dayMarks?.length || cal?.periodMarks?.length);
  const tab = ok ? calendarTab(app) : 'list';
  // 主要按鈕依狀態：沒資料→匯入；有資料→檢查扣除清單
  return html`<div class="page">
    ${stepHead('calendar', '學期與行事曆', '設定學期日期，確認哪些節次不算進應出席節數。',
      html`${has ? fileButton('ics', '重新匯入行事曆…', ICS, true) : fileButton('ics', '匯入行事曆檔…', ICS, true)}`,
      [app.ui.gcal || app.data.school?.calendarUrl ? '' : html`<button type="button" class="btn ghost" data-action="gcal-open">${icon('link', 18)} 新增線上行事曆</button>`], wipeButton(app, 'calendar'))}
    ${wipeUndoNote(app, 'calendar')}
    ${onlineCalendar(app)}
    <section class="card sem-card" aria-label="學期日期">
      <div class="toolbar">
        <label class="field">學期名稱<input type="text" value="${sem.label}" data-action="sem" data-key="label" placeholder="例如：115 學年度第一學期"></label>
        <label class="field">開學日<input type="date" value="${sem.startDate}" data-action="sem" data-key="startDate"></label>
        <label class="field">休業式<input type="date" value="${sem.endDate}" data-action="sem" data-key="endDate"></label>
      </div>
      ${ok ? semesterNote(app, weeks) : html`<div class="note danger">✕ 開學日與休業式還沒填好，或開學日晚於休業式。</div>`}
    </section>
    ${ok ? calendarTabs(tab) : ''}
    ${ok ? html`<div class="${tab === 'week' ? '' : 'screen-hidden'}">${weekCalendarCard(app, cls, scoped)}</div>` : ''}
    ${fixedTable(app)}
    ${schoolDeductions(app, cls, scoped, { hidden: tab === 'week' })}
    ${deductionDialogs(app, cls)}${fixedDateDialog(app)}${fixedNewDialog(app)}
  </div>`;
}
