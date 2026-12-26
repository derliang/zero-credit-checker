// 0 學分檢核小幫手：網頁介面入口（純前端，資料只存在使用者電腦）
import { importers, ENGINE_VERSION, DEFAULT_MODE_RULES, halfDayPeriods, normalizeLeaveType } from '../src/index.js';
import { FolderStore, AutoSaver, supportsFolderAccess, pickFolder, rememberFolder, recallFolder, forgetFolder, downloadData, readDataFile, unwrap, unsavedCount, needsSwitchConfirm } from './storage.js';
import { dataSummary, readFolder, applyFolderChoice } from './folder.js';
import { folderPopover, folderDialog } from './views/folderview.js';
import { setupView } from './views/setup.js';
import { emptyData, normalizeData, newClass, applyLeaveRecords, attendanceState, compute, computeAll, canCompute, uid, addDays, allMarkTypes, classView, classKeyOf, ensureSchoolClass, marksOf, SCOPES, trackedStudents, trackedClasses, toggleImportedMajor , emptySchool, movesConfirmed, movesSignature } from './model.js';
import { applyTimetableImport, applyCalendarImport, calendarImportChanges, confirmPendingMove, cancelMoves, leftoverMovesOf, defaultTimetableChoice, timetablePublishDate, copyVersion, ensureClassRecord, setScope, setTracked, fillVersionDates, deleteMove, rememberedAccepts, calendarForSemester } from './school.js';
import { demoData } from './demo.js';
import { versionsByDate } from './credits.js';
import { html, icon, fmtDate, todayIso, verdictView, officialOf, reportModeOf, freshUi, resetUi, saveFocus, findFocus, focusablesIn, initialFocusIn, tabTarget } from './ui.js';
import { overviewView, isClassHold } from './views/overview.js';
import { dashboardView } from './views/dashboard.js';
import { subjectView } from './views/subject.js';
import { studentView } from './views/student.js';
import { timetableView } from './views/timetable.js';
import { ttSnapshot, ttEntry, ttRevert } from './tt-undo.js';
import { calendarLinks } from './gcal.js';
import { canStartInDownloads, pickFromDownloads } from './pickfile.js';
import { scanFolder, defaultFolderChoice, folderQueue, filesFromEntries } from './folderimport.js';
import { pendKey, pendSource, ackPending, deletePending, restorePending } from './pending.js';
import { settingsView } from './views/settings.js';
import { classesView, parseRoster, fillSeats, skipExisting } from './views/classes.js';
import { importDialog } from './views/importview.js';
import { calendarView } from './views/calendar.js';
import { refKey, schoolEntries, formPreview } from './views/deductions.js';
import { saveEntry, deleteEntry, adoptEntry, checkValues, setActual, restoreEntry, entriesForClass, batchPending } from './calendar-list.js';
import { movesView, pickedDate, weekdayNote } from './views/moves.js';
import { leaveView } from './views/leave.js';
import { rollView, weekModel, fullDiff } from './views/roll.js';
import { PRESENT, RESET, BRUSHES, overlayOf, baseCodes, cellKey, effectiveCode, sameCode, planBrush, strokeMode, toEvents, undoLast, diffCsv, parseSeats, planCopyWeek, planCopyUntil, rectCells } from './roll.js';
import { flowNav, flowMobileButton, stepMenu, prevNextBar, stepHead, scopeButton, classSelect, themeSwitch } from './views/shell.js';
import { scopePicker } from './views/scopepicker.js';
import { rangeClasses, rangeName } from './views/rangecard.js';
import { draftFromData, draftSetScope, draftToggleStudent, applyDraft, scopeShort } from './scope.js';
import { flowStatus, stepOfRoute, STEPS } from './flow.js';
import { parseLeavePaste, toAbsences, makeResolver } from './leavepaste.js';
import { readAttendanceFile, rememberName, rememberNameEdit } from './attendance.js';
import { MULTI_KINDS, KIND_NAME, prepareAttendance, applyAttendanceBatch, previewMoves, applyMovesBatch, kindOfFile, planDrop, rosterCandidates, addRoster, rosterFileCandidates, defaultRosterChoice, levelSnapshot, newlyFlagged, noChangeText } from './importbatch.js';
import { subjectReport, bundleReports, summaryReport, reportItems } from './report.js';
import { MODE_LABELS } from '../src/constants.js';
import { dataDates, dataDatesText } from './datadates.js';
import { formatShortDate } from '../src/report/model.js';
import { reportPickView, customSections, pickedSections } from './views/reportpick.js';
import { REPORT_SECTIONS } from '../src/report/index.js';
import { downloadFile, buildWarningSlip, renderWarningDocx, renderWarningXlsx, MIME, fileNamePart } from '../src/report/index.js';
import { daySlots } from '../src/index.js';
import { creditsInput } from './credits.js';

const root = document.getElementById('app');
const app = {
  data: null, rev: 0,
  mode: null,              // 'folder' | 'manual' | 'demo'
  store: null, saver: null,
  save: { state: 'idle' }, manualDirty: 0,
  recalled: null,          // 上次的資料夾（待重新允許）
  ui: freshUi(),
};

// ---------- 資料變更與儲存 ----------
function cls() { return app.data?.classes.find((c) => c.id === app.data.currentClassId) ?? null; }
/** 目前班級在全校資料裡的課表與調課（必要時建立） */
function sch(c) { return ensureSchoolClass(app.data, c.classKey, c.name); }
function change(fn, { rerender = true } = {}) {
  fn(app.data);
  app.rev++;
  if (app.mode === 'folder' && app.saver) app.saver.schedule(app.data);
  else if (app.mode === 'manual') app.manualDirty++;
  if (rerender) render();
}
const pendAt = (key) => app.pendingList?.find((a) => pendKey(a) === key);
/** 畫面上（篩選後）的待確認行事曆項目；給類型就只取那一類 */
const shownPendingKeys = (type = '') => [...document.querySelectorAll('[data-action="cal-pick"]')].map((x) => x.dataset.key).filter((k) => !type || k.endsWith(`|${type}`));
function batchCalendar(action) {
  const keys = shownPendingKeys().filter((k) => (app.ui.calPicked ?? []).includes(k));
  let out;
  change((data) => { out = batchPending(data, keys, action); }, { rerender: false });
  app.ui.calPicked = [];
  toast(`${action === 'adopt' ? '已採用' : '已移到「已刪除」'} ${out.done} 筆${out.failed ? `；${out.failed} 筆要先個別修改（補課日沒指定星期）` : ''}`);
  render();
}
/** 課表頁的修改走這裡，記下前後值才能逐步還原（其他頁呼叫到同一個控制項時照一般寫入） */
function ttChange(label, fn, { rerender = true } = {}) {
  const c = cls();
  const before = parseRoute().name === 'timetable' && c ? ttSnapshot(c, sch(c)) : null;
  change(fn, { rerender: false });
  const entry = before && ttEntry(label, before, ttSnapshot(c, sch(c)));
  if (entry) app.ttUndo = [...(app.ttUndo ?? []), { ...entry, data: app.data, classId: c.id }].slice(-100);
  if (rerender) render();
}
function ttUndo() {
  const c = cls();
  const entry = c && app.ttUndo?.findLast((x) => x.data === app.data && x.classId === c.id);
  if (!entry) { toast('沒有可以還原的課表修改'); return; }
  const s = sch(c);
  if (!ttRevert(entry, c, s)) {
    app.ttUndo = app.ttUndo.filter((x) => x.classId !== c.id);
    toast('這一步之後資料已在別處改過，無法還原'); render(); return;
  }
  app.ttUndo = app.ttUndo.filter((x) => x !== entry);
  change(() => {});
  toast(`已還原：${entry.label}`);
}
/** 難復原的刪除按兩下才執行（DESIGN.md §4）。第一下只記住是哪一顆，按鈕改成確認字樣 */
function armed(key) {
  if (app.ui.armed !== key) { app.ui.armed = key; render(); return false; }
  app.ui.armed = '';
  return true;
}
/**
 * 會丟掉大量資料的動作（以備份取代目前資料、刪除班級）前，先把資料夾裡目前的資料檔備份一份。
 * 先寫入還沒存的修改，備份到的才是最新內容。備份失敗時回傳 false，呼叫端應取消動作。
 */
async function backupBeforeReplace() {
  if (app.mode !== 'folder' || !app.store) return true;
  try {
    await app.saver?.flush();
    if (!(await app.store.ensurePermission(true))) throw new Error('沒有資料夾的存取權限');
    await app.store.backupCurrent();
    return true;
  } catch (err) {
    toast(`無法先備份目前的資料（${err.message}），已取消。請先按「匯出備份」另存一份。`);
    return false;
  }
}
function setStatus(s) {
  app.save = s;
  if (s.conflict) toast(`資料夾裡的存檔被另一個分頁或另一台電腦改過。那一份已備份成「${s.conflict}」，目前存的是這個分頁的內容。請只留一個分頁使用。`);
  const el = document.getElementById('save-status');
  if (!el) return;
  el.parentElement.classList.toggle('quiet', saveQuiet());
  el.outerHTML = String(saveStatus());
}

/**
 * 使用中按「更換資料夾」：先讀兩邊、開對話框讓使用者決定；按下之前不寫任何檔案（Issue #146）。
 */
async function askFolderSwitch(dir) {
  if (await app.store.dir.isSameEntry?.(dir)) { toast(`現在用的就是資料夾「${dir.name}」`); return; }
  const store = new FolderStore(dir, { appVersion: ENGINE_VERSION });
  if (!(await store.ensurePermission(true))) { toast('沒有取得資料夾的存取權限'); return; }
  await app.saver.flush().catch(() => {});
  let there, here;
  try {
    there = await readFolder(store);
    here = await readFolder(app.store).catch(() => null);
  } catch (e) { toast(`讀不了資料夾「${dir.name}」裡的資料檔：${e.message}`); return; }
  app.folderStore = store;
  app.ui.folderAsk = {
    kind: there ? 'has' : 'empty', name: dir.name, from: app.store.name,
    here: { savedAt: here?.savedAt ?? '', ...dataSummary(app.data) },
    there: there ? { savedAt: there.savedAt, ...dataSummary(there.data) } : null,
  };
  render();
  document.getElementById('folder-title')?.focus();
}

function closeFolderAsk() {
  app.ui.folderAsk = null;
  app.folderStore = null;
  render();
}

/** 對話框按下決定：寫得進去才換過去，失敗就留在原資料夾 */
async function switchFolder(how) {
  const store = app.folderStore;
  if (!store) return;
  await app.saver.flush().catch(() => {});
  // 換過去後目前這份就不在畫面上了：還有沒寫進原資料夾的修改時不能換
  if ((how === 'load' || how === 'blank') && app.saver.dirty) { toast('目前資料夾還有修改沒寫入。請先按右上角重新允許或下載存檔，再換資料夾。'); return; }
  let out;
  try {
    out = await applyFolderChoice(store, how, { current: app.data, blank: emptyData });
  } catch (e) { toast(`沒有換資料夾：${e.message}`); return; }
  app.store = store;
  app.saver = new AutoSaver(store, { onStatus: setStatus });
  app.folderStore = null;
  app.ui.folderAsk = null;
  if (how === 'load' || how === 'blank') { app.data = out.data; app.ui = resetUi(app.ui); }
  app.save = how === 'load' ? { state: 'saved', savedAt: null, loaded: true } : { state: 'saved', savedAt: new Date(out.savedAt) };
  app.rev++;
  await rememberFolder(store.dir).catch(() => {});
  if (how === 'blank') location.hash = '#/classes';
  else if (how === 'load') location.hash = '#/overview';
  render();
  toast(`已換到資料夾「${store.name}」`);
}

async function useFolder(dir, { fresh = false, intent = '' } = {}) {
  if (app.saver) await app.saver.flush().catch(() => {});   // 換資料夾前先把舊資料夾還沒寫入的修改寫完
  const store = new FolderStore(dir, { appVersion: ENGINE_VERSION });
  if (!(await store.ensurePermission(true))) { toast('沒有取得資料夾的存取權限'); return; }
  let data = null;
  try { data = await store.load(); if (data) data = normalizeData(data); } catch (e) { toast(`讀取失敗：${e.message}`); return; }
  // 要接著做之前的工作卻選到空資料夾：不建立任何東西，請使用者重選
  if (!data && intent === 'open') { toast(`資料夾「${dir.name}」裡沒有 0學分資料.json，請選放資料的那個資料夾。要建立新資料請按「選資料夾，建立新資料」。`); return; }
  await rememberFolder(dir).catch(() => {});
  if (data && intent === 'new') toast('這個資料夾裡已經有資料，已經載入，沒有覆蓋。');
  app.store = store;
  app.saver = new AutoSaver(store, { onStatus: setStatus });
  app.mode = 'folder';
  app.recalled = null;
  if (data) { app.data = data; app.save = { state: 'saved', savedAt: null, loaded: true }; app.ui = resetUi(app.ui); }
  else {
    if (!app.data || fresh) { app.data = emptyData(); app.ui = resetUi(app.ui); }   // 沿用目前資料（換到空資料夾）時畫面暫存不動
    app.saver.schedule(app.data);
  }
  app.rev++;
  if (!location.hash || location.hash === '#/setup') location.hash = app.data.classes.length ? '#/overview' : '#/classes';
  render();
}

/**
 * 換整份資料（從空白開始、開啟存檔、試用範例）前：資料夾模式先把還沒寫入的修改寫完；
 * 仍有未存的修改時，第一次按只把按鈕換成「再按一次確定…」，第二次按才換。可以換時回傳 true。
 */
async function okToSwitchSource(kind) {
  if (app.mode === 'folder' && app.saver?.dirty) await app.saver.flush().catch(() => {});
  if (needsSwitchConfirm(app, kind)) { app.ui.confirmSource = kind; render(); return false; }
  app.ui.confirmSource = '';
  return true;
}

// 關閉分頁前：資料夾模式有還沒寫入的修改、手動模式有還沒下載的修改，都先提醒
window.addEventListener('beforeunload', (e) => {
  if (!unsavedCount(app)) return;
  if (app.mode === 'folder') app.saver.flush();
  e.preventDefault(); e.returnValue = '';
});

// ---------- 版面 ----------
/** 手機：儲存狀態沒有要處理的事就不佔一列（下載存檔在「計算設定」裡還是有） */
function saveQuiet() {
  if (app.mode === 'demo') return true;   // 下方已有「範例資料不會存檔」提示
  if (app.mode === 'manual') return !app.manualDirty;
  return app.save.state === 'saved' || app.save.state === 'idle';
}
/** 平板寬度（720～1100px）頂列放不下完整儲存狀態，包起來的字在那個寬度收掉 */
const wide = (text) => html`<span class="tab-long">${text}</span>`;
function saveStatus() {
  if (app.mode === 'demo') return html``;   // 下方黃色提示已寫明不存檔，頂端列的位置留給「離開範例」
  if (app.mode === 'manual') return html`<span id="save-status" class="actions"><span class="pill ${app.manualDirty ? 'warn' : 'ok'}"><span>${app.manualDirty ? html`! ${wide('手動存檔：')}${app.manualDirty} 項${wide('修改尚')}未下載` : html`✓ 已下載${wide('最新存檔')}`}</span></span><button class="btn sm" data-action="manual-download">${icon('download', 16)} <span>下載${wide('存檔')}</span></button></span>`;
  const s = app.save;
  const name = app.store?.name ?? '';
  if (s.state === 'saving' || s.state === 'pending') return html`<span id="save-status" class="pill info">● 儲存中…</span>`;
  if (s.state === 'needs-permission') return html`<button id="save-status" class="pill warn" data-action="regrant">! <span>${wide('需要')}重新允許${wide('存取資料夾（按這裡）')}</span></button>`;
  if (s.state === 'error') return html`<button id="save-status" class="pill danger" data-action="manual-download" title="${s.error?.message ?? ''}">✕ <span>未儲存${wide('：資料夾無法寫入')}，按這裡下載${wide('存檔')}</span></button>`;
  const t = s.savedAt ? new Date(s.savedAt).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
  return html`<button id="save-status" class="pill ok save-btn" data-action="folder-pop" aria-haspopup="dialog" aria-expanded="${!!app.ui.folderPop}" title="資料位置：更換資料夾、載入備份">${icon('check', 14)} <span>${t ? html`${wide('已自動')}儲存 ${t}` : '已開啟'}${wide(`・資料夾「${name}」`)}</span> ▾</button>`;
}
/** 浮層「上次儲存」：這次開頁後存過就用那個時間，剛載入就用資料檔裡記的時間 */
function lastSavedAt() {
  if (app.save.savedAt) return new Date(app.save.savedAt).toISOString();
  try { return app.store?.lastText ? JSON.parse(app.store.lastText).savedAt ?? '' : ''; } catch { return ''; }
}

