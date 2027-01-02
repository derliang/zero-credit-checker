// 頂部導覽列（#324）：儲存狀態、目前查看、步驟列、提示條（DESIGN.md §3）
import { fileIcon } from './filebtn.js';
import { termPrompt } from './terms.js';
import { termMenu, termPromptBar, readOnlyBar } from './views/termview.js';
import { projectionOn } from './projection.js';
import { html, icon, fmtDate, todayIso } from './ui.js';
import { seatName } from './views/overview.js';
import { rosterIssues } from './views/classes.js';
import { viewFilter } from './views/scope.js';
import { STUDENT_TABS } from './crumbs.js';
import { flowNav, flowMobile, todoButton, scopeText, classSelect, themeSwitch } from './views/shell.js';
import { rangeName } from './views/rangecard.js';
import { STEPS } from './flow.js';
import { dataDates, dataDatesText } from './datadates.js';
import { pmText } from '../src/wording.js';
import { curTerm, termKeys, otherTabNow, oldTermNow, finalNow } from './core.js';
import { stepMarks, crossRoute, parseRoute, scopeKey } from './route.js';
import { app } from './state.js';

/** 手機：儲存狀態沒有要處理的事就不佔一列（下載存檔在「計算設定」裡還是有） */
export function saveQuiet() {
  if (app.mode === 'demo') return true;   // 下方已有「範例資料不會存檔」提示
  if (app.mode === 'manual') return !app.manualDirty;
  return app.save.state === 'saved' || app.save.state === 'idle';
}

/** 平板寬度（720～1100px）頂列放不下完整儲存狀態，包起來的字在那個寬度收掉 */
const wide = (text) => html`<span class="tab-long">${text}</span>`;

export function saveStatus() {
  if (app.mode === 'demo') return html``;   // 下方黃色提示已寫明不存檔，頂端列的位置留給「離開範例」
  // 手動模式還沒改過也沒下載過：寫「還沒有修改」，不說「已下載」（設計稿第二份第 35 項）
  if (app.mode === 'manual') return html`<span id="save-status" class="actions"><span class="pill ${app.manualDirty ? 'warn' : app.manualDownloaded ? 'ok' : 'info'}"><span>${app.manualDirty ? html`! ${wide('手動存檔：')}${app.manualDirty} 項${wide('修改尚')}未下載` : app.manualDownloaded ? html`✓ 已下載${wide('最新存檔')}` : '還沒有修改'}</span></span><button class="btn sm" data-action="manual-download">${fileIcon('save')} <span>下載${wide('存檔')}</span></button></span>`;
  const s = app.save;
  const name = app.store?.name ?? '';
  if (s.state === 'saving' || s.state === 'pending') return html`<span id="save-status" class="pill info">● 儲存中…</span>`;
  if (s.state === 'needs-permission') return html`<button id="save-status" class="pill warn" data-action="regrant">! <span>${wide('需要')}重新允許${wide('存取資料夾（按這裡）')}</span></button>`;
  if (s.state === 'error') return html`<button id="save-status" class="pill danger" data-action="manual-download" title="${s.error?.message ?? ''}">✕ <span>未儲存${wide('：資料夾無法寫入')}，按這裡下載${wide('存檔')}</span></button>`;
  const t = s.savedAt ? new Date(s.savedAt).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
  // 只報狀態、不能點（2026-12-30：和「更換資料夾」分開，換資料夾在設定頁）
  return html`<span id="save-status" class="actions"><span class="save-text">${icon('check', 14)} ${t ? html`${wide('已自動')}儲存 ${t}` : '已開啟'}</span><a class="btn sm" href="#/settings?backup=1" data-nav="root" title="資料位置：資料夾「${name}」">${icon('folder', 16)} 資料位置</a></span>`;
}

