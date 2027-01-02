// 第 3 步 學期與行事曆：開學日、休業式、學期週數；匯入行事曆（預覽對話框）；行事曆標記清單
import { fileIcon } from '../filebtn.js';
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

const downloadLinks = (links, cls) => links.map((href, i) => html`<a class="btn ${cls}" href="${href}" target="_blank" rel="noopener noreferrer" data-action="gcal-dl">${fileIcon('ics', 18)}${cls ? '下載' : '再下載一次'}行事曆檔${links.length > 1 ? ` ${i + 1}` : ''}</a>`);
const PICK = '選剛下載的行事曆檔…';
/** 選檔視窗停在哪裡，照瀏覽器做得到的說 */
const pickHint = () => (canStartInDownloads(globalThis.window)
  ? '選檔視窗會直接停在「下載」資料夾；本站不能自己去下載資料夾找檔案，要由你點選。'
  : '本站不能自己去下載資料夾找檔案，請在選檔視窗到「下載」資料夾點選。');

// 兩步各一張小圖：Google 日曆 → 下載資料夾 → 本程式（定案稿「行事曆匯入兩步驟」方案 A）
const page = (x) => html`<rect x="${x}" y="8" width="72" height="52" rx="6" class="b"/><path d="M${x} 20h72" class="b"/><circle cx="${x + 7}" cy="14" r="1.5" class="d"/><circle cx="${x + 13}" cy="14" r="1.5" class="d"/>`;
const ART_DOWN = html`<svg class="ics-art" viewBox="0 0 172 80" role="img" aria-label="從 Google 日曆下載 .ics 檔到下載資料夾">${page(4)}<path d="M40 26v20M32 38l8 8 8-8M26 53h28" class="a"/><path d="M84 36h22M98 28l8 8-8 8" class="b"/><path d="M116 22h16l5 7h27v31h-48z" class="b"/><text x="140" y="74" text-anchor="middle">下載資料夾</text><text x="40" y="74" text-anchor="middle">Google 日曆</text><path d="M127 30h18l8 8v24h-26z" class="f"/><path d="M145 30v8h8" class="f"/><text x="140" y="54" text-anchor="middle">.ics</text></svg>`;
const ART_PICK = html`<svg class="ics-art" viewBox="0 0 172 80" role="img" aria-label="從下載資料夾選 .ics 檔交給本程式"><path d="M4 22h16l5 7h27v31H4z" class="b"/><text x="28" y="74" text-anchor="middle">下載資料夾</text><path d="M15 28h18l8 8v24h-26z" class="f"/><path d="M33 28v8h8" class="f"/><text x="28" y="52" text-anchor="middle">.ics</text><path d="M62 36h22M76 28l8 8-8 8" class="a"/>${page(94)}<path d="M114 40l10 10 22-22" class="a"/><text x="130" y="74" text-anchor="middle">本程式</text></svg>`;

const stepHeadRow = (n, title, state) => html`<div class="ics-step-h"><span class="ics-no ${state}" aria-hidden="true">${state === 'done' ? '✓' : n}</span><h3>第 ${n} 步　${title}</h3></div>`;

/** 匯入學校行事曆（兩步驟）視窗：第一次先貼日曆網址；之後下載 .ics → 選檔。網址只存在使用者自己的資料裡 */
function onlineCalendar(app) {
  const g = app.ui.gcal;
  if (!g) return '';
  const links = g.links?.length ? g.links : null;
  const done = g.step === 2;
  return html`<div class="dialog-back no-print" data-action="gcal-backdrop"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="gcal-title">
    <header><div class="row"><h2 id="gcal-title" tabindex="-1">匯入學校行事曆（兩步驟）</h2><button class="btn ghost sm" data-action="gcal-close" aria-label="關閉">✕</button></div></header>
    <div class="body">
      ${links ? html`<ol class="ics-steps">
        <li class="ics-step ${done ? 'done' : ''}">${stepHeadRow(1, '下載行事曆檔', done ? 'done' : 'on')}${ART_DOWN}
          <p class="small ${done ? 'muted' : ''}">${done ? '已按下載。檔案在「下載」資料夾。' : '按下面的按鈕，瀏覽器會下載一個 .ics 檔。'}</p>
          <div class="actions">${downloadLinks(links, done ? '' : 'primary')}</div></li>
        <li class="ics-arrow" aria-hidden="true"></li>
        <li class="ics-step ${done ? '' : 'wait'}">${stepHeadRow(2, '選剛下載的檔', done ? 'on' : '')}${ART_PICK}
          <p class="small ${done ? '' : 'muted'}">${done ? `在選檔視窗點剛下載的檔，或把它拖進這個視窗。${pickHint()}` : '下載好之後做這一步。'}</p>
          <div class="actions">${fileButton('ics', PICK, ICS, done)}</div></li>
      </ol>` : html`<div class="note info">● 先貼一次日曆網址（之後會記住）。</div>
      <div class="toolbar"><label class="field grow">公開 Google 日曆網址<input type="url" id="gcal-url" value="${g.url}" placeholder="https://calendar.google.com/calendar/…"></label>
        <button class="btn primary" data-action="gcal-go">產生下載按鈕</button></div>`}
      ${g.error ? html`<div class="note danger">✕ ${g.error}</div>` : ''}
      ${g.secret ? html`<div class="note warn">! 這是秘密網址，知道網址的人都能看日曆內容，所以程式不把它記下來。</div>` : ''}
      <details class="ics-why"><summary>為什麼要分兩步？下載不到怎麼辦？</summary><p class="small">瀏覽器不允許本站直接讀別的網站，也不能自己去下載資料夾找檔案，所以要先下載、再由你點選。下載不到時，請確認日曆網址、分享權限與網路連線。選檔後還有預覽，按「套用」前不會改任何資料。</p></details>
      <div class="actions">${fileButton('ics', '我已經有 .ics 檔，直接選檔…', ICS, 'ghost')}${links ? html`<button type="button" class="btn ghost" data-action="gcal-edit">換日曆網址</button>` : ''}</div>
    </div>
  </section></div>`;
}

/** 打開兩步驟視窗的按鈕；記住過網址叫「更新」 */
const onlineButton = (app) => html`<button type="button" class="btn ghost" data-action="gcal-open">${icon('link', 18)} ${app.data.school?.calendarUrl ? '更新' : '新增'}線上行事曆</button>`;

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
      <div class="actions"><button class="btn ghost" data-action="cal-new">＋ 手動新增行事曆項目</button>${onlineButton(app)}</div>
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
      [onlineButton(app)], wipeButton(app, 'calendar'))}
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