// ---------- 配色（只記在這台裝置的外觀偏好，不含任何資料） ----------
const THEME_KEY = 'zcc-theme';
function readTheme() {
  try { const v = localStorage.getItem(THEME_KEY); return v === 'light' || v === 'dark' ? v : 'system'; } catch { return 'system'; }
}
function setTheme(v) {
  app.theme = v;
  if (v === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = v;
  try { localStorage.setItem(THEME_KEY, v); } catch { /* 隱私模式不能寫入：這次仍套用 */ }
}

/** 頂部（DESIGN.md §3）：第一列品牌、目前班級、0 學分檢核對象、儲存狀態、配色、計算設定；第二列流程導覽列（手機改成步驟選單按鈕） */
function nav(route, flow, rangeOnPage = false) {
  const cur = stepOfRoute(route);
  const here = route === 'dashboard' ? '缺曠儀表板' : '';
  const title = route === 'roll' ? '週課表補登' : STEPS.find((s) => s.key === cur)?.label ?? (route === 'settings' ? '計算設定與備份' : here);
  return html`<header class="nav no-print">
    <div class="top">
      <div class="brand"><span style="color:var(--accent)">${icon('cal', 24)}</span> <span class="brand-text">0 學分檢核小幫手</span><span class="brand-page">${title}</span></div>
      ${rangeOnPage ? '' : focusedClass(route)}
      ${scopeButton(app.data, app.ui.scopePop)}
      <span class="spacer"></span>
      <span class="save-wrap ${saveQuiet() ? 'quiet' : ''}">${saveStatus()}${app.ui.folderPop && app.mode === 'folder' ? folderPopover(app, lastSavedAt()) : ''}</span>
      ${app.mode === 'demo' ? html`<button class="btn sm leave-demo" data-action="goto-setup">${icon('exit', 16)} 離開範例，回開始頁</button>` : ''}
      <a href="#/dashboard" class="btn sm top-dash ${here ? 'on' : ''}" aria-current="${here ? 'page' : 'false'}">${icon('chart', 16)} 缺曠儀表板</a>
      <a href="#/settings" class="btn sm top-settings ${route === 'settings' ? 'on' : ''}" aria-current="${route === 'settings' ? 'page' : 'false'}">${icon('gear', 16)} 計算設定</a>
      ${themeSwitch(app.theme)}
    </div>
    ${flowNav(flow, cur)}
    <div class="flow-row">${flowMobileButton(flow, cur, app.ui.stepMenu, here)}<a href="#/dashboard" class="btn sm flow-dash ${here ? 'on' : ''}" aria-current="${here ? 'page' : 'false'}">${icon('chart', 16)} 儀表板</a></div>
    <div class="data-dates small muted"><span class="strong">資料更新</span>　${dataDatesText(dataDates(app.data), (d) => fmtDate(d, false))}</div>
  </header>
  ${app.data.settings.denomNotice ? html`<div class="note info no-print" role="status" style="border-radius:0;text-align:center">● 分母規則已更新：「到校都算」只扣假日、天災停課、考試節次（始業式、休業式上午改回計入），正式判定改依「到校都算」，總節數與判定會跟著變。可到<a href="#/settings">計算設定</a>查看或改選。<button class="btn sm" data-action="denom-notice-ok" style="margin-left:8px">知道了</button></div>` : ''}
  ${app.data.settings.closingNotice ? html`<div class="note info no-print" role="status" style="border-radius:0;text-align:center">● 休業式只上半天：休業式當天下午放學、沒有課，「到校都算」「只算授課」的總節數與缺課不再計入下午的節次，總節數與判定可能跟上次不同。<button class="btn sm" data-action="closing-notice-ok" style="margin-left:8px">知道了</button></div>` : ''}
  ${app.data.settings.mockNotice ? html`<div class="note info no-print" role="status" style="border-radius:0;text-align:center">● 模擬考已改為預設「列為上課」（原本不列上課），這份資料的總節數與判定會跟著變。要改回，到<a href="#/settings">計算設定</a>勾回「模擬考」。<button class="btn sm" data-action="mock-notice-ok" style="margin-left:8px">知道了</button></div>` : ''}
  ${app.mode === 'demo' ? html`<div class="note warn no-print" style="border-radius:0;text-align:center">! 這是虛構的範例資料，修改不會存檔。要用自己的資料，按上方「離開範例，回開始頁」。</div>` : ''}`;
}

/** 目前班級：全頁最醒目的控制項，標籤寫清楚是「目前班級」還是檢核「範圍」 */
function focusedClass(route) {
  const select = classSelect(app.data, { label: '班級', allowCross: route === 'overview', cross: app.ui.cross });
  return select ? html`<span class="class-focus"><span class="lbl" aria-hidden="true">目前班級</span>${select}</span>` : '';
}

// ---------- 路由 ----------
function parseRoute() {
  const [path, query] = (location.hash.slice(1) || '/overview').split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  return { name: parts[0] || 'overview', args: parts.slice(1), query: new URLSearchParams(query ?? '') };
}

function render() {
  const r = parseRoute();
  if (!app.data || r.name === 'setup') {
    const f = captureFocus();
    root.innerHTML = String(setupView(app, { folderAccess: supportsFolderAccess() })) + String(appFoot());
    restoreFocus(f);
    document.title = '0 學分檢核小幫手'; return;
  }
  if (r.name === 'import') { location.replace('#/classes'); return; }   // 舊「匯入資料」頁已取消：入口分散到各步驟
  if (['student', 'subject'].includes(r.name) && r.query.get('class')) {
    // 跨班總覽點進來：切到該生所在班級（返回總覽時仍是跨班）
    const id = r.query.get('class');
    if (app.data.classes.some((x) => x.id === id)) app.data.currentClassId = id;
  }
  // 「前往處理」連結帶 ?class= 到其他頁：切一次班就把參數拿掉，之後換班級選單才不會被網址蓋回去
  if (['classes', 'moves', 'leave', 'settings', 'timetable'].includes(r.name) && r.query.get('class')) {
    const id = r.query.get('class');
    if (app.data.classes.some((x) => x.id === id)) app.data.currentClassId = id;
    r.query.delete('class');
    const qs = String(r.query);
    history.replaceState(null, '', `#/${r.name}${qs ? `?${qs}` : ''}`);
  }
  // 計算設定：?tab= 指定分頁籤（「前往處理」連結用）
  if (r.name === 'settings' && r.query.get('tab')) {
    app.ui.setTab = r.query.get('tab');
    history.replaceState(null, '', '#/settings');
  }
  // ?move=單號,單號 或 pending：標出那幾筆；目前班級沒有就切到全校
  if (r.name === 'moves' && r.query.get('move')) {
    const want = r.query.get('move');
    app.ui.moveAt = want === 'pending' ? 'pending' : want.split(',');
    const own = classView(app.data, cls())?.moves ?? [];
    app.ui.movesAll = !own.some((m) => (want === 'pending' ? m.pending : app.ui.moveAt.includes(m.id)));
    history.replaceState(null, '', '#/moves');
  }
  // 儀表板看某一班時，頂部的班級選單跟著顯示那一班
  if (r.name === 'dashboard' && ['class', 'student'].includes(r.args[0]) && app.data.classes.some((x) => x.id === r.args[1])) app.data.currentClassId = r.args[1];
  const c = cls();
  // 名單貼上預覽依目前班級編座號：換了班就清掉，不能套到另一班
  if ((app.ui.pastePreview || app.ui.pasteText) && app.ui.pasteFor !== c?.id) { app.ui.pastePreview = null; app.ui.pasteText = ''; }
  const result = c ? compute(app.data, c, app.rev) : null;
  const view = classView(app.data, c);
  if (r.name === 'timetable' && r.query.get('date')) { app.ui.ttDate = r.query.get('date'); app.ui.ttTab = 'actual'; history.replaceState(null, '', '#/timetable'); }
  if (r.name === 'timetable' && r.query.get('tab')) { app.ui.ttTab = r.query.get('tab'); history.replaceState(null, '', '#/timetable'); }
  if (r.name === 'overview' && r.query.get('anomalies')) { app.ui.showAnomalies = true; }
  if (r.name === 'student') {
    // 換了學生回到「各科判定」；?tab=att 等直接開指定分頁（學生缺曠清單的「看檢核」）
    if (app.ui.stuFor !== r.args[0]) { app.ui.stuFor = r.args[0]; app.ui.stuTab = 'subjects'; app.ui.confirmDelAbs = ''; }
    // ?month=2026-10：請假紀錄直接展開那個月
    if (r.query.get('month')) app.ui.absMonths = { ...app.ui.absMonths, [`${r.args[0]}|${r.query.get('month')}`]: true };
    // ?at=2026-10-05_3：標出那一筆（篩選條件會藏住它，一併清掉）
    if (r.query.get('at')) { app.ui.stuAt = r.query.get('at'); app.ui.absSubject = ''; app.ui.absKind = ''; }
    if (r.query.get('tab')) {
      app.ui.stuTab = r.query.get('tab');
      const q = new URLSearchParams(r.query); q.delete('tab'); q.delete('month'); q.delete('at');
      const qs = String(q);
      history.replaceState(null, '', `#/student/${r.args.map(encodeURIComponent).join('/')}${qs ? `?${qs}` : ''}`);
    }
  }
  let body;
  const needs = (what, head = '') => html`<div class="page">${head}<div class="card empty-state"><h2>${what}</h2>
    <div class="actions">${!trackedClasses(app.data).length ? html`<a class="btn primary" href="#/classes">到第 1 步設定 0 學分檢核對象</a>` : ''}
    ${!canCompute(app.data, c) ? html`<a class="btn" href="#/calendar">到第 3 步設定學期</a>` : ''}</div></div></div>`;
  const ready = c && result && !result.error;
  let verdicts = null;
  switch (r.name) {
    case 'overview': {
      if (app.ui.cross) {
        const members = rangeClasses(app.data, app.ui.range);
        const all = canCompute(app.data, c) ? computeAll(app.data, app.rev, members) : null;
        const pseudo = { id: '__all__', name: rangeName(app.data, app.ui, c), members, timetableVersions: members.flatMap((x) => classView(app.data, x).timetableVersions) };
        body = all ? overviewView(app, pseudo, all, { cross: true }) : needs('還不能檢核：需要 0 學分檢核對象與學期日期', stepHead('overview', '檢核結果'));
        if (all) verdicts = countVerdicts(all);
      } else body = ready ? overviewView(app, view, result) : needs(result?.error ? `計算發生錯誤：${result.error.message}` : '還不能檢核：需要 0 學分檢核對象與學期日期', stepHead('overview', '檢核結果'));
      break;
    }
    case 'student': body = ready ? studentView(app, view, result, r.args[0]) : needs('還不能計算'); break;
    case 'subject': body = ready ? subjectView(app, view, result, r.args[0], r.args[1]) : needs('還不能計算'); break;
    case 'timetable': body = timetableView(app, view, ready ? result : null); break;
    case 'calendar': body = calendarView(app, view); break;
    case 'moves': body = movesView(app, view, ready ? result : null); break;
    case 'leave': body = leaveView(app, view, result); break;
    case 'roll': body = rollView(app, view, ready ? result : null); break;
    case 'settings': body = settingsView(app, view, ready ? result : null); break;
    case 'classes': body = classesView(app); break;
    case 'dashboard': body = dashboardView(app, r.args); break;
    default: body = needs('找不到這個頁面');
  }
  if (!verdicts && ready && !app.ui.cross) verdicts = countVerdicts(result);
  const flow = flowStatus(app.data, verdicts);
  const cur = stepOfRoute(r.name);
  const y = window.scrollY;
  const focus = captureFocus();
  const dlgScroll = document.querySelector('.dialog > .body')?.scrollTop ?? 0;
  const rollScroll = document.querySelector('.roll-list')?.scrollTop ?? null;
  const rangeOnPage = r.name === 'overview' && String(body).includes('class="scope-card"');   // 範圍在頁面的卡片上切換，頂端列不再放一份
  root.innerHTML = String(nav(r.name, flow, rangeOnPage)) + String(body) + String(appFoot())
    + (cur === r.name ? String(prevNextBar(flow, cur)) : '')
    + String(reportPickView(app)) + String(importDialog(app)) + String(scopePicker(app)) + String(folderDialog(app.ui.folderAsk))
    + (app.ui.stepMenu ? String(stepMenu(flow, cur, app.data.classes.length ? scopeShort(app.data) : '', app.theme, app.mode === 'folder')) : '');
  window.scrollTo(0, y);
  const dlg = document.querySelector('.dialog > .body');
  if (dlg && dlgScroll) dlg.scrollTop = dlgScroll;
  keepRollList(rollScroll);
  restoreFocus(focus);
  const page = ({ overview: '檢核結果', student: '學生', subject: '單科明細', timetable: '課表', calendar: '學期與行事曆', moves: '調課單', leave: '請假與缺曠', roll: '週課表補登', dashboard: '缺曠儀表板', settings: '計算設定與備份', classes: '班級與學生' })[r.name] ?? '';
  document.title = `${page}・0 學分檢核小幫手`;
}

/** 每一頁固定位置的版號（含開始頁） */
function appFoot() { return html`<footer class="app-foot small muted no-print">0 學分檢核小幫手　版本 ${ENGINE_VERSION}</footer>`; }

/** 週課表補登的學生清單：重畫後停在原捲動位置；換到清單外的學生（↑↓）時捲到看得到 */
function keepRollList(top) {
  const list = document.querySelector('.roll-list');
  if (!list) return;
  if (top != null) list.scrollTop = top;
  const on = list.querySelector('.rs.on');
  if (!on) return;
  const box = list.getBoundingClientRect();
  const row = on.getBoundingClientRect();
  if (row.top < box.top) list.scrollTop -= box.top - row.top;
  else if (row.bottom > box.bottom) list.scrollTop += row.bottom - box.bottom;
}

/** 重繪前記下焦點的穩定鍵（id，或 data-action 等 data-* 屬性），重繪後找回同一個元件 */
function captureFocus() {
  const active = document.activeElement;
  const focused = active && active !== document.body && root.contains(active) ? active : null;
  return {
    saved: saveFocus(root, focused),
    caret: focused && typeof focused.selectionStart === 'number' ? [focused.selectionStart, focused.selectionEnd] : null,
    opener: saveFocus(root, focused ?? (lastClicked?.isConnected ? lastClicked : null)),
  };
}
function restoreFocus({ saved, caret, opener }) {
  const restored = findFocus(root, saved);
  let el = restored;
  // 對話框（aria-modal）：打開時聚焦第一個欄位或標題，關閉後回到打開它的按鈕
  const dlgNow = modalDialog();
  const nowKey = dlgNow ? dialogKeyOf(dlgNow) : null;
  if (nowKey && nowKey !== dialogFocus.key) {
    dialogFocus = { key: nowKey, opener: dialogFocus.key ? dialogFocus.opener : opener };
    if (!el || !dlgNow.contains(el)) el = initialFocusIn(dlgNow);
  } else if (!nowKey && dialogFocus.key) {
    el = findFocus(root, dialogFocus.opener) ?? el;
    dialogFocus = { key: null, opener: null };
  }
  if (el && el !== document.activeElement) el.focus({ preventScroll: true });
  if (el && caret && el === restored) try { el.setSelectionRange(caret[0], caret[1]); } catch { /* 日期欄等不支援選取範圍 */ }
}

/** 目前開著的對話框（aria-modal） */
let dialogFocus = { key: null, opener: null };
let lastClicked = null;   // Safari 點按鈕不會給焦點：記下最後點的元件，當作對話框的開啟者
const modalDialog = () => [...root.querySelectorAll('[role=dialog][aria-modal="true"]')].at(-1) ?? null;
const dialogKeyOf = (dlg) => dlg.getAttribute('aria-labelledby') || dlg.getAttribute('aria-label') || 'dialog';

/** 檢核結果的已達科數（導覽列摘要用） */
function countVerdicts(result) {
  const students = new Set();
  const held = new Set();
  for (const st of result.students ?? []) for (const sr of st.subjects) {
    const v = verdictView(sr, app.ui.variant).cls;
    if (v === 'all') students.add(st.student.id);
    else if (v === 'held') held.add(sr.subject);
  }
  const checks = result.classes ? result.classes.flatMap((x) => x.result.readiness ?? []) : result.readiness ?? [];
  return { students: students.size, heldSubjects: held.size, classHeld: checks.some(isClassHold) };
}

let lastRoute = '';
window.addEventListener('hashchange', () => {
  const r = parseRoute();
  const key = `${r.name}/${r.args.join('/')}`;
  app.ui.scopePop = false;
  app.ui.folderPop = false;
  if (key !== lastRoute) { app.ui.confirmSource = ''; app.ui.armed = ''; app.ui.selAbs = ''; app.ui.dashQuery = ''; app.ui.stepMenu = false; app.ui.calForm = null; app.ui.dedDel = ''; app.ui.stuAt = ''; app.ui.moveAt = null; app.ui.gcal = null; window.scrollTo(0, 0); }
  if (app.ui.calNext) { app.ui.calForm = app.ui.calNext; app.ui.calNext = null; }   // 從別頁「修改」行事曆項目：換頁後打開編輯
  lastRoute = key;
  if (r.name === 'settings' && r.query.get('backup')) { app.ui.setTab = 'backup'; history.replaceState(null, '', '#/settings'); render(); document.getElementById('backup')?.focus(); return; }
  render();
  const ded = r.name === 'subject' && r.query.get('at') === 'ded' ? document.getElementById('ded') : null;
  if (ded) {   // 頂部導覽列固定在上方、高度隨寬度換行而變
    ded.style.scrollMarginTop = `${(document.querySelector('.nav')?.offsetHeight ?? 0) + 12}px`;
    ded.scrollIntoView({ block: 'start' });
  }
  if (r.query.get('at') || r.query.get('move')) {   // 「前往處理」帶來的那一筆：捲到畫面中間並聚焦
    const row = document.querySelector('.row-focus');
    row?.scrollIntoView({ block: 'center' });
    row?.focus({ preventScroll: true });
  }
});

function toast(msg) {
  document.querySelectorAll('.toast').forEach((x) => x.remove());
  const el = document.createElement('div');
  el.className = 'toast'; el.setAttribute('role', 'status'); el.textContent = msg;
  document.body.appendChild(el);
  // 對話框開著時放在標題列下方，不蓋住右上角的 ✕（排版完成後才量得到）
  setTimeout(() => {
    const head = document.querySelector('.dialog-back .dialog > header');
    if (head) { el.style.top = `${head.getBoundingClientRect().bottom + 8}px`; el.style.bottom = 'auto'; }
  });
  setTimeout(() => el.remove(), Math.max(3000, msg.length * 100));
}

// ---------- 事件 ----------
const val = (id) => document.getElementById(id)?.value ?? '';
const checkedValue = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value ?? '';
/** 手動新增調課的日期：月份單選＋日（沒有學期起訖時是一般日期欄） */
const moveFormDate = (side) => (document.getElementById(`mv-${side}-day`) ? pickedDate(checkedValue(`mv-${side}-m`), val(`mv-${side}-day`)) : val(`mv-${side}-d`));
/** 記下手動新增的選擇（重畫不清掉），並更新日期旁的星期 */
function keepMoveField(t) {
  app.ui.mv = { ...app.ui.mv, [t.dataset.key]: t.value };
  const side = t.dataset.key.split('-')[0];
  const note = document.getElementById(`mv-${side}-wd`);
  if (note) note.textContent = weekdayNote(checkedValue(`mv-${side}-m`), val(`mv-${side}-day`));
}
const calRef = (d) => (d.store === 'ceremony' ? { store: 'ceremony', which: d.which } : { store: d.store, i: Number(d.i), ...(d.class ? { classId: d.class } : {}) });
/** 表單預設值（e 為清單項目；沒有就是新增） */
const calValues = (e) => ({ date: e?.date ?? '', endDate: e?.endDate ?? '', type: e?.type ?? 'holiday', followWeekday: e?.followWeekday ?? null, label: e?.label ?? '', periods: e?.periods ?? [], grades: e?.grades ?? [], classes: e?.classes ?? [], actual: e?.actual ?? null });
/** 扣除日期對話框目前填的內容 */
function readCalForm() {
  const checked = (name) => [...document.querySelectorAll(`input[name=${name}]:checked`)].map((x) => x.value);
  const pick = checked('cal-actual')[0];
  const out = { date: val('cal-date'), endDate: val('cal-end'), type: val('cal-type'), followWeekday: Number(val('cal-follow')) || null, label: val('cal-label'), periods: checked('cal-period').map(Number), grades: checked('cal-grade').map(Number), classes: checked('cal-class'), actual: pick === 'yes' ? true : pick === 'no' ? false : null };
  if (!checked('cal-bygrade').length || out.type === 'makeup') return out;
  const prev = app.ui.calForm?.values ?? {};
  // 剛勾上「分年級」：畫面上還沒有各年級的列，用原本的年級與節次當起點
  if (!prev.byGrade) return { ...out, byGrade: Object.fromEntries((out.grades.length ? out.grades : [1, 2, 3]).map((g) => [g, out.periods])) };
  return { ...out, byGrade: Object.fromEntries(checked('cal-grade-on').map((g) => [g, checked(`cal-period-g${g}`).map(Number)])) };
}
const previewStudent = () => (parseRoute().name === 'subject' ? cls()?.students.find((x) => x.id === parseRoute().args[0]) ?? null : null);

/** 行事曆對話框：讀表單、只換存檔前試算那一塊 */
function refreshCalPreview(c) {
  app.ui.calForm.values = readCalForm();
  const box = document.getElementById('cal-preview');
  if (box) box.innerHTML = String(formPreview(app, c, app.ui.calForm.values, app.ui.calForm.ref, previewStudent()));
}

const saveMovesConfirmed = (data) => { data.settings.movesConfirmed = { sig: movesSignature(data), at: todayIso() }; };
/** 正式文件（證據報告、總表）下載前要確認調課單都匯入了（使用者 2026-12-26）：第一下提醒，再按一次＝確認並下載 */
function confirmMoves() {
  if (movesConfirmed(app.data)) return true;
  if (app.ui.armed !== 'moves-imported') { app.ui.armed = 'moves-imported'; toast('先確認：本學期的調課單都匯入了嗎？都匯入了就再按一次下載。'); return false; }
  app.ui.armed = '';
  change(saveMovesConfirmed);
  return true;
}

/** 打包下載（學生頁：本生全部科目；總覽：已達 1/3 的科目）。回傳是否有產生 */
function downloadSlip(cls, studentId, kind) {
  const result = compute(app.data, cls, app.rev);
  if (!result || result.error) { toast('還不能計算，無法產生預警單'); return; }
  const dates = result.students.flatMap((s) => s.absences.map((a) => a.date)).sort();   // 含缺曠檔匯入的
  const model = buildWarningSlip(result, {
    studentId, mode: app.ui.slipMode ?? officialOf(app.data), variant: app.ui.variant,
    className: cls.name, termLabel: app.data.semester.label ?? '',
    homeroom: app.data.school?.classes?.[cls.classKey]?.homeroomTeacher ?? cls.homeroomTeacher ?? '',
    through: dates.at(-1) ?? '', generatedAt: todayIso(),
    dataDates: dataDatesText(dataDates(app.data), formatShortDate),
  });
  const bytes = kind === 'docx' ? renderWarningDocx(model) : renderWarningXlsx(model);
  const clean = fileNamePart;
  downloadFile({ bytes, mime: MIME[kind], fileName: `缺曠預警單_${clean(cls.name)}_${clean(model.student.seat)}_${clean(model.student.name)}_${todayIso().replace(/-/g, '')}.${kind}` });
}

function downloadBundle(c, result, scope, studentId, kinds, sections) {
  const mode = reportModeOf(app);
  const items = reportItems(result, { mode, variant: app.ui.variant, scope, studentId });
  if (!items.length) { toast('沒有需要產生報告的科目'); return false; }
  const name = scope === 'student' ? `證據報告_${result.students.find((s) => s.student.id === studentId)?.student.name ?? ''}` : '證據報告_已達';
  const label = `${name}${mode === officialOf(app.data) ? '' : '_參考試算'}${sections ? '_選擇版' : ''}`;
  const out = bundleReports(app.data, c, result, items, kinds, label, sections, new Date(), { mode, summaries: true });
  if (out.count) downloadFile(out.file);
  const what = kinds.map((k) => (k === 'docx' ? 'Word' : 'Excel')).join('＋');
  const extra = out.summaryCount ? `，另附總表 ${out.summaryCount} 人` : '';
  toast(out.failed.length ? `已打包 ${out.count} 份${extra}；${out.failed.length} 份自我核對不一致未輸出：${out.failed.map((f) => f.subject).join('、')}` : `已打包 ${out.count} 份${extra}（${what}${sections ? '，選擇版' : ''}，依「${MODE_LABELS[mode]}」）`);
  return out.count > 0;
}

root.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-action]');
  lastClicked = e.target.closest('button, a[href], input, select, textarea, [tabindex]') ?? t;
  // 行事曆檔是剛下載的：支援的瀏覽器直接把選檔視窗開在「下載」資料夾
  const icsInput = e.target.closest('label.btn')?.querySelector('input[data-kind="ics"]');
  if (icsInput && e.target !== icsInput && canStartInDownloads(window)) {
    e.preventDefault();
    const file = await pickFromDownloads(window, { description: '行事曆檔（.ics）', accept: { 'text/calendar': ['.ics'] } });
    if (file === undefined) icsInput.click();
    else if (file) await readImport('ics', [file]).catch((err) => { console.error(err); toast(`發生錯誤：${err.message}`); });
    return;
  }
  if (!t || t.tagName === 'INPUT' || t.tagName === 'SELECT') return;
  const a = t.dataset.action;
  const d = t.dataset;
  const c = cls();
  try {
    switch (a) {
      case 'ui': app.ui[d.key] = d.value; if (d.key === 'ttTool') app.ui.ttSel = ''; if (d.key.startsWith('roll')) { app.ui.rollMenu = null; app.ui.rollAnchor = null; } render(); break;
      case 'ui-toggle': app.ui[d.key] = !app.ui[d.key]; render(); break;
      case 'print': window.print(); break;
      case 'theme': setTheme(d.value); render(); break;
      case 'mock-notice-ok': change((data) => { delete data.settings.mockNotice; }); break;
      case 'denom-notice-ok': change((data) => { delete data.settings.denomNotice; }); break;
      case 'closing-notice-ok': change((data) => { delete data.settings.closingNotice; }); break;
      case 'moves-confirm': change(saveMovesConfirmed); toast('已確認調課單都已匯入；之後有新的調課單或缺曠檔會再問一次'); break;
      case 'range': {
        app.ui.cross = true;
        app.ui.range = d.kind === 'grade' ? { grade: Number(d.grade) } : d.kind === 'pick' ? { ids: rangeClasses(app.data, app.ui.cross ? app.ui.range : null).map((x) => x.id) } : null;
        render(); break;
      }
      case 'range-pick': {
        const ids = new Set(app.ui.range?.ids ?? []);
        if (ids.has(d.id)) ids.delete(d.id); else ids.add(d.id);
        if (!ids.size) { toast('至少要留一班'); break; }
        app.ui.range = { ids: [...ids] }; render(); break;
      }
      case 'sel-abs': app.ui.selAbs = app.ui.selAbs === d.id ? '' : d.id; render(); break;
      case 'confirm-source': app.ui.confirmSource = d.value; render(); break;
      case 'demo': if (!(await okToSwitchSource('demo'))) break;
        app.data = demoData(); app.mode = 'demo'; app.rev++; app.ui = resetUi(app.ui); app.ui.ttDate = '2026-11-23'; app.ui.absDate = '2026-11-26'; location.hash = '#/overview'; render(); break;
      case 'goto-setup': app.recalled = await recallFolder().catch(() => null); location.hash = '#/setup'; render(); break;
      case 'pick-folder': { let dir; try { dir = await pickFolder(); } catch (err) { if (err.name !== 'AbortError') toast(`無法開啟資料夾：${err.message}`); return; }
        await useFolder(dir, { fresh: app.mode === 'demo', intent: d.intent }); break; }
      case 'folder-pop': app.ui.folderPop = !app.ui.folderPop; render(); if (app.ui.folderPop) document.getElementById('folder-pop-title')?.focus(); break;
      case 'folder-change': {
        app.ui.folderPop = false; app.ui.stepMenu = false;
        let dir; try { dir = await pickFolder(); } catch (err) { if (err.name !== 'AbortError') toast(`無法開啟資料夾：${err.message}`); render(); return; }
        render(); await askFolderSwitch(dir); break;
      }
      case 'folder-apply': await switchFolder(d.how); break;
      case 'folder-cancel': closeFolderAsk(); break;
      case 'folder-backdrop': if (e.target === t) closeFolderAsk(); break;
      case 'setup-jump': document.getElementById('resume')?.scrollIntoView({ behavior: 'smooth' }); break;
      case 'use-recalled': await useFolder(app.recalled, { fresh: app.mode === 'demo' }); break;
      case 'regrant': if (await app.store.ensurePermission(true)) { await app.saver.flush(); } break;
      case 'manual-new': if (!(await okToSwitchSource('manual-new'))) break;
        app.data = emptyData(); app.ui = resetUi(app.ui); app.mode = 'manual'; app.manualDirty = 0; app.rev++; location.hash = '#/classes'; render(); break;
      case 'manual-download': downloadData(app.data, { appVersion: ENGINE_VERSION }); app.manualDirty = 0; render(); break;
      case 'export-backup': downloadData(app.data, { filename: `0學分資料-備份-${todayIso()}.json`, appVersion: ENGINE_VERSION }); break;

      // 學生頁
      case 'add-absence': {
        const periods = [...document.querySelectorAll('input[name=absPeriod]:checked')].map((x) => x.value);
        if (!periods.length) { toast('請勾選節次'); return; }
        const date = app.ui.absDate || todayIso();
        const type = document.querySelector('select[name=absType]').value;
        const majorEvent = document.querySelector('input[name=absMajor]').checked && type === 'personal';
        const note = document.querySelector('input[name=absNote]').value.trim();
        change(() => { c.absences = [...c.absences, ...periods.map((p) => ({ id: uid('a'), studentId: d.student, date, period: /^\d+$/.test(p) ? Number(p) : p, type, ...(majorEvent ? { majorEvent } : {}), ...(note ? { note } : {}), source: '人工登記' }))]; });
        toast(`已加入 ${periods.length} 節`); break;
      }
      case 'del-absence':
        if (app.ui.confirmDelAbs !== d.id) { app.ui.confirmDelAbs = d.id; render(); break; }
        app.ui.confirmDelAbs = '';
        change(() => { c.absences = c.absences.filter((x) => x.id !== d.id); }); toast('已刪除'); break;
      case 'abs-month': app.ui.absMonths = { ...app.ui.absMonths, [d.key]: d.value === '1' }; render(); break;
      case 'pend-open': app.ui.pendOpen = app.ui.pendOpen === d.key ? '' : d.key; render(); break;
      case 'pend-ack': { const a = pendAt(d.key); if (!a) break; change((data) => ackPending(data, a)); toast('已確認，可在清單下方取回'); break; }
      case 'pend-del': {
        const a = pendAt(d.key);
        if (!a || !armed(`pend:${d.key}`)) break;
        const src = pendSource(app.data, a);
        if (src?.kind === 'mark') { change((data) => { deleteEntry(data, src.entry.ref); }); toast('已刪除，可在「學期與行事曆」的「已刪除」復原'); break; }
        change((data) => { deletePending(data, a); }); toast('已刪除，可在清單下方復原'); break;
      }
      case 'pend-restore': change((data) => { restorePending(data, d.id); }); toast('已取回'); break;
      case 'pend-edit': {
        const a = pendAt(d.key);
        const src = a && pendSource(app.data, a);
        if (src?.kind !== 'mark') break;
        app.ui.calNext = { ref: src.entry.ref, error: '', imported: src.entry.source.startsWith('ics:'), values: calValues(src.entry) };
        location.hash = '#/calendar'; break;
      }
      case 'show-anomalies': app.ui.showAnomalies = true; render(); document.getElementById('anomalies')?.scrollIntoView({ block: 'start' }); break;
      case 'toggle-major': change(() => { c.absences = c.absences.map((x) => (x.id === d.id ? { ...x, majorEvent: !x.majorEvent } : x)); }); break;
      case 'toggle-major-att': change(() => toggleImportedMajor(c, d.student, d.date, d.period)); break;

      // 週課表補登（DESIGN.md §5〈週課表補登〉）
      case 'roll-brush': app.ui.rollBrush = d.code; render(); break;
      case 'roll-stu': app.ui.rollSid = d.id; app.ui.rollMenu = null; app.ui.rollAnchor = null; render(); break;
      case 'roll-stu-step': rollStepStudent(Number(d.step)); break;
      case 'roll-week': rollStepWeek(Number(d.step)); break;
      case 'roll-undo': rollUndo(); break;
      case 'roll-day': rollBulk('day', d.date, t); break;
      case 'roll-row': rollBulk('row', d.period, t); break;
      case 'roll-menu-pick': { const m = app.ui.rollMenu; app.ui.rollMenu = null; if (m) rollApplyCells(m.cells, d.code); else render(); break; }
      case 'roll-menu-close': app.ui.rollMenu = null; render(); break;
      case 'roll-cell': { if (app.ui.rollMulti && app.ui.rollMode !== 'period') { rollMultiTap(rollCellOf(t), t); break; } if (rollMenuTool()) { rollOpenMenu([rollCellOf(t)], t); break; } const ctx = rollCtx(); if (ctx) rollCommit(planBrush([{ studentId: d.sid, date: d.date, period: Number(d.period) }], rollBrushCode(), ctx.overlay, ctx.base, strokeMode(cellKey(d.sid, d.date, Number(d.period)), rollBrushCode(), ctx.overlay, ctx.base))); break; }
      case 'roll-slot': app.ui.rollSlot = app.ui.rollSlot === d.key ? '' : d.key; render(); if (app.ui.rollSlot) document.getElementById('roll-seats')?.focus({ preventScroll: true }); break;
      case 'roll-seat': { const ctx = rollCtx(); if (ctx) rollCommit(planBrush([{ studentId: d.sid, date: d.date, period: Number(d.period) }], rollBrushCode(), ctx.overlay, ctx.base, strokeMode(cellKey(d.sid, d.date, Number(d.period)), rollBrushCode(), ctx.overlay, ctx.base))); break; }
      case 'roll-seats-apply': rollApplySeats(); break;
      case 'roll-revert': { const ctx = rollCtx(); if (ctx) rollCommit(planBrush([{ studentId: d.sid, date: d.date, period: Number(d.period) }], RESET, ctx.overlay, ctx.base), '已還原成學務處底稿'); break; }
      case 'roll-copy': rollCopy(Number(d.weeks)); break;
      case 'roll-copy-until': rollCopyUntil(); break;
      case 'roll-multi': app.ui.rollMulti = !app.ui.rollMulti; app.ui.rollAnchor = null; app.ui.rollMenu = null; render(); break;
      case 'roll-export': rollExport(); break;
      case 'tt-undo': ttUndo(); break;

      // 課表
      case 'tt-week': app.ui.ttDate = addDays(app.ui.ttDate || todayIso(), Number(d.step)); app.ui.ttSel = ''; render(); break;
      case 'tt-day': {
        const tool = app.ui.ttTool;
        if (!tool) { app.ui.ttDate = d.date; render(); break; }
        ttChange('整天標示', (data) => {
          detachCalendar(data, c, (m) => m.date <= d.date && d.date <= (m.endDate ?? m.date) && m.type !== 'makeup', 'day');
          c.dayMarks = removeDate(c.dayMarks, d.date);
          if (tool !== 'clear') c.dayMarks = [...c.dayMarks, { date: d.date, type: tool, label: app.ui.ttLabel || allMarkTypes(app.data)[tool], source: '人工標示' }];
        }); break;
      }
      case 'tt-cell': {
        const tool = app.ui.ttTool;
        const p = Number(d.period);
        if (!tool) { app.ui.ttSel = app.ui.ttSel === `${d.date}#${p}` ? '' : `${d.date}#${p}`; render(); break; }
        ttChange('節次標示', (data) => {
          detachCalendar(data, c, (m) => m.date === d.date && m.periods.map(Number).includes(p), 'period');
          const had = c.periodMarks.some((m) => m.date === d.date && m.periods.map(Number).includes(p) && m.kind === tool);
          c.periodMarks = removePeriod(c.periodMarks, d.date, p);
          if (tool !== 'clear' && !had) c.periodMarks = [...c.periodMarks, { date: d.date, periods: [p], kind: tool, label: app.ui.ttLabel || allMarkTypes(app.data)[tool], source: '人工標示' }];
        }); break;
      }
      case 'tt-unmark': ttChange('移除節次標記', (data) => {
        detachCalendar(data, c, (m) => m.date === d.date && m.periods.map(Number).includes(Number(d.period)), 'period');
        c.periodMarks = removePeriod(c.periodMarks, d.date, Number(d.period));
      }); break;
      case 'tt-edit-base': {
        const v = sch(c).timetableVersions.find((x) => x.startDate <= d.date && d.date <= x.endDate);
        app.ui.ttTab = 'versions'; app.ui.ttVersion = v?.id ?? ''; app.ui.ttVCell = `${d.wd}#${d.period}`; render(); break;
      }
      case 'ver-add': {
        const s = sch(c);
        // 沒點選版本時，畫面「查看中」的是日期最早那一版
        const cur = s.timetableVersions.find((x) => x.id === app.ui.ttVersion) ?? versionsByDate(s.timetableVersions)[0];
        const id = uid('v');
        const next = cur ? copyVersion(s.timetableVersions, cur, { id, today: todayIso(), addDays, semester: app.data.semester }) : null;
        ttChange('新增版本', () => { s.timetableVersions = next?.versions ?? [{ id, label: '課表', startDate: app.data.semester.startDate, endDate: app.data.semester.endDate, cells: {} }]; }, { rerender: false });
        app.ui.ttVersion = id; app.ui.ttTab = 'versions'; render();
        if (next) toast(next.split ? `已複製成新版本（${fmtDate(next.from, false)} 起），原版改到 ${fmtDate(next.baseEnd, false)}；要改日期時兩版一起改，或按還原` : '已複製成新版本，請調整開始與結束日期，避免與舊版重疊'); break;
      }
      case 'ver-del': if (!armed(`ver-del:${d.id}`)) break; app.ui.ttVersion = ''; ttChange('刪除版本', () => { const s = sch(c); s.timetableVersions = s.timetableVersions.filter((x) => x.id !== d.id); }); break;
      case 'ver-cell-save': case 'ver-cell-clear': {
        if (a === 'ver-cell-clear' && !armed(`cell-clear:${app.ui.ttVCell}`)) break;
        const s = sch(c);
        const v = s.timetableVersions.find((x) => x.id === app.ui.ttVersion) ?? versionsByDate(s.timetableVersions)[0];
        const [wd, p] = app.ui.ttVCell.split('#');
        let cell = null;
        if (a === 'ver-cell-save') {
          if (d.parity === 'true') {
            const odd = val('vc-odd-s').trim() ? { subject: val('vc-odd-s').trim(), teacher: val('vc-odd-t').trim() } : undefined;
            const even = val('vc-even-s').trim() ? { subject: val('vc-even-s').trim(), teacher: val('vc-even-t').trim() } : undefined;
            cell = odd || even ? { ...(odd ? { odd } : {}), ...(even ? { even } : {}) } : null;
          } else if (val('vc-s').trim()) cell = { subject: val('vc-s').trim(), teacher: val('vc-t').trim() };
        }
        ttChange('修改課表格子', () => {
          const cells = structuredClone(v.cells ?? {});
          cells[wd] = cells[wd] ?? {};
          if (cell) cells[wd][p] = cell; else delete cells[wd][p];
          s.timetableVersions = s.timetableVersions.map((x) => (x.id === v.id ? { ...x, cells } : x));
        });
        toast('已更新'); break;
      }
      case 'move-add': {
        const from = { date: moveFormDate('from'), period: Number(checkedValue('mv-from-p')) };
        const to = { date: moveFormDate('to'), period: Number(checkedValue('mv-to-p')) };
        if (!from.date || !to.date) { toast('請填原訂與改訂日期'); return; }
        for (const key of ['from-day', 'to-day']) if (app.ui.mv) delete app.ui.mv[key];   // 月份、節次留著，下一筆填日期就好
        change(() => { const s = sch(c); s.moves = [...s.moves, { id: uid('m'), sheetId: '人工', subject: val('mv-subj').trim() || undefined, from, to, source: '人工登記' }]; });
        toast('已新增調課'); break;
      }
      case 'move-cancel': change(() => { const s = d.ck ? app.data.school.classes[d.ck] : sch(c); s.moves = s.moves.map((m) => (m.id === d.id ? { ...m, cancelled: !m.cancelled } : m)); }); break;
      case 'move-cancel-leftover': { let n = 0; change((data) => { n = cancelMoves(data, d.ck, JSON.parse(d.ids)); }); toast(`已取消 ${n} 筆舊調課；要改回來在調課紀錄按「恢復」`); break; }
      case 'move-del': if (!armed(`move-del:${d.id}`)) break; change((data) => { deleteMove(data, c.classKey, d.id); }); break;
      case 'mv-filter-clear': app.ui.mvf = {}; render(); break;
      case 'move-confirm': change((data) => { confirmPendingMove(data, d.ck ?? c.classKey, d.id); }); toast('已確認，這筆調課開始套用'); break;
      // 學生缺曠預警單
      case 'slip-dl': downloadSlip(app.data.classes.find((x) => x.id === d.cls) ?? c, d.student, d.kind); break;

      // 缺曠儀表板
      case 'dash-basis': {
        if (!document.getElementById('dash-basis')) { history.replaceState(null, '', '#/dashboard'); app.ui.dashQuery = ''; render(); }
        const el = document.getElementById('dash-basis'); el?.scrollIntoView({ block: 'start' }); el?.focus({ preventScroll: true }); break;
      }
      case 'dash-unapplied': app.ui.dashUnapplied = true; render(); document.getElementById('dash-unapplied')?.scrollIntoView({ block: 'center' }); break;
      // 缺口按鈕連到別頁前，先切到那一班
      case 'dash-goto': app.data.currentClassId = d.cls; app.ui.cross = false; break;   // 純導覽：資料沒變，不必重算（計算快取依班級分開）

      // 扣除清單（行事曆）：單科明細與第 3 步共用
      case 'gcal-open': { const url = app.data.school?.calendarUrl ?? ''; app.ui.gcal = { url, ...(url ? calendarLinks(url) : {}) }; render(); break; }
      case 'gcal-close': app.ui.gcal = null; render(); break;
      case 'gcal-go': {
        const url = document.getElementById('gcal-url')?.value.trim() ?? '';
        const out = calendarLinks(url);
        app.ui.gcal = { url, ...out };
        if (out.links && !out.secret) change((data) => { data.school ??= emptySchool(); data.school.calendarUrl = url; }); else render();
        break;
      }
      case 'cal-pick-all': app.ui.calPicked = shownPendingKeys(); render(); break;
      case 'cal-pick-none': app.ui.calPicked = []; render(); break;
      case 'cal-batch-adopt': batchCalendar('adopt'); break;
      case 'cal-batch-del': if (armed('cal-batch-del')) batchCalendar('delete'); break;
      case 'cal-new': app.ui.dedDel = ''; app.ui.calForm = { ref: null, error: '', values: calValues(d.scope === 'class' ? { classes: [c.name] } : undefined) }; render(); break;
      case 'cal-edit': {
        const ref = calRef(d);
        const found = schoolEntries(app.data).find((x) => refKey(x.ref) === refKey(ref));
        if (!found) break;
        app.ui.calForm = { ref, error: '', imported: found.source.startsWith('ics:'), values: calValues(found) }; render(); break;
      }
      case 'cal-half': {   // 整天／上午／下午：改勾節次後只重算試算
        const half = halfDayPeriods(app.data.settings.amLast);
        const want = d.v === 'am' ? half.am : d.v === 'pm' ? half.pm : [];
        for (const x of document.querySelectorAll(`input[name=${d.grade ? `cal-period-g${d.grade}` : 'cal-period'}]`)) x.checked = want.includes(Number(x.value));
        refreshCalPreview(c); break;
      }
      case 'cal-cancel': app.ui.calForm = null; render(); break;
      case 'cal-backdrop': if (e.target === t) { app.ui.calForm = null; render(); } break;
      case 'cal-save': {
        const f = app.ui.calForm;
        const v = readCalForm();
        let error = checkValues(v, app.data.semester);
        if (!error) change((data) => { error = saveEntry(data, f.ref, v, { typeName: v.type === 'makeup' ? '補課' : allMarkTypes(data)[v.type] }); }, { rerender: false });
        if (error) { f.values = v; f.error = error; render(); break; }
        app.ui.calForm = null; render(); toast('已儲存'); break;
      }
      case 'cal-del': app.ui.dedDel = refKey(calRef(d)); render(); break;
      case 'ded-del-cancel': app.ui.dedDel = ''; render(); break;
      case 'ded-del-backdrop': if (e.target === t) { app.ui.dedDel = ''; render(); } break;
      case 'ded-del-keep': app.ui.dedDel = ''; change((data) => { setActual(data, calRef(d), false); }); toast('已改成列為上課'); break;
      case 'ded-del-ok': app.ui.dedDel = ''; change((data) => { deleteEntry(data, calRef(d)); }); toast('已移到「已刪除」'); break;
      case 'ded-restore': {
        let error = null;
        change((data) => { error = restoreEntry(data, Number(d.index)); });
        toast(error ?? '已復原'); break;
      }
      case 'ded-set':   // 按目前已選的那一邊不動作（不必因此變成「單筆指定」）
        if (t.getAttribute('aria-pressed') !== 'true') change((data) => { setActual(data, calRef(d), d.v === 'off'); });
        break;
      case 'ded-follow': change((data) => { setActual(data, calRef(d), null); }); break;
      case 'ded-zero': app.ui.dedZero = !app.ui.dedZero; render(); break;
      case 'ded-trash': app.ui.dedTrash = !app.ui.dedTrash; break;
      case 'cal-adopt': {
        let error = null;
        change((data) => { error = adoptEntry(data, calRef(d)); });
        toast(error ?? '已採用，計入節數'); break;
      }

      // 設定
      case 'settings-reset': if (!armed('settings-reset')) break; change((data) => { data.settings.modeRules = { narrow: [...DEFAULT_MODE_RULES.narrow], broad: [...DEFAULT_MODE_RULES.broad], loose: [] }; }); break;
      case 'marktype-add': {
        const name = val('new-marktype').trim();
        if (!name) return;
        const key = `custom_${Date.now().toString(36)}`;
        change((data) => { data.settings.markTypes = { ...data.settings.markTypes, [key]: name }; data.settings.modeRules = { ...data.settings.modeRules, narrow: [...data.settings.modeRules.narrow, key] }; });
        toast(`已新增「${name}」，預設只在「只算授課」扣除`); break;
      }
      case 'marktype-del': if (!armed(`marktype-del:${d.type}`)) break; change((data) => {
        const { [d.type]: _, ...rest } = data.settings.markTypes; data.settings.markTypes = rest;
        for (const m of ['narrow', 'broad', 'loose']) data.settings.modeRules[m] = data.settings.modeRules[m].filter((k) => k !== d.type);
      }); break;

      // 班級與學生
      case 'class-add': {
        const name = val('new-class').trim() || `新班級 ${app.data.classes.length + 1}`;
        const exist = app.data.classes.find((x) => x.classKey === classKeyOf(name));
        if (exist) { app.data.currentClassId = exist.id; app.ui.cross = false; render(); toast(`已有「${exist.name}」，已切換過去`); break; }
        // 同名班級自動帶入全校課表、調課、行事曆標記（依 classKey 對應）
        change((data) => { const nc = newClass(name); const sc = data.school.classes[nc.classKey]; if (sc?.grade) nc.grade = sc.grade + 9; data.classes = [...data.classes, nc]; data.currentClassId = nc.id; }, { rerender: false });
        app.ui.cross = false; render(); break;
      }
      case 'scope-set':
        change((data) => { setScope(data, d.key, d.value); }, { rerender: false });
        if (d.value === 'students') app.ui.clsOpen = [...new Set([...(app.ui.clsOpen ?? []), d.key])];
        // 名單是空的：直接打開那一班的貼上框（整班檢核也需要名單）
        { const rec = d.value !== 'none' ? app.data.classes.find((x) => x.classKey === d.key) : null;
          const empty = rec && !rec.students.length;
          if (empty) { if (app.data.currentClassId !== rec.id) { app.ui.pastePreview = null; app.ui.pasteText = ''; } app.data.currentClassId = rec.id; app.ui.cross = false; app.ui.rosterOpen = true; }
          render();
          if (empty) { document.getElementById('roster')?.scrollIntoView?.({ block: 'start' }); document.getElementById('paste-roster')?.focus({ preventScroll: true }); } }
        break;
      case 'cls-open': { const s = new Set(app.ui.clsOpen ?? app.data.classes.filter((x) => x.scope === 'students' && x.id === app.data.currentClassId).map((x) => x.classKey)); if (s.has(d.key)) s.delete(d.key); else s.add(d.key); app.ui.clsOpen = [...s]; render(); break; }
      case 'roster-open':
        if (!d.id) break;
        if (app.data.currentClassId !== d.id) { app.ui.pastePreview = null; app.ui.pasteText = ''; }
        app.data.currentClassId = d.id; app.ui.cross = false; app.ui.rosterOpen = true; render();
        document.getElementById('roster')?.scrollIntoView?.({ block: 'start' }); document.getElementById('paste-roster')?.focus();
        break;
      case 'class-pick': e.preventDefault(); app.data.currentClassId = d.id; app.ui.cross = false; render(); break;
      case 'class-del':
        if (app.ui.confirmDelClass !== c.id) { app.ui.confirmDelClass = c.id; render(); break; }
        if (!(await backupBeforeReplace())) break;
        app.ui.confirmDelClass = ''; change((data) => { data.classes = data.classes.filter((x) => x.id !== c.id); data.currentClassId = data.classes[0]?.id ?? null; }); break;
      case 'student-add': {
        const k = (d.cls && app.data.classes.find((x) => x.id === d.cls)) || c;
        if (k !== c) { app.data.currentClassId = k.id; app.ui.cross = false; }   // 在全校清單裡新增：切到該班，下方名單接著填姓名
        change(() => {
          const seat = app.data.settings.autoSeat ? Math.max(0, ...k.students.map((s) => Number(s.seat) || 0)) + 1 : null;
          const id = uid('s');
          k.students = [...k.students, { id, seat, studentNo: '', name: '' }];
          if (k.scope === 'students') setTracked(k, id, true);   // 挑學生模式下新增的人預設檢核
        });
        break;
      }
      case 'student-del':
        if (app.ui.confirmDelStudent !== d.id) { app.ui.confirmDelStudent = d.id; render(); break; }
        change(() => { c.students = c.students.filter((s) => s.id !== d.id); c.absences = c.absences.filter((x) => x.studentId !== d.id); c.trackedStudentIds = (c.trackedStudentIds ?? []).filter((x) => x !== d.id); }, { rerender: false }); app.ui.confirmDelStudent = ''; render(); break;
      case 'seat-renumber': change(() => { c.students = [...c.students].sort((x, y) => (x.seat ?? 999) - (y.seat ?? 999)).map((s, i) => ({ ...s, seat: i + 1 })); }); break;
      case 'paste-clear': app.ui.pastePreview = null; app.ui.pasteText = ''; app.ui.rosterOpen = false; render(); break;
      case 'paste-apply': {
        if (app.ui.pasteFor !== c?.id) { app.ui.pastePreview = null; app.ui.pasteText = ''; render(); toast('名單預覽是別班的，請重新貼上'); break; }
        const { rows, skipped } = skipExisting(c.students, app.ui.pastePreview ?? []);
        change(() => {
          const added = rows.map((r) => ({ id: uid('s'), seat: r.seat, studentNo: r.studentNo, name: r.name }));
          c.students = [...c.students, ...added];
          if (c.scope === 'students') for (const s of added) setTracked(c, s.id, true);   // 挑學生模式：貼上的名單預設檢核
        }, { rerender: false });
        app.ui.pastePreview = null; app.ui.pasteText = ''; render(); toast(`已加入 ${rows.length} 位${skipped ? `，${skipped} 位學號已在名單上，略過` : ''}`); break;
      }

      // 證據報告
      case 'report': {
        if (!confirmMoves()) break;
        const result = compute(app.data, c, app.rev);
        try {
          const out = subjectReport(app.data, c, result, d.student, d.subject, undefined, { mode: reportModeOf(app) });
          downloadFile(out[d.kind]);
          toast(`已產生 ${out[d.kind].fileName}（自我核對 ${out.model.checks.length} 項皆一致）`);
        } catch (err) { toast(err.message); }
        break;
      }
      case 'report-bundle': {
        if (!confirmMoves()) break;
        const result = compute(app.data, c, app.rev);
        downloadBundle(c, result, d.scope, d.student, ['docx', 'xlsx'], undefined);
        break;
      }

      // 缺課達 1/3 總表（每生或全班）
      case 'report-summary': {
        if (!confirmMoves()) break;
        const result = compute(app.data, c, app.rev);
        try {
          const out = summaryReport(app.data, c, result, d.scope === 'student' ? d.student : undefined, { mode: reportModeOf(app) });
          downloadFile(out[d.kind]);
          toast(`已產生 ${out[d.kind].fileName}（${out.model.rows.length} 科次）`);
        } catch (err) { toast(err.message); }
        break;
      }

      // 證據報告：選擇項目面板
      case 'pick-open': app.ui.pick = { scope: d.scope, student: d.student ?? '', subject: d.subject ?? '' };
        if (!app.ui.pickModeSet) { app.ui.pickMode = Array.isArray(app.data.settings.reportSections) ? 'custom' : 'full'; }
        render(); document.getElementById('pick-title')?.focus(); break;
      case 'pick-close': app.ui.pick = null; render(); break;
      case 'pick-mode': app.ui.pickMode = d.value; app.ui.pickModeSet = true; render(); break;
      case 'pick-all': change((data) => { data.settings.reportSections = d.value === '1' ? REPORT_SECTIONS.map((x) => x.key) : []; }); break;
      case 'pick-download': {
        if (!confirmMoves()) break;
        const p = app.ui.pick;
        const kinds = [app.ui.pickWord !== false ? 'docx' : null, app.ui.pickExcel !== false ? 'xlsx' : null].filter(Boolean);
        const sections = pickedSections(app);
        const result = compute(app.data, c, app.rev);
        if (p.scope === 'subject') {
          try {
            const out = subjectReport(app.data, c, result, p.student, p.subject, sections, { mode: reportModeOf(app) });
            kinds.forEach((k, i) => setTimeout(() => downloadFile(out[k]), i * 400));
            toast(`已產生${out.model.edition.label}：${kinds.map((k) => out[k].fileName).join('、')}（自我核對 ${out.model.checks.length} 項皆一致）`);
          } catch (err) { toast(err.message); break; }
        } else if (!downloadBundle(c, result, p.scope, p.student, kinds, sections)) break;
        app.ui.pick = null; render(); break;
      }

      // 請假紀錄批次貼上
      case 'leave-apply': {
        const list = toAbsences(app.ui.leavePreview ?? { rows: [] });
        let n = { added: 0, skipped: 0 };
        change((data) => { n = applyLeaveRecords(data, list, c?.id); }, { rerender: false });
        app.ui.leavePreview = null; app.ui.leaveText = ''; render();
        toast(`已加入 ${n.added} 節請假紀錄${n.skipped ? `；${n.skipped} 節的班級或學生已不在名單裡，沒有加入` : ''}`); break;
      }
      case 'leave-track': {
        // 預覽裡「加入並設為檢核對象」：不檢核的班改成挑學生，再把這位加進挑選名單；整班的班本來就在內
        change((data) => {
          const k = data.classes.find((x) => x.id === d.class);
          if (!k) return;
          if (k.scope === 'none') { k.scope = 'students'; k.trackedStudentIds = []; }
          if (k.scope === 'students') setTracked(k, d.id, true);
        }, { rerender: false });
        refreshLeavePreview(); render(); toast('已加入 0 學分檢核對象'); break;
      }
      case 'leave-clear': app.ui.leavePreview = null; app.ui.leaveText = ''; app.ui.leavePaste = false; render(); break;
      case 'att-sort': if (app.ui.attSort === d.value) app.ui.attDir = -(app.ui.attDir ?? 1); else { app.ui.attSort = d.value; app.ui.attDir = d.value === 'seat' ? 1 : -1; } render(); break;
      case 'att-sel': app.ui.attSel = d.type ? { sid: parseRoute().args[0], type: d.type, period: d.period === '' || d.period == null ? null : Number(d.period) } : null; render(); break;
      case 'att-apply': applyAttendance(); break;

      // 匯入
      case 'import-clear': closeImport(); break;
      case 'import-backdrop': if (e.target === t) closeImport(); break;
      // 頂部 0 學分檢核對象：先開摘要浮層
      case 'scope-pop': app.ui.scopePop = !app.ui.scopePop; render(); if (app.ui.scopePop) document.getElementById('scope-pop-title')?.focus(); break;
      case 'scope-pop-close': app.ui.scopePop = false; if (t.getAttribute('href') === location.hash) render(); break;
      // 挑選 0 學分檢核對象（草稿，按套用才寫回）
      case 'scope-open': app.ui.scopePop = false; app.ui.stepMenu = false; app.ui.scopeDraft = draftFromData(app.data); app.ui.scopeQuery = ''; app.ui.scopeTab = 'classes'; app.ui.scopeOpenKeys = app.data.classes.filter((x) => x.scope === 'students').map((x) => x.classKey).slice(0, 3); render(); document.getElementById('sp-title')?.focus(); break;
      case 'scope-close': closeScope(); break;
      case 'scope-backdrop': if (e.target === t) closeScope(); break;
      case 'scope-seg': {
        draftSetScope(app.ui.scopeDraft, d.key, d.value);
        if (d.value === 'students') app.ui.scopeOpenKeys = [...new Set([...(app.ui.scopeOpenKeys ?? []), d.key])];
        render(); break;
      }
      case 'scope-expand': { const s = new Set(app.ui.scopeOpenKeys ?? []); if (s.has(d.key)) s.delete(d.key); else s.add(d.key); app.ui.scopeOpenKeys = [...s]; render(); break; }
      case 'scope-tab': app.ui.scopeTab = d.value; render(); break;
      case 'scope-clear': for (const k of Object.keys(app.ui.scopeDraft)) draftSetScope(app.ui.scopeDraft, k, 'none'); render(); break;
      case 'scope-remove': {
        if (d.id) draftToggleStudent(app.ui.scopeDraft, d.key, d.id, false);
        else draftSetScope(app.ui.scopeDraft, d.key, 'none');
        render(); break;
      }
      case 'scope-goto-class': {
        const rec = app.data.classes.find((x) => x.classKey === d.key);
        if (rec) app.data.currentClassId = rec.id;
        closeScope(); break;
      }
      case 'scope-apply': {
        let n = 0;
        change((data) => { n = applyDraft(data, app.ui.scopeDraft); }, { rerender: false });
        closeScope(); app.ui.cross = app.ui.cross && trackedClasses(app.data).length > 1;
        toast(n ? '已更新 0 學分檢核對象，判定已重算' : '0 學分檢核對象沒有改變'); break;
      }
      case 'close-menu': app.ui.stepMenu = false; if (t.tagName !== 'A' || t.getAttribute('href') === location.hash) render(); break;
      case 'no-moves': change((data) => { data.settings.noMoves = d.value === '1'; }); toast(d.value === '1' ? '已標記本學期沒有調課' : '已取消標記'); break;
      case 'sem-save': {
        const startDate = val('sem-start'); const endDate = val('sem-end');
        if (!startDate || !endDate || startDate > endDate) { toast('請填開學日與休業式，開學日要早於休業式'); return; }
        change((data) => { data.semester = { ...data.semester, startDate, endDate }; fillVersionDates(data); }); toast('已儲存學期日期'); break;
      }
      case 'ics-apply': applyIcs(); break;
      case 'ics-all': {
        syncIcsSemester();   // 先照對話框裡的學期起訖重新判讀，全選的才是畫面上這一批
        app.ui.impIcsAccept = d.value ? [...new Set((app.ui.imp.ics?.reviewItems ?? []).map((i) => i.source))] : [];
        render(); break;
      }
      case 'tt-apply': applyTimetable(); break;
      case 'mv-apply': applyMoves(); break;
      case 'roster-all': app.ui.impRoster = d.value ? rosterFileCandidates(app.data, app.ui.imp.roster).groups.map((g) => g.key) : []; render(); break;
      case 'roster-apply': applyRoster(); break;
      case 'folder-all': app.ui.impFolder = d.value ? app.ui.imp.folder.items.filter((i) => i.kind).map((i) => i.id) : []; render(); break;
      case 'folder-start': await startFolder(); break;
      case 'changes-dashboard': closeImport(); location.hash = '#/dashboard'; break;
      case 'import-next': if (app.ui.imp.next) await nextImport(app.ui.imp.next); break;
      case 'backup-apply': {
        const b = app.ui.imp.backup;
        const restored = normalizeData(b.data);   // 先確認讀得進來，再備份、清畫面
        if (!(await backupBeforeReplace())) break;
        app.ui = resetUi(app.ui);   // 換整份資料：清掉舊資料的預覽、表單、草稿與日期
        change(() => { app.data = restored; }, { rerender: location.hash === '#/overview' });
        location.hash = '#/overview'; toast('已還原備份'); break;
      }
      default: break;
    }
  } catch (err) {
    console.error(err);
    toast(`發生錯誤：${err.message}`);
  }
});