/** 頂部（DESIGN.md §3）：第一列品牌、目前班級、0 學分檢核對象、儲存狀態、配色、計算設定；第二列流程導覽列（手機改成步驟選單按鈕） */
export function nav(route, flow, issues, schoolOpen = null) {
  // 明細頁（學生、單科、週課表補登）不標任何一步為目前，只在所屬步驟標「你在這一步底下」（DESIGN.md §38）
  const { cur, under } = stepMarks(route);
  const viewing = app.ui.cross && crossRoute(route) ? rangeName(app.data, app.ui) : app.data.classes.find((c) => c.id === app.data.currentClassId)?.name ?? '';
  // 手機頁首：明細頁寫本頁名稱，不寫步驟名
  const detail = ['student', 'subject'].includes(route) ? detailName(route) : null;
  const projecting = projectionOn();
  const title = detail ? detail.title : route === 'home' ? '首頁' : route === 'todo' ? '待處理' : route === 'roll' ? '週課表補登' : STEPS.find((s) => s.key === cur)?.label ?? (route === 'settings' ? '設定' : '');
  const sub = detail ? detail.sub : route === 'roll' ? '' : viewing;
  return html`<header class="nav no-print">
    ${app.mode === 'demo' ? html`<div class="demo-strip">範例模式：虛構資料，修改不會存檔。<button type="button" class="link" data-action="goto-setup">離開範例</button></div>` : ''}
    <div class="top">
      <a class="brand" href="#/home" data-nav="root" title="回到首頁"><span class="brand-mark">${icon('cal', 24)}</span> <span class="brand-text">0 學分檢核小幫手</span><span class="brand-page">${title}${sub ? html` <small>${sub}</small>` : ''}</span></a>
      ${termMenu({ cur: curTerm(), keys: termKeys(), open: app.ui.termMenu, where: app.mode })}
      ${focusedClass(route)}
      ${scopeText(app.data)}
      <span class="spacer"></span>
      <span class="save-wrap ${saveQuiet() ? 'quiet' : ''}">${saveStatus()}</span>
      ${todoButton(issues, app.ui.todoSide, schoolOpen)}
      <button type="button" class="btn sm projection-btn${projecting ? ' on' : ''}" data-action="projection" aria-pressed="${projecting}" title="開會投影時把姓名顯示成 ●●●；只改畫面，不改資料與報表">投影模式</button>
      <a href="#/settings" data-nav="root" class="btn sm top-settings ${route === 'settings' ? 'on' : ''}" aria-current="${route === 'settings' ? 'page' : 'false'}">${icon('gear', 16)} 設定</a>
      ${themeSwitch(app.theme)}
    </div>
    ${flowNav(flow, cur, stepDates(), pageWarn(cur), under)}
    ${flowMobile(flow, cur, app.ui.stepMenu, pageWarn(cur), under)}
  </header>
  ${projecting ? html`<div class="banner note warn projection-note" role="status">● 投影中：姓名已隱藏。</div>` : ''}
  ${readOnlyBar({ otherTab: otherTabNow(), cur: curTerm(), newest: termKeys()[0], readOnly: oldTermNow(), final: !otherTabNow() && !oldTermNow() && finalNow(), unlocked: app.unlocked.has(curTerm()) && !oldTermNow() && termKeys()[0] !== curTerm() })}
  ${['overview', 'todo'].includes(route) && !oldTermNow() && !otherTabNow() ? termPromptBar(termPrompt(curTerm(), termKeys(), todayIso(), app.data.settings.termSnooze), curTerm()) : ''}
  ${app.data.settings.denomNotice ? html`<div class="banner note info no-print" role="status">● 應出席節數的算法已更新：「到校都算」只把假日、天災停課、考試節次算不上課（始業式、休業式上午改回照常上課），正式判定改依「到校都算」，應出席節數與判定會跟著變。可到<a href="#/settings">設定</a>查看或改選。<button class="u-ml8 btn sm" data-action="denom-notice-ok">知道了</button></div>` : ''}
  ${app.data.settings.weekNotice ? html`<div class="banner note info no-print" role="status">● 節數算法已更新：開學週、休業式週改按實際上課日算（不再算整週），休業式中午以後不列入。應出席節數通常變少、門檻跟著變嚴，判定可能跟上次不同。<button class="u-ml8 btn sm" data-action="week-notice-ok">知道了</button></div>` : ''}
  ${app.data.settings.closingNotice ? html`<div class="banner note info no-print" role="status">● 休業式只上半天：休業式當天下午放學、沒有課，「到校都算」的應出席節數與缺課不再計入下午的節次，應出席節數與判定可能跟上次不同。<button class="u-ml8 btn sm" data-action="closing-notice-ok">知道了</button></div>` : ''}
  ${app.data.settings.morningNotice ? html`<div class="banner note info no-print" role="status">● 休業式上午改回照常上課：各算法都只有下午${pmText(app.data.settings.amLast)}不列入，原本的「休業式整天不上課」規則已拿掉。應出席節數可能增加、判定可能跟上次不同。<button class="u-ml8 btn sm" data-action="morning-notice-ok">知道了</button></div>` : ''}
  ${narrowNotice(app.data.settings.narrowNotice)}
`;
}