// 點浮層以外的地方就收起。只拿掉浮層、不重畫：重畫會把正要打開的選單換掉
document.addEventListener('click', (e) => {
  if (!e.target.isConnected) return;
  if (app.ui.scopePop && !e.target.closest('.scope-wrap')) {
    app.ui.scopePop = false;
    document.querySelector('.scope-wrap .scope-pop')?.remove();
    document.getElementById('scope-btn')?.setAttribute('aria-expanded', 'false');
  }
  if (app.ui.folderPop && !e.target.closest('.save-wrap')) {
    app.ui.folderPop = false;
    document.querySelector('.folder-pop')?.remove();
    document.getElementById('save-status')?.setAttribute('aria-expanded', 'false');
  }
});

// 對話框打開時，Tab／Shift+Tab 只在對話框裡循環
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey) return;
  const dlg = modalDialog();
  if (!dlg) return;
  const to = tabTarget(focusablesIn(dlg), document.activeElement, e.shiftKey, (x) => dlg.contains(x));
  if (to) { e.preventDefault(); to.focus(); }
});

// 整列可點的表格（課表版本）：鍵盤 Enter／空白鍵等同點擊
document.addEventListener('keydown', (e) => {
  if ((e.key !== 'Enter' && e.key !== ' ') || !e.target.matches?.('tr[data-action]')) return;
  e.preventDefault(); e.target.click();
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (app.ui.rollMenu || app.ui.rollAnchor) { app.ui.rollMenu = null; app.ui.rollAnchor = null; render(); return; }
  if (app.ui.folderAsk) closeFolderAsk();
  else if (app.ui.folderPop) { app.ui.folderPop = false; render(); document.getElementById('save-status')?.focus(); }
  else if (Object.values(app.ui.imp ?? {}).some(Boolean)) closeImport();
  else if (app.ui.calForm) { app.ui.calForm = null; render(); }
  else if (app.ui.dedDel) { app.ui.dedDel = ''; render(); }
  else if (app.ui.scopeDraft) closeScope();
  else if (app.ui.scopePop) { app.ui.scopePop = false; render(); document.getElementById('scope-btn')?.focus(); }
  else if (app.ui.pick) { app.ui.pick = null; render(); }
  else if (app.ui.stepMenu) { app.ui.stepMenu = false; render(); }
});