/** 學生頁、單科明細的手機頁首：學生名，下面小字是分頁或科目 */
function detailName(route) {
  const [sid, subject] = parseRoute().args;
  const st = app.data.classes.flatMap((c) => c.students).find((x) => x.id === sid);
  return { title: st ? seatName(st) : '學生', sub: route === 'subject' ? subject ?? '' : STUDENT_TABS[app.ui.stuTab] ?? STUDENT_TABS.subjects };
}

/** 換範圍的提示（DESIGN.md §38，#300） */
export function scopeNote(route) {
  if (!app.ui.scopeNote || app.ui.scopeNote !== scopeKey() || !crossRoute(route)) return '';
  const name = app.ui.cross ? rangeName(app.data, app.ui) : app.data.classes.find((c) => c.id === app.data.currentClassId)?.name;
  return String(html`<div class="note info scope-switched no-print" role="status">● 已切到${name}，其他頁也只看這${app.ui.cross ? '個範圍' : '班'}。<button type="button" class="btn sm" data-action="view-school">改回全校</button></div>`);
}

/** 目前查看哪一班：全站唯一的班級選單，每一頁、每個寬度都在同一個位置（窄螢幕收在選單裡） */
function focusedClass(route, id = 'class-switch') {
  const select = classSelect(app.data, { label: '目前查看', allowCross: crossRoute(route), cross: app.ui.cross, range: app.ui.range, id, teachers: true });
  const flash = app.ui.scopeFlash ? ' flash' : '';
  app.ui.scopeFlash = false;
  return select ? html`<span class="class-focus${flash}"><span class="lbl" aria-hidden="true">目前查看</span>${select}</span>` : '';
}

/** 頁面上還要決定的事：寫進狀態列，不寫「已完成」 */
function pageWarn(key) {
  if (!app.data) return '';
  if (key === 'classes') {
    const bad = rosterIssues(app.data, viewFilter(app));
    if (!bad.length) return '';
    const [f] = bad;
    const text = bad.slice(0, 4).map((r) => `${r.name}${r.issue}`).join('、') + (bad.length > 4 ? '⋯' : '');
    const action = f.issue === '名單是空的' ? html`<button type="button" class="btn sm primary" data-action="roster-open" data-id="${f.rec?.id ?? ''}" data-key="${f.k}">貼上${f.name}名單</button>`
      : f.issue === '沒有課表' ? html`<a class="btn sm primary" href="#/timetable" data-nav="root">到第 2 步匯入課表</a>`
        : html`<a class="btn sm primary" href="#/timetable" data-nav="root">到第 2 步匯入課表</a>`;
    return { count: bad.length, text, action };
  }
  if (key !== 'calendar') return '';
  return '';   // 考試扣法已是通案自動套用（2026-12-28），不再列「要決定」
}

/** 各步驟卡上的資料更新日：課表、調課單、缺曠 */
function stepDates() {
  const d = dataDates(app.data);
  const when = (x) => (x.state === 'date' ? (x.from === 'issued' ? `${fmtDate(x.date, false)} 發單` : x.from === 'manual' ? `登記到 ${fmtDate(x.date, false)}` : `${fmtDate(x.date, false)} 匯入`) : '');
  return { timetable: when(d.timetable), moves: when(d.moves), leave: when(d.attendance) };
}

const datesLine = () => html`<div class="data-dates small muted"><span class="strong">資料更新</span>　${dataDatesText(dataDates(app.data), (d) => fmtDate(d, false))}</div>`;

/** 選單裡放頂端列收起來的東西：目前查看、離開範例、資料更新日 */
export const menuExtra = (route) => html`<div class="sheet-extra">${focusedClass(route, 'class-switch-menu')}
    ${app.mode === 'demo' ? html`<button class="btn" data-action="goto-setup">${icon('exit', 16)} 離開範例，回開始頁</button>` : ''}
    ${datesLine()}</div>`;

/** 每一頁固定位置的版號（含開始頁）；符號說明只放在用到符號的表格旁（使用者 2026-12-28 定案的設計稿） */
/** 舊存檔拿掉「只算授課」後提示一次（使用者 2026-12-29） */
function narrowNotice(n) {
  if (!n) return '';
  return html`<div class="banner note info no-print" role="status">● 「只算授課」算法已拿掉，只剩「到校都算」「照學分算」。${n.official ? '正式判定原本是「只算授課」，已改為「到校都算」，應出席節數與判定可能改變。' : ''}${n.loose ? '「照學分算」固定不扣任何日子，原本勾的扣除已取消。' : ''}${n.custom ? html`自訂類別（${n.custom.join('、')}）要不要扣，請到<a href="#/settings">設定</a>確認。` : ''}<button class="u-ml8 btn sm" data-action="narrow-notice-ok">知道了</button></div>`;
}