/**
 * 請假貼上預覽：跨班找學生（班級前綴、姓名、學號），只寫座號時指目前的班。
 * 科目依該生所在班當天的實際課表。
 */
function refreshLeavePreview() {
  const c = cls();
  const result = c ? compute(app.data, c, app.rev) : null;
  if (!app.ui.leaveText?.trim() || !result || result.error) { app.ui.leavePreview = null; return; }
  const withRoster = app.data.classes.filter((x) => x.students?.length);
  const classes = withRoster.map((x) => ({ id: x.id, name: x.name, classKey: x.classKey, students: x.students, trackedIds: new Set(trackedStudents(x).map((s) => s.id)) }));
  const slotsOf = (date, k) => {
    const r = !k || k.id === c.id ? result : compute(app.data, app.data.classes.find((x) => x.id === k.id), app.rev);
    return r?.schedule ? daySlots(r.schedule, date) : [];
  };
  app.ui.leavePreview = parseLeavePaste(app.ui.leaveText, {
    resolve: makeResolver(classes, c.id), absences: withRoster.flatMap((x) => x.absences ?? []), semester: app.data.semester, slotsOf,
  });
  app.ui.leavePreview.multi = trackedClasses(app.data).length > 1 || app.ui.leavePreview.classes > 1 || app.ui.leavePreview.untracked > 0;
}

// ---------- 週課表補登（app/roll.js、app/views/roll.js） ----------
const rollBrushCode = () => app.ui.rollBrush ?? '曠';
/** 補登用的目前班級資料：計算結果、這一週的課表、底稿與補登 */
function rollCtx() {
  const c = cls();
  const result = c ? compute(app.data, c, app.rev) : null;
  if (!c || !result || result.error || !result.schedule) return null;
  const view = classView(app.data, c);
  return { c, view, result, wk: weekModel(app, view, result), base: baseCodes(attendanceState(app.data, c), c), overlay: overlayOf(c) };
}
const rollStudents = (c) => [...trackedStudents(c)].sort((a, b) => (a.seat ?? 999) - (b.seat ?? 999));
function rollCommit(plan, msg = '') {
  const c = cls();
  if (!plan.length) { toast('這些格子本來就是這樣，沒有要改的'); return 0; }
  const reason = document.getElementById('roll-reason')?.value.trim() ?? app.ui.rollReason ?? '';
  const evs = toEvents(plan, { newId: () => uid('re'), batch: uid('rb'), reason });
  change(() => { c.rollEdits = [...(c.rollEdits ?? []), ...evs]; });
  toast(msg || `已補登 ${plan.length} 格（Ctrl+Z 可復原）`);
  return plan.length;
}
function rollUndo() {
  const c = cls();
  const { events, undone } = undoLast(c?.rollEdits);
  if (!undone) { toast('沒有可以復原的補登'); return; }
  change(() => { c.rollEdits = events; });
  toast(`已復原 ${undone} 格`);
}
function rollStepStudent(step) {
  app.ui.rollMenu = null; app.ui.rollAnchor = null;
  const c = cls();
  const list = rollStudents(c);
  if (!list.length) return;
  const i = Math.max(0, list.findIndex((s) => s.id === app.ui.rollSid));
  app.ui.rollSid = list[(i + step + list.length) % list.length].id;
  render();
}
function rollStepWeek(step) {
  app.ui.rollMenu = null; app.ui.rollAnchor = null;
  const ctx = rollCtx();
  if (!ctx) return;
  app.ui.rollDate = addDays(ctx.wk.monday, step);
  render();
}
/** 多選模式（觸控用）：第一下記起點，第二下框出矩形；之後和拖曳框選一樣（選類別或套用目前筆刷） */
function rollMultiTap(cell, el) {
  const ctx = rollCtx();
  if (!ctx) return;
  const a = app.ui.rollAnchor;
  if (!a || a.studentId !== cell.studentId || !ctx.wk.days.includes(a.date)) { app.ui.rollAnchor = cell; app.ui.rollMenu = null; render(); return; }
  const cells = rectCells(a, cell, ctx.wk.days, ctx.wk.rows, ctx.wk.usable);
  app.ui.rollAnchor = null;
  if (!cells.length) { toast('這個範圍沒有可以補登的課'); render(); return; }
  if (rollMenuTool()) rollOpenMenu(cells, el);
  else rollApplyCells(cells, app.ui.rollBrush ?? '曠');
}
/** 點日期標題＝這天第 1～7 節；點節次標題＝這一週的這一節（只刷有課、沒放假的格子） */
function rollBulk(kind, v, el) {
  const ctx = rollCtx();
  if (!ctx) return;
  const sid = app.ui.rollSid ?? rollStudents(ctx.c)[0]?.id;
  const cells = (kind === 'day' ? [1, 2, 3, 4, 5, 6, 7].map((p) => [v, p]) : ctx.wk.days.map((d) => [d, Number(v)]))
    .filter(([d, p]) => ctx.wk.usable(d, p)).map(([date, period]) => ({ studentId: sid, date, period }));
  if (!cells.length) { toast('這裡沒有可以補登的課'); return; }
  if (rollMenuTool() && el) { rollOpenMenu(cells, el); return; }
  rollApplyCells(cells, app.ui.rollBrush ?? '曠');
}
/** 一批格子套用一個假別。全部都已經是這個假別才當成「擦掉」 */
function rollApplyCells(cells, code) {
  const ctx = rollCtx();
  if (!ctx || !cells.length) return;
  const brush = code;
  const keyOf = (x) => cellKey(x.studentId, x.date, x.period);
  const allSame = cells.every((x) => sameCode(effectiveCode(ctx.overlay, ctx.base, keyOf(x)), brush));
  rollCommit(planBrush(cells, brush, ctx.overlay, ctx.base, allSame ? 'erase' : 'paint'));
}
const rollMenuTool = () => app.ui.rollTool !== 'brush' && app.ui.rollMode !== 'period';
/** 在格子（或標題）旁開類別選單；座標相對 .roll-main */
function rollOpenMenu(cells, el) {
  const main = document.querySelector('.roll-main');
  if (!main || !cells.length) return;
  const m = main.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const W = 336, H = 270;
  const x = Math.max(0, Math.min(r.left - m.left, m.width - W));
  const below = r.bottom + H < innerHeight;
  app.ui.rollMenu = { cells, x, y: below ? r.bottom - m.top + 4 : Math.max(0, r.top - m.top - H - 4) };
  render();
}
function rollApplySeats() {
  const ctx = rollCtx();
  const slot = app.ui.rollSlot;
  if (!ctx || !slot) return;
  const input = document.getElementById('roll-seats');
  const parsed = parseSeats(input?.value);
  if (parsed.error) { toast(parsed.error); return; }
  if (!parsed.seats.length) { toast('請輸入座號，例如 3 12 25'); return; }
  const [date, p] = slot.split('#');
  const list = rollStudents(ctx.c);
  const missing = parsed.seats.filter((n) => !list.some((s) => Number(s.seat) === n));
  const cells = parsed.seats.map((n) => list.find((s) => Number(s.seat) === n)).filter(Boolean).map((s) => ({ studentId: s.id, date, period: Number(p) }));
  if (!cells.length) { toast(`找不到座號 ${missing.join('、')}`); return; }
  const n = rollCommit(planBrush(cells, rollBrushCode(), ctx.overlay, ctx.base, 'paint'), missing.length ? `已套用，座號 ${missing.join('、')} 不在檢核名單裡，略過` : '');
  if (n || !missing.length) { const el = document.getElementById('roll-seats'); if (el) { el.value = ''; el.focus(); } }
}
function rollCopy(weeks) {
  const ctx = rollCtx();
  if (!ctx) return;
  const sid = app.ui.rollSid ?? rollStudents(ctx.c)[0]?.id;
  const plan = [];
  let skipped = 0;
  for (let w = 1; w <= weeks; w++) {
    const r = planCopyWeek(ctx.overlay, sid, ctx.wk.days, 7 * w, addDays, (date, p) => rollUsable(ctx, date, p), ctx.base);
    plan.push(...r.plan); skipped += r.skipped;
  }
  if (!plan.length) { toast(skipped ? '下週沒有對得上的課（放假或課表不同），沒有複製' : '這週沒有補登可以複製（先在這週標出缺）'); return; }
  rollCommit(plan, `已複製 ${plan.length} 格到之後 ${weeks} 週${skipped ? `，${skipped} 格沒有課略過` : ''}`);
}
/** 長期請假：複製到指定日期為止（超過休業式以休業式為準） */
function rollCopyUntil() {
  const ctx = rollCtx();
  if (!ctx) return;
  const sid = app.ui.rollSid ?? rollStudents(ctx.c)[0]?.id;
  let until = val('roll-until');
  if (!until) { toast('請先選要複製到哪一天'); return; }
  if (app.data.semester.endDate && until > app.data.semester.endDate) until = app.data.semester.endDate;
  if (until < addDays(ctx.wk.monday, 7)) { toast('請選下一週以後的日期'); return; }
  const r = planCopyUntil(ctx.overlay, sid, ctx.wk.days, until, addDays, (date, p) => rollUsable(ctx, date, p), ctx.base);
  if (!r.plan.length) { toast(r.skipped ? '到那天為止沒有對得上的課（放假或課表不同），沒有複製' : '沒有可以複製的：這週沒有補登，或之後已經是一樣的內容'); return; }
  rollCommit(r.plan, `已複製 ${r.plan.length} 格到 ${fmtDate(until, false)} 為止${r.skipped ? `，${r.skipped} 格沒有課略過` : ''}`);
}
/** 任一天（不限這一週）這一節有課、沒放假嗎 */
function rollUsable(ctx, date, p) {
  const m = weekModel({ ...app, ui: { ...app.ui, rollDate: date } }, ctx.view, ctx.result);
  return m.usable(date, p);
}
function rollExport() {
  const ctx = rollCtx();
  if (!ctx) return;
  const rows = fullDiff(app, ctx.view, ctx.result);
  if (!rows.length) { toast('目前沒有和底稿不同的格子'); return; }
  const bytes = new TextEncoder().encode(diffCsv(rows));
  downloadFile({ bytes, mime: 'text/csv;charset=utf-8', fileName: `補登差異清單_${fileNamePart(ctx.c.name)}_${todayIso().replace(/-/g, '')}.csv` });
}

// 拖曳刷格（滑鼠與觸控筆）：一次拖曳＝一批，放開時才寫入並重繪；觸控改用點選（拖曳要留給捲動）
let stroke = null;
let hoverCell = null;   // 滑鼠停著的補登格（停著按 1～9 直接套用）
root.addEventListener('mouseover', (e) => { const b = e.target.closest?.('[data-action="roll-cell"]'); hoverCell = b && !b.disabled ? rollCellOf(b) : null; });
const rollCellOf = (el) => ({ studentId: el.dataset.sid, date: el.dataset.date, period: Number(el.dataset.period) });
root.addEventListener('pointerdown', (e) => {
  const b = e.target.closest?.('[data-action="roll-cell"]');
  if (!b || b.disabled || e.pointerType === 'touch' || e.button !== 0) return;
  const ctx = rollCtx();
  if (!ctx) return;
  const brush = rollBrushCode();
  const cell = rollCellOf(b);
  const key = cellKey(cell.studentId, cell.date, cell.period);
  stroke = { ctx, brush, mode: strokeMode(key, brush, ctx.overlay, ctx.base), cells: new Map([[key, cell]]) };
  b.classList.add('stroke');
});
root.addEventListener('pointermove', (e) => {
  if (!stroke) return;
  const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-action="roll-cell"]');
  if (!el || el.disabled) return;
  const cell = rollCellOf(el);
  const key = cellKey(cell.studentId, cell.date, cell.period);
  if (stroke.cells.has(key)) return;
  stroke.cells.set(key, cell);
  stroke.last = el;
  el.classList.add('stroke');
});
const endStroke = (commit) => {
  if (!stroke) return;
  const s = stroke;
  stroke = null;
  document.querySelectorAll('.stroke').forEach((x) => x.classList.remove('stroke'));
  // 只有一格＝一般點擊，交給 click 處理（鍵盤的 Enter、空白鍵也走同一條）
  if (commit && s.cells.size > 1) {
    if (rollMenuTool()) rollOpenMenu([...s.cells.values()], s.last ?? document.querySelector('.rc.stroke') ?? root);
    else rollCommit(planBrush([...s.cells.values()], s.brush, s.ctx.overlay, s.ctx.base, s.mode));
  }
};
document.addEventListener('pointerup', () => endStroke(true));
document.addEventListener('pointercancel', () => endStroke(false));

document.addEventListener('click', (e) => {
  if (!app.ui.rollMenu || !e.target.isConnected || e.target.closest('.roll-menu, [data-action="roll-cell"], [data-action="roll-day"], [data-action="roll-row"]')) return;
  app.ui.rollMenu = null; render();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'gcal-url') { e.preventDefault(); document.querySelector('[data-action="gcal-go"]')?.click(); }
});

// 課表頁 Ctrl+Z：輸入欄打到一半的內容留給瀏覽器自己復原
document.addEventListener('keydown', (e) => {
  if (parseRoute().name !== 'timetable' || e.altKey || e.shiftKey || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return;
  const t = e.target;
  if ((['INPUT', 'TEXTAREA'].includes(t.tagName) && t.value !== t.defaultValue) || modalDialog()) return;
  e.preventDefault(); ttUndo();
});

// 補登頁的鍵盤：↑↓ 換學生、←→ 換週、1～8 選筆刷、Ctrl+Z 復原；座號欄 Enter 套用
document.addEventListener('keydown', (e) => {
  if (parseRoute().name !== 'roll' || e.altKey) return;
  const t = e.target;
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable;
  if (e.key === 'Enter' && t.id === 'roll-seats') { e.preventDefault(); rollApplySeats(); return; }
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
    if (typing && t.value) return;   // 文字欄有內容時，Ctrl+Z 留給輸入欄自己的復原
    e.preventDefault(); rollUndo(); return;
  }
  if (typing || e.ctrlKey || e.metaKey || modalDialog()) return;
  const brushes = BRUSHES.map((b) => b.code);
  if (/^[1-9]$/.test(e.key) && brushes[Number(e.key) - 1]) {
    const code = brushes[Number(e.key) - 1];
    if (rollMenuTool()) {
      // 選單開著＝套用到選取的格子；沒開＝套用到滑鼠停著的那一格（不必移動滑鼠）
      const m = app.ui.rollMenu;
      const cells = m ? m.cells : hoverCell ? [hoverCell] : [];
      if (cells.length) { app.ui.rollMenu = null; rollApplyCells(cells, code); }
    } else { app.ui.rollBrush = code; render(); }
    return;
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); rollStepWeek(e.key === 'ArrowLeft' ? -7 : 7); return; }
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && app.ui.rollMode !== 'period') { e.preventDefault(); rollStepStudent(e.key === 'ArrowUp' ? -1 : 1); }
});

/** 關閉挑選 0 學分檢核對象＝放棄草稿 */
function closeScope() {
  app.ui.scopeDraft = null; app.ui.scopeQuery = '';
  render();
}

/** 關閉匯入預覽對話框＝放棄（不改動資料） */
function closeImport() {
  const next = app.ui.imp?.next;
  app.ui.imp = {}; app.ui.impTtClasses = null; app.ui.impTtFrom = ''; app.ui.impMvConfirm = []; app.ui.impMvRestore = []; app.ui.impIcsAccept = []; app.ui.impIcsDrop = [];
  if (next) { const names = []; for (let n = next; n; n = n.next) names.push(KIND_NAME[n.kind]); toast(`已取消；${names.join('、')}也沒有匯入${finishImportBatch()}`); }
  else finishImportBatch();   // 前一種已套用、這一種取消：照樣列出新增的
  render();
}

// 貼上即預覽（DESIGN.md §4）：內容一變就重算預覽，不需要「預覽」按鈕
let previewTimer = null;
root.addEventListener('input', (e) => {
  const t = e.target;
  const a = t.dataset?.action;
  if (a === 'roll-until') { app.ui.rollUntil = t.value; return; }
  if (a === 'mv-field') { keepMoveField(t); return; }
  if (a === 'mv-filter') {
    if (t.type !== 'search') return;   // 下拉與日期在 change 處理
    app.ui.mvf = { ...app.ui.mvf, subj: t.value };
    clearTimeout(previewTimer);
    previewTimer = setTimeout(render, 250);
    return;
  }
  if (a === 'cls-search') {
    app.ui.clsQuery = t.value;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(render, 200);
    return;
  }
  if (a === 'dash-search') {
    app.ui.dashQuery = t.value;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(render, 200);
    return;
  }
  if (a === 'scope-search') {
    app.ui.scopeQuery = t.value;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => { if (app.ui.scopeDraft) render(); }, 200);
    return;
  }
  if (a !== 'paste-roster' && a !== 'leave-paste') return;
  if (a === 'paste-roster') { app.ui.pasteText = t.value; app.ui.pasteFor = app.data.currentClassId; } else app.ui.leaveText = t.value;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    const c = cls();
    if (!c) return;
    if (a === 'paste-roster') {
      if (!app.ui.pasteText.trim()) app.ui.pastePreview = null;
      else { let rows = parseRoster(app.ui.pasteText); if (app.data.settings.autoSeat) rows = fillSeats(c.students, rows); app.ui.pastePreview = rows; }
    } else {
      refreshLeavePreview();
    }
    render();
  }, 250);
});

root.addEventListener('change', async (e) => {
  const t = e.target;
  const a = t.dataset?.action;
  if (!a) return;
  const d = t.dataset;
  const c = cls();
  try {
    switch (a) {
      case 'ui-check': app.ui[d.key] = t.checked; render(); break;
      case 'mv-field': keepMoveField(t); break;
      case 'mv-filter': if (t.type !== 'search') { app.ui.mvf = { ...app.ui.mvf, [d.key]: t.value }; app.ui.moveAt = null; render(); } break;
      case 'cal-filter': app.ui[d.key] = t.value; render(); break;
      case 'cal-field': {
        // 只換試算那一塊：整頁重畫會打斷日期輸入
        if (!app.ui.calForm) break;
        // 切換類別或「分年級」會改版面，整個重畫
        if (t.id === 'cal-type' || t.name === 'cal-bygrade') { app.ui.calForm.values = readCalForm(); render(); break; }
        refreshCalPreview(c);
        break;
      }
      case 'ics-carry': {
        const drop = new Set(app.ui.impIcsDrop ?? []); if (t.checked) drop.delete(d.key); else drop.add(d.key); app.ui.impIcsDrop = [...drop];
        syncIcsSemester();
        render(); break;
      }
      // 日期還在輸入中就重畫會打斷：離開欄位後才更新預覽（稍等一下，讓同時按下的按鈕先生效）
      case 'ics-sem': t.addEventListener('blur', () => setTimeout(() => { if (syncIcsSemester()) render(); }, 250), { once: true }); break;
      case 'slip-mode': app.ui.slipMode = t.value; render(); break;
      case 'report-mode': app.ui.reportMode = t.value; render(); break;
      case 'scope-stu': draftToggleStudent(app.ui.scopeDraft, d.key, d.id, t.checked); render(); break;
      case 'scope-filter': if (d.key === 'grade') app.ui.scopeGrade = t.value; else app.ui.scopeOnlySel = t.value === '1'; render(); break;
      case 'pick-format': app.ui[d.key] = t.checked; render(); break;
      case 'pick-sec': change((data) => {
        const on = new Set(customSections(data));
        if (t.checked) on.add(d.key); else on.delete(d.key);
        data.settings.reportSections = REPORT_SECTIONS.map((x) => x.key).filter((k) => on.has(k));
      }); break;
      case 'cal-pick': { const set = new Set(app.ui.calPicked ?? []); if (t.checked) set.add(d.key); else set.delete(d.key); app.ui.calPicked = [...set]; app.ui.armed = ''; render(); break; }
      case 'cal-pick-type': if (t.value) { app.ui.calPicked = shownPendingKeys(t.value); app.ui.armed = ''; render(); } break;
      case 'roll-pick': app.ui.rollSid = t.value; app.ui.rollAnchor = null; render(); break;
      case 'ui-input': app.ui[d.key] = t.value; if (d.key === 'ttDate') app.ui.ttSel = ''; render(); break;
      case 'dash-class': if (t.value) location.hash = `#/dashboard/class/${encodeURIComponent(t.value)}`; break;
      case 'range-class': if (!t.value) break; app.ui.cross = false; app.ui.range = null; app.data.currentClassId = t.value; if (app.ui.leaveText?.trim()) refreshLeavePreview(); render(); break;
      case 'class-switch': {
        app.ui.range = null;
        app.ui.ttVersion = ''; app.ui.ttSel = ''; app.ui.selAbs = '';
        if (t.value === '__all__') { app.ui.cross = true; location.hash = '#/overview'; render(); break; }
        app.ui.cross = false;
        if (t.value.startsWith('school:')) {
          // 全校課表裡還沒有班級資料的班：建立一筆「不檢核」的班級資料，用來看課表
          change((data) => { data.currentClassId = ensureClassRecord(data, t.value.slice(7)).id; }, { rerender: false });
          if (!['timetable', 'calendar', 'moves'].includes(parseRoute().name)) location.hash = '#/timetable';
          render(); break;
        }
        app.data.currentClassId = t.value;
        if (app.ui.leaveText?.trim()) refreshLeavePreview();
        if (parseRoute().name === 'dashboard') location.hash = `#/dashboard/class/${encodeURIComponent(t.value)}`;
        if (['student', 'subject'].includes(parseRoute().name)) location.hash = '#/overview'; else render(); break;
      }
      case 'track-student': change(() => { setTracked(d.cls ? app.data.classes.find((x) => x.id === d.cls) ?? c : c, d.id, t.checked); }); break;
      case 'ver-field': ttChange('版本名稱或日期', () => { const s = sch(c); s.timetableVersions = s.timetableVersions.map((v) => (v.id === d.id ? { ...v, [d.key]: t.value, ...(d.key === 'endDate' ? { endsAtSemesterEnd: t.value >= app.data.semester.endDate } : {}) } : v)); }); break;
      case 'ver-parity': {
        const s = sch(c);
        const v = s.timetableVersions.find((x) => x.id === app.ui.ttVersion) ?? versionsByDate(s.timetableVersions)[0];
        const [wd, p] = app.ui.ttVCell.split('#');
        ttChange('單雙週設定', () => {
          const cells = structuredClone(v.cells ?? {}); cells[wd] = cells[wd] ?? {};
          const cur = cells[wd][p];
          if (t.checked) cells[wd][p] = { odd: cur?.subject ? { subject: cur.subject, teacher: cur.teacher } : cur?.odd, even: cur?.even ?? (cur?.subject ? { subject: cur.subject, teacher: cur.teacher } : undefined) };
          else { const x = cur?.odd ?? cur?.even; if (x) cells[wd][p] = x; else delete cells[wd][p]; }
          s.timetableVersions = s.timetableVersions.map((x) => (x.id === v.id ? { ...x, cells } : x));
        }); break;
      }
      case 'rule': change((data) => {
        const list = new Set(data.settings.modeRules[d.mode]);
        if (t.checked) list.add(d.type); else list.delete(d.type);
        data.settings.modeRules = { ...data.settings.modeRules, [d.mode]: [...list] };
      }); break;
      case 'sem': change((data) => { data.semester = { ...data.semester, [d.key]: t.value }; fillVersionDates(data); }); break;
      case 'set':
        if (d.key === 'officialMode') app.ui.slipMode = app.ui.reportMode = undefined;   // 報告、預警單與儀表板跟著回到正式算法
        change((data) => { data.settings[d.key] = t.value; }); break;
      case 'set-check': change((data) => { data.settings[d.key] = t.checked; }); break;
      case 'set-num': change((data) => { const n = parseInt(t.value, 10); data.settings[d.key] = Number.isFinite(n) && n > 0 ? n : null; }); break;
      case 'am-last': change((data) => { data.settings.amLast = Number(t.value); }); break;
      case 'near': { const [n, den] = t.value.split('/').map(Number); change((data) => { data.settings.near = { numerator: n, denominator: den }; }); break; }
      case 'subj-credits': ttChange('學分', () => { c.subjectSettings = { ...c.subjectSettings, [d.subject]: creditsInput(c.subjectSettings[d.subject], t.value) }; }); break;
      case 'subj-credited': ttChange('是否計學分', () => { c.subjectSettings = { ...c.subjectSettings, [d.subject]: { ...(c.subjectSettings[d.subject] ?? {}), credited: t.checked } }; }); break;
      case 'enroll-field': change(() => {
        c.students = c.students.map((s) => {
          if (s.id !== d.student) return s;
          const { [d.key]: _, ...rest } = s;
          return t.value ? { ...rest, [d.key]: t.value } : rest;   // 清空＝拿掉欄位
        });
      }); break;
      case 'class-field': change((data) => {
        c[d.key] = d.key === 'grade' ? (t.value ? Number(t.value) : null) : t.value;
        if (d.key === 'name') {
          // 還沒對到全校課表的班級，改名後重新對應（例如「新班級 1」改成「高一甲班」就帶入該班課表）
          const k = classKeyOf(t.value);
          if (k && k !== c.classKey && !data.school.classes[c.classKey] && !data.classes.some((x) => x !== c && x.classKey === k)) c.classKey = k;
        }
      }); break;
      case 'student-field': change(() => {
        if (d.key === 'name') rememberNameEdit(app.data, c.students.find((s) => s.id === d.id) ?? {}, t.value.trim());
        c.students = c.students.map((s) => (s.id === d.id ? { ...s, [d.key]: d.key === 'seat' ? (t.value ? Number(t.value) : null) : t.value.trim() } : s));
      }); break;
      case 'manual-open': {
        const f = t.files?.[0]; if (!f) return;
        t.value = '';
        if (!(await okToSwitchSource('manual-open'))) return;
        try { app.data = normalizeData(await readDataFile(f)); app.ui = resetUi(app.ui); app.mode = 'manual'; app.manualDirty = 0; app.rev++; location.hash = '#/overview'; render(); }
        catch (err) { toast(err.message); } break;
      }
      case 'import-file': { const files = [...(t.files ?? [])]; t.value = ''; app.ui.folderPop = false; await readImport(d.kind, files); break; }
      case 'ics-accept': {
        const s = new Set(app.ui.impIcsAccept ?? []); if (t.checked) s.add(d.src); else s.delete(d.src); app.ui.impIcsAccept = [...s];
        // 重畫會更新移除筆數；先記住對話框裡改過的學期起訖
        syncIcsSemester();
        render(); break;
      }
      case 'tt-replace': app.ui.impTtReplace = d.value; render(); break;
      case 'import-folder': { const files = [...(t.files ?? [])]; t.value = ''; await readImportFolder(files.map((file) => ({ file, path: file.webkitRelativePath || file.name }))); break; }
      case 'folder-choose': { const s = new Set(app.ui.impFolder ?? []); if (t.checked) s.add(d.key); else s.delete(d.key); app.ui.impFolder = [...s]; render(); break; }
      case 'roster-choose': {
        const s = new Set(app.ui.impRoster ?? defaultRosterChoice(app.data, rosterFileCandidates(app.data, app.ui.imp.roster).groups));
        if (t.checked) s.add(d.key); else s.delete(d.key);
        app.ui.impRoster = [...s]; render(); break;
      }
      // 日期還在輸入中就重畫會打斷（同 ics-sem）：離開欄位後才更新預覽
      case 'tt-from': {
        // 沒有日期的檔：套用鈕原本停用，填了日期就要按得下去（按了先更新預覽，不會直接套用）
        const btn = root.querySelector('[data-action="tt-apply"]');
        if (btn?.disabled && validFrom(t.value)) { btn.disabled = false; btn.textContent = '更新預覽'; }
        t.addEventListener('blur', () => setTimeout(() => { if (syncTtFrom()) render(); }, 250), { once: true });
        break;
      }
      case 'tt-choose': { const tt = app.ui.imp.tt; const s = new Set(app.ui.impTtClasses ?? defaultTimetableChoice(app.data, tt)); if (t.checked) s.add(d.key); else s.delete(d.key); app.ui.impTtClasses = [...s]; render(); break; }
      case 'att-clear': { app.ui.impAttClear = t.checked; reprepareAttendance(); render(); break; }
      case 'att-name': { app.ui.impAttNames = { ...app.ui.impAttNames, [d.key]: t.value }; break; }
      case 'att-name-keep': { app.ui.impAttKeepNames = t.checked; break; }
      case 'att-roster': { const s = new Set(app.ui.impAttRoster ?? []); if (t.checked) s.add(d.key); else s.delete(d.key); app.ui.impAttRoster = [...s]; reprepareAttendance(); render(); break; }
      case 'mv-confirm': { const s = new Set(app.ui.impMvConfirm ?? []); if (t.checked) s.add(d.id); else s.delete(d.id); app.ui.impMvConfirm = [...s]; render(); break; }
      case 'mv-restore': { const s = new Set(app.ui.impMvRestore ?? []); if (t.checked) s.add(d.id); else s.delete(d.id); app.ui.impMvRestore = [...s]; render(); break; }
      default: break;
    }
  } catch (err) {
    console.error(err);
    toast(`發生錯誤：${err.message}`);
  }
});

// ---------- 標記工具 ----------
function removeDate(marks, date) {
  const out = [];
  for (const m of marks) {
    const end = m.endDate ?? m.date;
    if (m.type === 'makeup' || date < m.date || date > end) { out.push(m); continue; }
    if (m.date < date) out.push({ ...m, endDate: addDays(date, -1) === m.date ? undefined : addDays(date, -1) });
    if (date < end) out.push({ ...m, date: addDays(date, 1), endDate: addDays(date, 1) === end ? undefined : end });
  }
  return out.map(({ endDate, ...m }) => (endDate ? { ...m, endDate } : m));
}
function removePeriod(marks, date, p) {
  return marks.flatMap((m) => {
    if (m.date !== date || !m.periods.map(Number).includes(p)) return [m];
    const rest = m.periods.filter((x) => Number(x) !== p);
    return rest.length ? [{ ...m, periods: rest }] : [];
  });
}

// ---------- 匯入 ----------
/** 解析一個檔；檔案已通過 checkFile */
async function parseImport(kind, file) {
  if (kind === 'ics') {
    const names = [...new Set([...app.data.classes.map((c) => c.name), ...Object.values(app.data.school.classes).map((c) => c.className)])];
    const cal = importers.importCalendar(await file.text(), { classNames: names, fallbackSemester: semesterOrNull() });
    cal.fileName = file.name;
    return cal;
  }
  if (kind === 'tt') {
    const tt = await importers.parseTimetableDocx(await file.arrayBuffer(), { semester: semesterOrNull(), fileName: file.name });
    tt.fileName = file.name;
    return tt;
  }
  if (kind === 'mv') {
    const preview = await importers.parseMovesDocx(await file.arrayBuffer(), { semester: semesterOrNull(), classNames: Object.values(app.data.school?.classes ?? {}).map((c) => c.className) });
    return { preview, fileName: file.name };
  }
  if (kind === 'att') return { ...readAttendanceFile(await file.arrayBuffer(), file.name), modified: file.lastModified };
  if (kind === 'roster') {
    const roster = await importers.parseRosterFile(await file.arrayBuffer());
    if (!roster.classes.length && !roster.problems.length) throw new Error(roster.notes[0] ?? '檔案裡找不到學生名單');
    return { ...roster, fileName: file.name };
  }
  const obj = unwrap(await file.text());   // backup
  normalizeData(obj.data);   // 內容不對或版本太新：預覽前就說明
  return { fileName: file.name, savedAt: obj.savedAt, data: obj.data };
}

/** 缺曠預覽裡改了勾選（清舊紀錄、建名單）：重算 */
function reprepareAttendance() {
  const att = app.ui.imp.att;
  att.items = prepareAttendance(app.data, att.items, { clearStale: app.ui.impAttClear, roster: { groups: att.roster.groups, keys: app.ui.impAttRoster } });
}

/** 匯入前記下目前「預警／已達」的狀態，整批（調課單＋缺曠檔）套完後列出新增的 */
function markBeforeImport() {
  app.ui.weekBefore ??= levelSnapshot(app.data, app.rev, app.ui.variant);
}
/** 整批結束：有新變成預警／已達的就開清單對話框；回傳要接在完成訊息後面的字 */
function finishImportBatch() {
  const before = app.ui.weekBefore;
  app.ui.weekBefore = null;
  if (!before) return '';
  const after = levelSnapshot(app.data, app.rev, app.ui.variant);
  if (!after.size) return '';   // 還不能計算（沒有學期、課表）
  const changes = newlyFlagged(before, after);
  if (!changes.list.length) return noChangeText(changes);
  app.ui.imp = { changes };
  return '';
}
/** 排在後面的檔案：接著開它的預覽 */
async function nextImport(next) {
  app.ui.imp = {};
  app.ui.impMvConfirm = []; app.ui.impMvRestore = [];
  await readImport(next.kind, next.files, next.next ?? null);
}
/** 套用完這一步：後面還有就接著讀，沒有就重畫 */
function continueImport(next) {
  if (next) nextImport(next).catch((err) => { console.error(err); toast(`發生錯誤：${err.message}`); });
  render();
}

// ---------- 整個資料夾 ----------
/** 讀整個資料夾：逐檔分辨種類，列出來讓使用者勾 */
async function readImportFolder(list) {
  if (!list.length) return;
  if (!app.data) { toast('請先建立或開啟資料，再匯入資料夾'); return; }
  const mine = { busy: `正在分辨 ${list.length} 個檔案是哪一種…` };
  app.ui.imp = mine;
  render();
  const folder = await scanFolder(list, {
    semester: semesterOrNull(),
    onProgress: async (done, total, path) => {
      if (app.ui.imp !== mine) return;
      mine.busy = `正在分辨第 ${done}／${total} 個檔案：${path}`;
      render();
      await new Promise((ok) => setTimeout(ok));   // 讓畫面先更新，大檔要讀好幾秒
    },
  });
  if (app.ui.imp !== mine) return;   // 期間關掉了，或又選了別的
  app.ui.imp = { folder };
  app.ui.impFolder = defaultFolderChoice(folder.items);
  render();
  document.getElementById('imp-title')?.focus();
}
async function startFolder() {
  const { folder } = app.ui.imp;
  const chain = folderQueue(folder.items.filter((i) => (app.ui.impFolder ?? []).includes(i.id)));
  if (!chain) return;
  app.ui.weekBefore = null;
  await nextImport(chain);
}

/** 讀檔並開預覽對話框。調課單、缺曠檔可以一次多個：讀不了的列出原因，其他照常預覽。next＝套用後接著匯入的檔 */
async function readImport(kind, files, next = null) {
  if (!files.length) return;
  const mine = { error: null, next, kind };   // 同時只開一個預覽對話框
  app.ui.imp = mine;
  const read = [];
  const failed = [];
  if (files.length > 1 && !MULTI_KINDS.has(kind)) mine.error = `${KIND_NAME[kind]}一次只能匯入一個檔案，這次選了 ${files.length} 個。`;
  else for (const file of files) {
    try {
      const bad = await importers.checkFile(kind, file);   // 選錯檔、空檔、太大：給白話訊息，不往下解析
      if (bad) failed.push({ fileName: file.name, message: bad });
      else read.push(await parseImport(kind, file));
    } catch (err) {
      console.error(err);
      failed.push({ fileName: file.name, message: `無法讀取「${file.name}」：${err.message}` });
    }
  }
  if (app.ui.imp !== mine) return;   // 讀檔期間又選了別的檔，或已經換成別份資料
  if (!read.length) { if (failed.length) Object.assign(mine, { error: failed[0].message, failed }); }
  else try {
    if (kind === 'mv') { mine.mv = previewMoves(app.data, read, failed, semesterOrNull()); app.ui.impMvConfirm = []; app.ui.impMvRestore = []; app.ui.impMvDropMissing = false; }
    else if (kind === 'att') { const items = prepareAttendance(app.data, read); mine.att = { items, failed, roster: rosterCandidates(app.data, items) }; app.ui.impAttConflict = false; app.ui.impAttClear = false; app.ui.impAttRoster = []; app.ui.impAttNames = {}; app.ui.impAttKeepNames = false; }
    else mine[kind] = read[0];
    if (kind === 'roster') app.ui.impRoster = null;
    if (kind === 'ics') { app.ui.impIcsAccept = rememberedAccepts(app.data, mine.ics); app.ui.impIcsDrop = []; app.ui.impIcsAllRemoved = false; app.ui.impIcsAllHeld = false; }
    if (kind === 'tt') { app.ui.impTtClasses = null; app.ui.impTtReplace = ''; app.ui.impTtFrom = ''; if (!read[0].classes.length) mine.error = '這個檔案裡找不到高中部的課表。'; }
  } catch (err) {
    console.error(err);
    app.ui.imp = { error: `無法預覽：${err.message}`, next, kind };
  }
  render();
  document.getElementById('imp-title')?.focus();
}

/** 把檔案拖進視窗：分辨種類後走同一個預覽對話框 */
async function dropImport(files) {
  if (!app.data) { toast('請先建立或開啟資料，再把檔案拖進來匯入'); return; }
  if (modalDialog()) { toast('請先關閉目前的視窗，再把檔案拖進來'); return; }
  const list = await Promise.all(files.map(async (f) => ({ name: f.name, kind: await kindOfFile(f) })));
  const plan = planDrop(list);
  if (plan.kind) {
    app.ui.weekBefore = null;
    const of = (k) => files.filter((_, i) => list[i].kind === k);
    await readImport(plan.kind, plan.next ? of(plan.kind) : files, plan.next ? { kind: plan.next, files: of(plan.next) } : null);
    return;
  }
  app.ui.imp = { error: plan.error };
  render();
  document.getElementById('imp-title')?.focus();
}
const DROP_HINT = 'drop-hint';
function showDropHint(on) {
  const el = document.getElementById(DROP_HINT);
  if (!on) { el?.remove(); return; }
  if (el) return;
  const box = document.createElement('div');
  box.id = DROP_HINT; box.className = 'dialog-back no-print'; box.setAttribute('aria-hidden', 'true');
  box.style.pointerEvents = 'none';   // 不擋住底下的 dragover／drop
  box.innerHTML = String(html`<section class="dialog"><header><h2>放開滑鼠就匯入</h2><span class="small muted">調課單、缺曠 .xls 可以一次放多個，也可以兩種一起放；課表、行事曆、備份檔一次一個。會先出預覽，按套用前不改動資料。</span></header></section>`);
  document.body.appendChild(box);
}
// 一律擋下瀏覽器的預設動作：否則檔案沒對準就會直接開啟檔案、離開本頁，還沒存檔的修改會不見
const draggingFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
window.addEventListener('dragover', (e) => {
  if (!draggingFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  if (app.data && !modalDialog()) showDropHint(true);
});
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) showDropHint(false); });
window.addEventListener('drop', (e) => {
  showDropHint(false);
  if (!draggingFiles(e)) return;
  e.preventDefault();
  const fail = (err) => { console.error(err); toast(`發生錯誤：${err.message}`); };
  // 拖進來的是資料夾：items 只在事件當下讀得到，要先取出來
  const entries = [...(e.dataTransfer.items ?? [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (entries.some((x) => x.isDirectory)) {
    if (!app.data || modalDialog()) { toast(app.data ? '請先關閉目前的視窗，再把資料夾拖進來' : '請先建立或開啟資料，再把資料夾拖進來匯入'); return; }
    filesFromEntries(entries).then(readImportFolder).catch(fail);
    return;
  }
  const files = [...e.dataTransfer.files];
  if (files.length) dropImport(files).catch(fail);
});
const semesterOrNull = () => (app.data.semester.startDate && app.data.semester.endDate ? { startDate: app.data.semester.startDate, endDate: app.data.semester.endDate } : undefined);

/** 對話框裡改了學期起訖：用新的起訖重新判讀整份行事曆，標記才會是新學期的。有改變回傳 true */
function syncIcsSemester() {
  const old = app.ui.imp?.ics;
  const cal = calendarForSemester(old, val('ics-start'), val('ics-end'));
  if (!old || cal === old) return false;
  const before = new Set((old.reviewItems ?? []).map((i) => i.source));
  // 已勾選的照舊；新出現的待確認項目，目前採用中的先勾好
  const now = new Set((cal.reviewItems ?? []).map((i) => i.source));
  app.ui.impIcsAccept = [...new Set([...(app.ui.impIcsAccept ?? []).filter((s) => now.has(s)), ...rememberedAccepts(app.data, cal).filter((s) => !before.has(s))])];
  app.ui.imp.ics = cal;
  return true;
}

function applyIcs() {
  const { next } = app.ui.imp;
  syncIcsSemester();
  const cal = app.ui.imp.ics;
  const startDate = val('ics-start') || cal.semester?.startDate;
  const endDate = val('ics-end') || cal.semester?.endDate;
  const acceptedSources = app.ui.impIcsAccept ?? [];
  const { removed } = calendarImportChanges(app.data, cal, { acceptedSources });
  change((data) => { applyCalendarImport(data, cal, { acceptedSources, startDate, endDate, fileName: cal.fileName ?? '', dropMovedActual: app.ui.impIcsDrop ?? [] }); }, { rerender: false });
  app.ui.imp = {};
  toast(`已套用行事曆（全校一份，依年級、班級套到各班）${removed.length ? `；移除原有標記 ${removed.length} 筆` : ''}`);
  continueImport(next);
}

/** 生效日要落在學期內（學期還沒設定時只擋明顯打錯的年份），否則當作沒填 */
function validFrom(from) {
  if (!from) return '';
  const sem = semesterOrNull();
  return (sem ? from >= sem.startDate && from <= sem.endDate : from >= '2000-01-01') ? from : '';
}

/** 預覽裡填的生效日。換了日期，取代／保留要重新選。有改變回傳 true */
function syncTtFrom() {
  const el = document.getElementById('tt-from');
  // 欄位預填這份課表的發布日：沒動過不算改
  if (!app.ui.imp?.tt || !el || el.value === (app.ui.impTtFrom || timetablePublishDate(app.ui.imp.tt, semesterOrNull()) || '')) return false;
  app.ui.impTtFrom = el.value;
  app.ui.impTtReplace = '';
  return true;
}

function applyTimetable() {
  // 填完日期直接按套用：先照新日期重畫預覽，讓使用者看過結果
  if (syncTtFrom()) { render(); return; }
  const { tt, next } = app.ui.imp;
  const chosen = app.ui.impTtClasses ?? defaultTimetableChoice(app.data, tt);
  const labelOf = (v) => v.label || (v.startsFromRemark ? `${fmtDate(v.startDate, false)} 起課表` : '課表');
  let out;
  change((data) => { out = applyTimetableImport(data, tt, chosen, { semester: semesterOrNull(), labelOf, replaceSameDate: app.ui.impTtReplace === 'replace', from: validFrom(app.ui.impTtFrom) }); }, { rerender: false });
  app.ui.imp = {}; app.ui.impTtFrom = '';
  toast(`課表已匯入：讀到 ${out.stored} 班、新增 ${out.versions} 個版本${out.unchanged ? `（${out.unchanged} 班已經匯入過，沒有重複新增）` : ''}${out.added ? `，新增檢核班級 ${out.added} 個` : ''}${out.replaced ? `；${out.replaced} 班的舊版本已取代` : ''}${out.moved ? `；${out.moved} 班原有版本的日期改到較晚` : ''}`);
  continueImport(next);
}
function applyRoster() {
  const { roster, next } = app.ui.imp;
  const { groups } = rosterFileCandidates(app.data, roster);
  const keys = app.ui.impRoster ?? defaultRosterChoice(app.data, groups);
  let n = 0;
  change((data) => { n = addRoster(data, groups, keys); }, { rerender: false });
  app.ui.imp = {};
  toast(`名單加入 ${n} 位學生${roster.problems.length ? `；注意：有 ${roster.problems.length} 列讀不準、沒有匯入` : ''}`);
  continueImport(next);
}

function applyMoves() {
  const { mv, next } = app.ui.imp;
  markBeforeImport();
  let n;
  change((data) => { n = applyMovesBatch(data, mv, app.ui.impMvConfirm ?? [], app.ui.impMvRestore ?? [], { dropMissing: !!app.ui.impMvDropMissing }); }, { rerender: false });
  app.ui.imp = {};
  const leftover = [...new Set(mv.files.flatMap((f) => f.preview.sheets.map((s) => s.classKey)))].reduce((k, ck) => k + leftoverMovesOf(app.data, ck).length, 0);
  toast(`${mv.failed.length ? `注意：${mv.failed.length} 個檔案讀不了，沒有匯入。` : ''}${mv.unmatched.length ? `注意：${mv.unmatched.length} 張調課單對不到課表，沒有套用。` : ''}已套用 ${n.applied} 筆調課${n.pending ? `；${n.pending} 筆簡稱不符或有刪除線，存成「待確認」，確認前不套用` : ''}${n.cleaned ? `；清掉先前記錯班或重複的 ${n.cleaned} 筆` : ''}${n.dropped ? `；刪除更正單上已沒有的 ${n.dropped} 筆` : ''}${leftover ? `；注意：${leftover} 節同節多課可能是舊調課沒作廢，請到「調課單」確認` : ''}${n.skippedDeleted ? `；${n.skippedDeleted} 筆先前刪除過，沒有加回` : ''}${next ? '' : finishImportBatch()}`);
  continueImport(next);
}

function applyAttendance() {
  const { next, att: { items, failed, roster } } = app.ui.imp;
  markBeforeImport();
  const live = items.filter((x) => !x.skip);
  const left = failed.length + items.length - live.length;
  let out;
  let joined = 0;
  const keep = app.ui.impAttKeepNames ? items.filter((x) => !x.skip).flatMap((x) => x.summary.nameDiffers) : [];
  change((data) => {
    joined = addRoster(data, roster?.groups, app.ui.impAttRoster ?? [], app.ui.impAttNames);
    out = applyAttendanceBatch(data, items);
    for (const x of keep) rememberName(data, x.fixKey, x.file, x.roster);
  }, { rerender: false });
  app.ui.imp = {}; app.ui.attSel = null;
  const kept = live.length === 1 ? live[0].summary.plan.reduce((n, p) => n + p.kept, 0) : 0;
  const cleared = live.reduce((n, x) => n + x.summary.plan.reduce((m, p) => m + p.cleared, 0), 0);
  const added = live.reduce((n, x) => n + x.summary.plan.reduce((m, p) => m + p.added, 0), 0);
  // 清掉的範圍外紀錄也算在取代、移除裡，訊息分開講才不會重複
  const inRange = out.replaced - cleared;
  const gone = out.removed - cleared;
  toast(`${left ? `注意：${left} 個檔案沒有匯入。` : ''}${live.length === 1 ? `已匯入缺曠：對到名單 ${live[0].summary.matched} 人` : `已匯入 ${out.files} 個缺曠檔`}；新增 ${added} 筆${inRange ? `，同日期範圍的舊紀錄 ${inRange} 筆改用新檔${gone ? `（其中 ${gone} 筆新檔沒有、已移除）` : ''}` : ''}${kept ? `，之前的 ${kept} 筆保留` : ''}${cleared ? `；依勾選清掉範圍外舊紀錄 ${cleared} 筆` : ''}${live.every((x) => x.analysis.verification.ok) ? '' : '；驗算不一致，相關學生標「待驗算」'}${joined ? `；名單加入 ${joined} 人（全勤學生不在缺曠檔裡，請到「班級與學生」補齊）` : ''}${next ? '' : finishImportBatch()}`);
  if (!['leave', 'dashboard'].includes(parseRoute().name)) location.hash = '#/leave';
  continueImport(next);
}

/**
 * 這班要手動調整行事曆來源的標記時：這筆行事曆標記在本班改成手動標記（其他班不受影響），
 * 並記在 calendarExcluded，之後重新匯入行事曆也不會再套回本班。
 */
function detachCalendar(data, c, pred, kind) {
  const cal = marksOf(data, { ...c, dayMarks: [], periodMarks: [] });
  const list = (kind === 'day' ? cal.dayMarks : cal.periodMarks).filter(pred);
  if (!list.length) return;
  const sources = new Set(list.map((m) => m.source));
  const copy = (m) => ({ ...m, source: '行事曆（本班已調整）', detachedFrom: m.source });
  c.calendarExcluded = [...new Set([...(c.calendarExcluded ?? []), ...sources])];
  c.dayMarks = [...c.dayMarks, ...cal.dayMarks.filter((m) => sources.has(m.source)).map(copy)];
  c.periodMarks = [...c.periodMarks, ...cal.periodMarks.filter((m) => sources.has(m.source)).map(copy)];
}

// ---------- 啟動 ----------
(async function start() {
  setTheme(readTheme());
  if (supportsFolderAccess()) app.recalled = await recallFolder().catch(() => null);
  render();
})();

export { app, normalizeLeaveType };
