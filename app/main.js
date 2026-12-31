// 0 學分檢核小幫手：網頁介面入口（純前端，資料只存在使用者電腦）
import { toggleSel } from './batch.js';
import { importError } from '../src/import/common.js';
import { DEFAULT_COUNTED_PERIODS, DELIVERY_MARKERS, MODE_LABELS } from '../src/constants.js';
import { ENGINE_VERSION, DEFAULT_MODE_RULES, normalizeLeaveType } from '../src/index.js';
import { appFoot } from './foot.js';
import { copyrightView } from './copyright.js';
import { consentDialog, hasConsent } from './consent.js';
import { supportsFolderAccess, recallFolder, unsavedCount } from './storage.js';
import { readOnlySafe } from './terms.js';
import { termSheetRows, termWizard } from './views/termview.js';
import { folderDialog } from './views/folderview.js';
import { setupView } from './views/setup.js';
import { useSchoolClassOrder } from './dashboard.js';
import { homeModel } from './home.js';
import { homeView } from './views/home.js';
import { projectionOn, setProjection, studentNames, applyProjection } from './projection.js';
import { homeroomOf } from './homeroom.js';
import { emptyData, compute, computeAll, canCompute, classView, trackedClasses, formalResult, countedPeriodsOf, syncCalendar, modeRulesOf, subjectOrder, timetableOf, numberSetting } from './model.js';
import { calRulesOf } from '../src/calendar-rules.js';
import { ensureClassRecord } from './school.js';
import { exportRules, importRules, removeRule, ruleConflict, rulesOf, saveRule } from './rules.js';
import { basisFor } from './basis.js';
import { waitOf } from './final.js';
import { applyRuleChange, ruleImpact } from './views/myrules.js';
import { watchForUpdate } from './update.js';
import { setCreditKeywords, setSemesterCredits, parseKeywords } from './credits.js';
import { html, raw, todayIso, verdictView, officialOf, reportModeOf, joinArrows, saveFocus, findFocus, focusablesIn, tabTarget } from './ui.js';
import { leaveRoute } from './ui-state.js';
import { overviewView, isClassHold, seatName } from './views/overview.js';
import { todoView } from './views/todo.js';
import { issuesFor, finalStatus, issueStep, issueHref, issueState, GROUPS } from './issues.js';
import { wipeDialog, rosterWipeDialog, attendanceWipeDialog } from './views/wipe.js';
import { wipe } from './wipe.js';
import { subjectView } from './views/subject.js';
import { studentView } from './views/student.js';
import { timetableView } from './views/timetable.js';
import { versionDialog } from './views/tt-versions.js';
import { canStartInDownloads, pickFromDownloads } from './pickfile.js';
import { filesFromEntries } from './folderimport.js';
import { settingsView, SETTINGS_TABS } from './views/settings.js';
import { resetPlan, applyReset } from './settings-reset.js';
import { classesView } from './views/classes.js';
import { importDialog } from './views/importview.js';
import { calendarView } from './views/calendar.js';
import { movesView } from './views/moves.js';
import { leaveView } from './views/leave.js';
import { rollView } from './views/roll.js';
import { BRUSHES, cellKey, planBrush, strokeMode } from './roll.js';
import { nextTrail, locBar, fitCrumbs } from './trail.js';
import { crumbsFor } from './crumbs.js';
import { enhanceWideTables, watchWideTables } from './widetable.js';
import { measureSticky, watchSticky } from './stickylist.js';
import { stepMenu, todoSide, openAskDialog, stepHead, scopeText, helpSide } from './views/shell.js';
import { rangeClasses, rangeName } from './views/rangecard.js';
import { flowStatus, STEPS, hasAbsenceData } from './flow.js';
import { undoBar } from './views/undo.js';
import { movesAskDialog } from './views/movesconfirm.js';
import { originalsDialog, staleNote } from './views/originals.js';
import { proofDialog } from './views/proofs.js';
import { verdictLogDialog } from './views/verdictcard.js';
import { staleReason } from './originals.js';
import { subjectReport, bundleReports, bundleSchool, summaryReport, reportItems, schoolSummaryModel, schoolSummaryDocx, schoolPrintPage, printPages, printSchoolSummary, reportDatesText } from './report.js';
import { formatShortDate } from '../src/report/model.js';
import { reportPickView, customSections, pickedSections, pickedSubjects } from './views/reportpick.js';
import { REPORT_SECTIONS, downloadFile, buildWarningSlip, renderWarningDocx, renderWarningXlsx, MIME, fileNamePart, createZip, renderTodoXlsx, renderTodoDocx } from '../src/report/index.js';
import { itemKeys } from '../src/report/items.js';
import { cleanSchoolNote } from '../src/report/warning.js';
import { pickState } from './pickall.js';
import { downloadDialog } from './views/downloaddlg.js';
import { REPORT_KINDS, FORMATS, mergedPrint, downloadPrefs, savePrefs, dialogRoster, overKeys, onlyStudent, subjectStats, planDownload, planSummary, buildDownload, zipNameOf, studentKey } from './download.js';
import { refreshLeavePreview } from './actions/attendance.js';
import { loadProofList, keepProof, pairsOf, keepSchoolProof, keepPlanProof, wipeArchive } from './actions/evidence.js';
import { readImport, closeImport, readImportFolder, dropImport } from './actions/import.js';
import { CLICK, INPUT, CHANGE } from './actions/index.js';
import { confirmMoves } from './actions/moves.js';
import { rollCellOf, rollCtx, rollBrushCode, rollMenuTool, rollOpenMenu, rollCommit, rollApplySeats, rollUndo, rollApplyCells, rollStepWeek, rollStepStudent } from './actions/roll.js';
import { ttUndo } from './actions/timetable.js';
import { termWizCtx, closeFolderAsk } from './actions/workspace.js';
import { render, curTerm, termKeys, readOnlyNow, oldTermNow, cls, syncVerdicts, change, applyUndoable, armed, val, undoApply, ReadOnlyError, debounce } from './core.js';
import { setAnchor, paintProblem, toast, problem } from './feedback.js';
import { captureFocus, restoreFocus, setClicked, modalDialog } from './focus.js';
import { nav, menuExtra, scopeNote } from './nav.js';
import { pickBoxesOf, syncPickAll } from './pickboxes.js';
import { parseRoute, openingView, narrowTo, scopeKey, noteNarrowed, crossRoute, stepMarks, leaveHomeStudent } from './route.js';
import { host, app, root, painting, input } from './state.js';
import { setTheme, readTheme } from './theme.js';

// 各模組呼叫的 render() 接到整頁重畫
host.paint = paint;

// 關閉分頁前：資料夾模式有還沒寫入的修改、手動模式有還沒下載的修改，都先提醒
window.addEventListener('beforeunload', (e) => {
  if (!unsavedCount(app)) return;
  if (app.mode === 'folder') app.saver.flush();
  e.preventDefault(); e.returnValue = '';
});

/**
 * 第 21 項：舊學期唯讀時，頁面上會改資料的按鈕、欄位一律停用（灰掉）；換頁、篩選、展開、下載照常。
 * 用「可以按的」清單判斷：沒列在清單上的動作都當成會改資料，寧可多停用（readOnlySafe）。
 */
function lockForReadOnly() {
  const scope = root.querySelectorAll('.page, .dialog-back:not([data-action="dl-backdrop"]):not([data-action="tw-backdrop"])');
  for (const box of scope) {
    for (const el of box.querySelectorAll('button, input, select, textarea')) {
      const a = el.dataset.action ?? '';
      const ok = a ? readOnlySafe(a) : (el.type === 'search' || el.tagName === 'SELECT' && el.closest('.filters, .toolbar'));
      if (ok) continue;
      el.disabled = true;
      el.classList.add('ro-off');
      el.closest('label.btn')?.classList.add('ro-off');
      // 設計稿 D：表格每列的動作按鈕（改日期、編輯、刪除…）不出現，只灰掉其他地方的按鈕
      if (el.closest('td') && el.closest('.btn')) (el.closest('label.btn') ?? el).classList.add('ro-hide');
    }
    for (const table of box.querySelectorAll('table')) hideEmptyColumns(table);
  }
}

/** 唯讀時動作按鈕藏起來後，整欄都空的欄（例如「操作」）連標題一起藏 */
function hideEmptyColumns(table) {
  const head = table.tHead?.rows[0];
  if (!head) return;
  const n = head.cells.length;
  const rows = [...table.tBodies].flatMap((b) => [...b.rows]).filter((r) => r.cells.length === n);
  if (!rows.length) return;
  const shown = (cell) => {
    if (!cell.querySelector('.ro-hide')) return cell.textContent.trim() !== '';
    const c = cell.cloneNode(true);
    for (const x of c.querySelectorAll('.ro-hide')) x.remove();
    return c.textContent.trim() !== '' || !!c.querySelector('input, select, img, svg');
  };
  for (let i = 0; i < n; i++) {
    if (!rows.some((r) => r.cells[i].querySelector('.ro-hide'))) continue;
    if (rows.some((r) => shown(r.cells[i]))) continue;
    head.cells[i].classList.add('ro-hide');
    for (const r of rows) r.cells[i].classList.add('ro-hide');
  }
}
// 圖表卡分頁籤：左右方向鍵、Home、End 換頁（role=tablist）
document.addEventListener('keydown', (e) => {
  const tab = e.target.closest?.('.chart-tabs [role="tab"]');
  if (!tab || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
  e.preventDefault();
  const all = [...tab.parentElement.children];
  const i = all.indexOf(tab);
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length;
  all[next].click();
});
// 首頁折線圖依寬度畫兩種版本
window.matchMedia?.('(max-width: 719px)').addEventListener?.('change', () => { if (app.data && parseRoute().name === 'home') render(); });
async function pickAllOf(btn) {
  const boxes = pickBoxesOf(btn.dataset.group, btn.dataset.only);
  const { next } = pickState(boxes);
  painting.batch = { render: false, dl: false, fns: new Set() };
  try {
    for (const b of boxes) if (!b.disabled && !b.hidden && b.el.checked !== next) { b.el.checked = next; await applyChange(b.el); }
  } finally {
    const done = painting.batch; painting.batch = null;
    for (const fn of done.fns) fn();
    setAnchor(saveFocus(root, btn));
    if (done.render) render(); else if (done.dl) renderDl(); else syncPickAll();
  }
}

function paint() {
  if (painting.batch) { painting.batch.render = true; return; }
  renderPage();
  syncPickAll();
}
function renderPage() {
  useSchoolClassOrder(app.data);   // 班序照全校課表（學校自己的順序）
  if (app.data && app.ui.cross === undefined) openingView();
  const r = parseRoute();
  // 版權聲明不需要資料：還沒載入也能從網址直接開
  if (!app.data && r.name === 'copyright') {
    root.innerHTML = String(copyrightView({ home: true })) + String(appFoot());
    document.title = '版權聲明・0 學分檢核小幫手'; return;
  }
  if (!app.data || r.name === 'setup') {
    const f = captureFocus();
    root.innerHTML = String(setupView(app, { folderAccess: supportsFolderAccess() })) + String(appFoot()) + String(hasConsent() ? '' : consentDialog());
    // 還沒同意時背景整個不能操作：只蓋住畫面擋不了鍵盤 Tab
    if (!hasConsent()) for (const el of root.children) if (!el.classList.contains('dialog-back')) el.inert = true;
    restoreFocus(f);
    paintProblem();
    document.title = '0 學分檢核小幫手'; return;
  }
  app.termInfo = { cur: curTerm(), newest: termKeys()[0], readOnly: readOnlyNow(), oldTerm: oldTermNow(), unlocked: app.unlocked.has(curTerm()) && termKeys()[0] !== curTerm() };
  if (r.name === 'import') { location.replace('#/classes'); return; }   // 舊「匯入資料」頁已取消：入口分散到各步驟
  // 常見的舊名稱轉到現在對應的頁（設計稿第二份第 24 項）
  if (ROUTE_ALIAS[r.name]) { location.replace(`#/${ROUTE_ALIAS[r.name]}`); return; }
  if (r.name !== 'classes') delete app.ui.clsFirst;   // 下次進第 1 步重新排：要檢核的班在前
  if (['student', 'subject'].includes(r.name) && r.query.get('class')) {
    // 跨班總覽點進來：切到該生所在班級（返回總覽時仍是跨班）
    const id = r.query.get('class');
    if (app.data.classes.some((x) => x.id === id)) app.data.currentClassId = id;
  }
  // 「前往處理」連結帶 ?class= 到其他頁：切一次班就把參數拿掉，之後換班級選單才不會被網址蓋回去
  if (['classes', 'moves', 'leave', 'settings', 'timetable', 'roll', 'calendar'].includes(r.name) && r.query.get('class')) {
    const id = r.query.get('class');
    if (app.data.classes.some((x) => x.id === id)) narrowTo(id);
    r.query.delete('class');
    const qs = String(r.query);
    history.replaceState(null, '', `#/${r.name}${qs ? `?${qs}` : ''}`);
  }
  // 學生頁「新增請假」：直接開週課表補登，選好該生、跳到最近一週（第 12 項）
  if (r.name === 'roll' && r.query.get('student')) {
    app.ui.rollSid = r.query.get('student'); app.ui.rollMode = 'student'; app.ui.rollDate = ''; app.ui.rollMenu = null; app.ui.rollAnchor = null;
    history.replaceState(null, '', '#/roll');
  }
  // 設定：?tab= 指定分區（「前往處理」連結用）；#錨點 捲到那張卡（例如 ?tab=rules#scope 檢核範圍）
  if (r.name === 'settings' && r.query.get('tab')) {
    const [tab, anchor] = r.query.get('tab').split('#');
    app.ui.setTab = tab;
    history.replaceState(null, '', '#/settings');
    if (anchor) setTimeout(() => { const el = document.getElementById(anchor); el?.scrollIntoView?.({ block: 'start' }); el?.focus?.({ preventScroll: true }); }, 0);
  }
  // ?move=單號,單號 或 pending：標出那幾筆；目前班級沒有就切到全校
  if (r.name === 'moves' && r.query.get('move')) {
    const want = r.query.get('move');
    app.ui.moveAt = want === 'pending' ? 'pending' : want.split(',');
    app.ui.mvIssue = ''; app.ui.mvCls = ''; app.ui.mvKind = '';   // 清單改展開指到的那一件
    // 頁首選的那一班沒有這幾筆：頁首改看全校（第 8 項：範圍只看頁首）
    const own = classView(app.data, cls())?.moves ?? [];
    if (!app.ui.cross && !own.some((m) => (want === 'pending' ? m.pending : app.ui.moveAt.includes(m.id)))) { app.ui.cross = true; app.ui.range = null; }
    app.ui.mvView = app.ui.mvView === 'date' ? 'sheet' : app.ui.mvView;
    history.replaceState(null, '', '#/moves');
  }
  // 舊的缺曠儀表板網址（已併入檢核結果，設計稿第 11 項）：轉到對應的範圍
  if (r.name === 'dashboard') {
    const [level, a, b] = r.args;
    if (level === 'student' && b) { location.replace(`#/home/${encodeURIComponent(b)}?class=${encodeURIComponent(a)}`); return; }
    if (level === 'class' && app.data.classes.some((x) => x.id === a)) { app.data.currentClassId = a; app.ui.cross = false; } else { app.ui.cross = true; app.ui.range = level === 'grade' ? { grade: Number(a) } : null; }
    location.replace('#/home'); return;
  }
  // 檢核結果 ?range=grade:1（分布列點年級）、?class=（點班級）
  if (['overview', 'home'].includes(r.name) && (r.query.get('range') || r.query.get('class'))) {
    const g = /^grade:(\d)$/.exec(r.query.get('range') ?? '');
    const id = r.query.get('class');
    const before = scopeKey();
    if (id && app.data.classes.some((x) => x.id === id)) narrowTo(id);
    else if (g) { app.ui.cross = true; app.ui.range = { grade: Number(g[1]) }; noteNarrowed(before); }
    else if (r.query.get('range') === 'school') { app.ui.cross = true; app.ui.range = null; }   // 回全校（#263）
    r.query.delete('range'); r.query.delete('class');
    const qs = String(r.query);
    history.replaceState(null, '', `#/${[r.name, ...r.args.map(encodeURIComponent)].join('/')}${qs ? `?${qs}` : ''}`);
  }
  if (r.name === 'home' && r.args[0]) {
    const owner = app.data.classes.find((x) => x.students.some((s) => s.id === r.args[0]));
    if (owner) { app.data.currentClassId = owner.id; app.ui.cross = false; }
  }
  const c = cls();
  // 名單貼上預覽依目前班級編座號：換了班就清掉，不能套到另一班
  if ((app.ui.pastePreview || app.ui.pasteText) && app.ui.pasteFor !== c?.id) { app.ui.pastePreview = null; app.ui.pasteText = ''; }
  const result = c ? compute(app.data, c, app.rev) : null;
  const view = classView(app.data, c);
  if (r.name === 'timetable' && r.query.get('date')) { app.ui.ttDate = r.query.get('date'); app.ui.ttTab = 'actual'; history.replaceState(null, '', '#/timetable'); }
  if (r.name === 'timetable' && r.query.get('tab')) { app.ui.ttTab = r.query.get('tab'); history.replaceState(null, '', '#/timetable'); }
  if (r.name === 'overview' && r.query.get('anomalies')) { app.ui.showAnomalies = true; }
  if (r.name !== 'moves') app.ui.mvOpen = false;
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
  // 第 1、8 項：全校（或某年級）時每一頁都算整個範圍的待處理與步驟狀態
  const crossOn = !!app.ui.cross && crossRoute(r.name);
  const members = crossOn ? rangeClasses(app.data, app.ui.range) : [];
  const all = crossOn && members.length && canCompute(app.data, members[0]) ? computeAll(app.data, app.rev, members) : null;
  const pseudo = crossOn ? { id: '__all__', name: rangeName(app.data, app.ui, c), members, timetableVersions: members.flatMap((x) => classView(app.data, x).timetableVersions) } : null;
  let body;
  const needs = (what, head = '') => html`<div class="page">${head}<div class="card empty-state"><h2>${what}</h2>
    <div class="actions">${!trackedClasses(app.data).length ? html`<a class="btn primary" href="#/classes">到第 1 步匯入學生名冊</a>` : ''}
    ${!canCompute(app.data, c) ? html`<a class="btn" href="#/calendar">到第 3 步設定學期</a>` : ''}</div></div></div>`;
  const ready = c && result && !result.error;
  let verdicts = null;
  const scoped = { cross: crossOn, members, all, pseudo };
  switch (r.name) {
    case 'home': break;   // 首頁要用流程狀態與待處理，下面算完再畫
    case 'todo': {
      app.ui.showAnomalies = true;
      app.ui.issueAt = r.query.get('item') ?? '';
      if (crossOn) body = all ? todoView(app, pseudo, all, { cross: true }) : needs('還沒有可處理的資料');
      else body = ready ? todoView(app, view, result) : needs(result?.error ? `計算發生錯誤：${result.error.message}` : '還沒有可處理的資料');
      break;
    }
    case 'overview': {
      app.verdictModel = syncVerdicts();
      if (crossOn) {
        body = all ? overviewView(app, pseudo, all, { cross: true }) : needs('還不能檢核：需要 0 學分檢核對象與學期日期', stepHead('overview', '檢核結果'));
      } else body = ready ? overviewView(app, view, result) : needs(result?.error ? `計算發生錯誤：${result.error.message}` : '還不能檢核：需要 0 學分檢核對象與學期日期', stepHead('overview', '檢核結果'));
      break;
    }
    case 'student': body = ready ? studentView(app, view, result, r.args[0]) : needs('還不能計算'); break;
    case 'subject': body = ready ? subjectView(app, view, result, r.args[0], r.args[1]) : needs('還不能計算'); break;
    case 'timetable': body = timetableView(app, view, ready ? result : null, scoped); break;
    case 'calendar': body = calendarView(app, view, scoped); break;
    case 'moves': body = movesView(app, view, ready ? result : null, scoped); break;
    case 'leave': body = leaveView(app, view, result, scoped); break;
    case 'roll': body = rollView(app, view, ready ? result : null, scoped); break;
    case 'settings': loadProofList(); body = settingsView(app, view, ready ? result : null, scoped); break;
    case 'classes': body = classesView(app, scoped); break;
    case 'copyright': body = copyrightView(); break;
    default: body = notFound((app.ui.trail ?? []).at(-1) ?? null);
  }
  if (crossOn ? all : ready) verdicts = countVerdicts(crossOn ? all : result);
  const issues = crossOn ? (all ? issuesFor(app, pseudo, all) : null) : ready ? issuesFor(app, view, result) : null;
  const final = issues ? finalStatus(crossOn ? all : result, issues) : null;
  const flow = flowStatus(app.data, verdicts, issues, final);
  if (r.name === 'home') {
    app.ui.narrow = !!window.matchMedia?.('(max-width: 719px)').matches;
    const scopeMembers = crossOn ? members : c ? [c] : [];
    body = homeView(app, {
      flow, issues, members: scopeMembers, model: homeModel(app.data, app.rev, { classIds: scopeMembers.map((x) => x.id) }),
      scope: { cross: crossOn, range: app.ui.range, cls: c }, studentId: r.args[0] ? decodeURIComponent(r.args[0]) : '',
    });
  }
  const { cur, under } = stepMarks(r.name);
  // 範圍縮到年級或班級時，「待處理」另寫全校件數（#300）
  let schoolOpen = null;
  if (!(crossOn && !app.ui.range)) {
    const whole = rangeClasses(app.data, null);
    if (whole.length && canCompute(app.data, whole[0])) {
      const school = { id: '__all__', name: '全校', members: whole, timetableVersions: whole.flatMap((x) => classView(app.data, x).timetableVersions) };
      schoolOpen = issuesFor(app, school, computeAll(app.data, app.rev, whole)).open.length;
    }
  }
  const y = window.scrollY;
  const focus = captureFocus();
  const dlgScroll = document.querySelector('.dialog > .body')?.scrollTop ?? 0;
  const rollScroll = document.querySelector('.roll-list')?.scrollTop ?? null;
  root.innerHTML = slotSpacing(String(nav(r.name, flow, issues, schoolOpen)) + String(body) + String(wipeDialog(app)) + String(rosterWipeDialog(app)) + String(attendanceWipeDialog(app)) + String(versionDialog(app)) + String(appFoot())
    + String(reportPickView(app, pickChoices())) + String(dlView()) + String(movesAskDialog(app)) + String(openAskDialog(app)) + String(originalsDialog(app)) + String(proofDialog(app, ENGINE_VERSION)) + String(verdictLogDialog(app.data.verdictLog, app.ui.verdictLog))
    + (app.ui.todoSide ? String(todoSide(issues, { stepOf: issueStep, hrefOf: issueHref, school: schoolOpen })) : '')
    + (app.ui.helpSide ? String(helpSide(app.ui.helpSide, app.data)) : '') + String(importDialog(app)) + String(folderDialog(app.ui.folderAsk))
    + (app.ui.stepMenu ? String(stepMenu(flow, cur, scopeText(app.data), app.theme, raw(String(termSheetRows({ cur: curTerm(), keys: termKeys() })) + String(menuExtra(r.name) ?? '')), under)) : '')
    + String(termWizard(app.ui.termWiz, app.ui.termWiz ? termWizCtx() : null)));
  root.classList.toggle('read-only', app.termInfo.readOnly);
  if (app.termInfo.readOnly) lockForReadOnly();
  // 位置列每頁一條、在最上面，統一在這裡畫（學生頁和上一位／下一位同一列）；待辦改由頁首「待處理 N」按鈕（第 10 項）
  // 復原列放在位置列下面、只畫一次（設計稿第二份第 20 項）
  const pageEl = root.querySelector('.page');
  const undo = String(undoBar(app));
  if (pageEl) {
    const host = pageEl.querySelector('.stu-nav') ?? pageEl;
    host.insertAdjacentHTML('afterbegin', String(pageLoc(r)));
    const loc = host === pageEl ? pageEl.querySelector('.crumbs.loc') : host;
    loc?.insertAdjacentHTML('afterend', (undo ? joinArrows(undo) : '') + scopeNote(r.name));
  } else if (undo) root.querySelector('.nav')?.insertAdjacentHTML('afterend', joinArrows(undo));
  app.ui.here = { hash: location.hash, label: hereLabel(r) };
  app.lastIssues = issues;
  window.scrollTo(0, y);
  const dlg = document.querySelector('.dialog > .body');
  if (dlg && dlgScroll) dlg.scrollTop = dlgScroll;
  keepRollList(rollScroll);
  for (const box of root.querySelectorAll('input.dl-mixed')) box.indeterminate = true;
  enhanceWideTables(root);
  watchWideTables(() => root);
  measureSticky(root);
  watchSticky(() => root);
  fitCrumbs(root);
  applyProjection(root, () => studentNames(app.data));
  restoreFocus(focus);
  paintProblem();
  const page = !KNOWN_ROUTES.includes(r.name) ? '找不到這個頁面' : ({ home: '首頁', todo: '待處理', overview: '檢核結果', student: '學生', subject: '單科明細', timetable: '課表', calendar: '學期與行事曆', moves: '調課單', leave: '請假與缺曠', roll: '週課表補登', settings: '設定', classes: '班級與學生', copyright: '版權聲明' })[r.name] ?? '';
  document.title = `${page}・0 學分檢核小幫手`;
}

const PAGE_NAMES = { todo: '待處理', overview: '檢核結果', roll: '週課表補登', settings: '設定', copyright: '版權聲明' };
const KNOWN_ROUTES = ['home', 'todo', 'overview', 'student', 'subject', 'timetable', 'calendar', 'moves', 'leave', 'roll', 'settings', 'classes', 'copyright'];
const ROUTE_ALIAS = { semester: 'calendar', term: 'calendar', absences: 'leave', attendance: 'leave', results: 'overview', check: 'overview' };
/** 不存在的網址：有名字的頁面、回得去的按鈕（設計稿第二份第 24 項） */
function notFound(back) {
  return html`<div class="page">
    <div class="card empty-state"><h2>找不到這個頁面</h2><p>網址可能打錯，或是舊版的連結。</p>
    <div class="actions"><a class="btn primary" href="#/overview" data-nav="root">回檢核結果</a>${back && back.hash !== '#/overview' ? html` <a class="btn" href="${back.hash}" data-nav="back">回上一頁</a>` : ''}</div></div></div>`;
}
/** 位置列：麵包屑只看路由與範圍，返回鈕看足跡 */
function pageLoc(r) {
  return locBar((app.ui.trail ?? []).at(-1) ?? null, crumbsFor(app.data, { route: r.name, args: r.args, ui: app.ui }), app.ui.crumbOpen);
}
/** 這一頁在別頁位置列上的名字 */
function hereLabel(r) {
  const step = STEPS.find((s) => s.key === r.name);
  if (r.name === 'home') return '首頁';
  if (r.name === 'overview') return '檢核結果';
  if (step) return `第 ${step.num} 步 ${step.label}`;
  if (r.name === 'student' || r.name === 'subject') {
    const s = app.data.classes.flatMap((c) => c.students).find((x) => x.id === r.args[0]);
    const who = s ? seatName(s) : '學生';
    return r.name === 'subject' ? `${who}・${r.args[1] ?? ''}` : who;
  }
  return PAGE_NAMES[r.name] ?? '上一頁';
}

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
/** 剛剛點的連結是哪一種：root＝步驟條等主導覽（足跡重來）、same＝上一位／下一位（不加一層） */
let navKind = '';
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href^="#/"]');
  if (a) navKind = a.dataset.nav ?? '';
}, true);
/* 捲動後頂端收成一行（步驟列收進「第 n 步／6 ▾」）；進出用不同門檻，避免來回跳 */
window.addEventListener('scroll', () => {
  const y = window.scrollY;
  if (y > 220) document.body.classList.add('scrolled'); else if (y < 20) document.body.classList.remove('scrolled');
}, { passive: true });

window.addEventListener('hashchange', () => {
  const r = parseRoute();
  const key = `${r.name}/${r.args.join('/')}`;
  if (app.ui.problem) app.ui.problem = Date.now() - app.ui.problem.time < 800 ? { ...app.ui.problem, route: location.hash, at: null } : null;
  // 位置列的足跡（設計稿第 7 項）：回到剛才那頁時，捲動位置也還原
  const moved = nextTrail(app.ui.trail ?? [], { from: app.ui.here ? { ...app.ui.here, y: window.scrollY } : null, to: location.hash, kind: navKind });
  navKind = '';
  app.ui.trail = moved.trail;
  // 第 14 項：進出明細頁（學生頁、單科明細）時保留名單頁的搜尋字
  const detail = (n) => ['student', 'subject'].includes(n);
  const keepQuery = detail(r.name) || detail(lastRoute.split('/')[0]);
  if (key !== lastRoute) {
    leaveRoute(app.ui, { keepList: keepQuery });
    window.scrollTo(0, 0);
    if (app.ui.creditFrom && parseRoute().name !== 'settings') { app.ui.cross = true; app.ui.range = app.ui.creditFrom.range; app.ui.creditFrom = null; render(); }
  }
  // 算法比較與重大變故事假切換只在學生頁、科目頁；離開就回到正式判定，不影響其他頁（設計稿第 9 項）
  if (!['student', 'subject'].includes(r.name)) { app.ui.variant = 'noExclusion'; }
  if (app.ui.calNext) { app.ui.calForm = app.ui.calNext; app.ui.calNext = null; }   // 從別頁「修改」行事曆項目：換頁後打開編輯
  lastRoute = key;
  if (r.name === 'settings' && r.query.get('backup')) { app.ui.setTab = 'data'; history.replaceState(null, '', '#/settings'); render(); document.getElementById('backup')?.focus(); return; }
  render();
  if (moved.restoreY != null) {
    // 頂端在捲動後會收成一行：先套上收起的版面再捲，否則頂端變矮時畫面會往上跑
    if (moved.restoreY > 220) document.body.classList.add('scrolled');
    window.scrollTo(0, moved.restoreY);
  }
  const ded = r.name === 'subject' && r.query.get('at') === 'ded' ? document.getElementById('ded') : null;
  if (ded) {   // 頂部導覽列固定在上方、高度隨寬度換行而變
    ded.style.scrollMarginTop = `${(document.querySelector('.nav')?.offsetHeight ?? 0) + 12}px`;
    ded.scrollIntoView({ block: 'start' });
  }
  if (r.query.get('at') || r.query.get('move') || r.query.get('item')) {   // 「前往處理」帶來的那一筆：捲到畫面中間並聚焦
    const row = document.querySelector('.row-focus');
    row?.scrollIntoView({ block: 'center' });
    row?.focus({ preventScroll: true });
  }
});

// ---------- 事件 ----------
/** 「11/28（六） 第 1 節」併成「11/28（六）第 1 節」（第三批回饋規則 21） */
const slotSpacing = (markup) => joinArrows(markup.replace(/） 第 /g, '）第 '));
/** 第 10 項：下載報告／總表前，還有未處理項目就跳一次確認並列出（同一份資料確認過不再問） */
function confirmOpen(el) {
  const list = app.lastIssues?.open ?? [];
  if (!list.length || app.ui.openAck === app.rev) return true;
  app.ui.openAsk = { list, data: { ...el.dataset }, at: Date.now() };
  render();
  document.getElementById('open-ask-title')?.focus();
  return false;
}
function answerOpen(e) {
  const ask = app.ui.openAsk;
  if (!ask || e.detail > 1 || Date.now() - ask.at < 600) return;
  app.ui.openAsk = null;
  app.ui.openAck = app.rev;
  render();
  const next = document.createElement('button');
  Object.assign(next.dataset, ask.data);
  root.appendChild(next);
  next.click();
  next.remove();
}

/** 打包下載（學生頁：本生全部科目；總覽：已達 1/3 的科目）。回傳是否有產生 */
function downloadSlip(cls, studentId, kind, mode) {
  const file = slipFile(cls, studentId, kind, mode);
  if (!file) return;
  downloadFile(file);
  keepProof('預警單', 'slip', [{ classId: cls.id, students: [studentId] }], { mode: mode || reportModeOf(app) });
}

/** 多位學生的預警單打包成一個 zip */
function downloadSlips(cls, studentIds, mode) {
  const files = studentIds.map((id) => slipFile(cls, id, 'docx', mode)).filter(Boolean);
  if (!files.length) return;
  keepProof('預警單', 'slip', [{ classId: cls.id, students: studentIds }], { mode: mode || reportModeOf(app) });
  downloadFile({ bytes: createZip(files.map((f) => ({ name: f.fileName, data: f.bytes }))), mime: 'application/zip', fileName: `缺曠預警單_${fileNamePart(cls.name)}_${todayIso().replace(/-/g, '')}.zip` });
  toast(`已打包 ${files.length} 份預警單`);
}

function slipFile(cls, studentId, kind, mode) {
  const result = formalResult(app.data, cls, compute(app.data, cls, app.rev));
  if (!result || result.error) { problem('還不能計算，無法產生預警單'); return null; }
  const model = buildWarningSlip(result, {
    studentId, mode: mode || reportModeOf(app), variant: app.ui.variant,
    className: cls.name, termLabel: app.data.semester.label ?? '',
    actualCourses: cls.actualCourses,
    homeroom: homeroomOf(app.data, cls),
    generatedAt: todayIso(),
    dataDates: reportDatesText(app.data, formatShortDate), schoolNote: app.data.settings.warningNote,
    appendix: basisFor(app.data, cls),
  });
  const bytes = kind === 'docx' ? renderWarningDocx(model) : renderWarningXlsx(model);
  const clean = fileNamePart;
  return { bytes, mime: MIME[kind], fileName: `缺曠預警單_${clean(cls.name)}_${clean(model.student.seat)}_${clean(model.student.name)}_${todayIso().replace(/-/g, '')}.${kind}` };
}

/** 正式文件：有舊版規則讀的資料時不能下載（#310） */
const FORMAL_DOCS = new Set(['slip-dl', 'slip-all', 'slip-school', 'report', 'report-bundle', 'report-summary', 'summary-school', 'school-summary', 'pick-download', 'dl-go']);
function blockedByStale(action) {
  const reason = staleReason(app.data);
  // 自訂下載只挑待處理清單時照常下載
  if (!reason || (action === 'dl-go' && dlModel()?.prefs.reports.every((k) => k === 'todo'))) return false;
  problem(reason);
  return true;
}

/** 參考試算不能下載缺課明細表（2026-12-27 裁示） */
function officialOnly() {
  if (reportModeOf(app) === officialOf(app.data)) return true;
  problem('現在是參考試算，不能下載缺課明細表；切回正式的算法再下載');
  return false;
}

/** 匯出面板可以挑的科目（單一科目的匯出不用挑） */
function pickChoices() {
  const p = app.ui.pick;
  if (!p || p.scope === 'subject' || !app.data) return [];
  const result = compute(app.data, cls(), app.rev);
  if (!result || result.error) return [];
  return reportItems(result, { mode: reportModeOf(app), variant: app.ui.variant, scope: p.scope, studentId: p.student }).map((x) => x.subject);
}

function downloadBundle(c, result, scope, studentId, kinds, sections, subjects) {
  const mode = reportModeOf(app);
  const all = reportItems(result, { mode, variant: app.ui.variant, scope, studentId });
  const items = subjects ? all.filter((x) => subjects.includes(x.subject)) : all;
  const partial = items.length < all.length;
  if (!items.length) { problem('沒有需要產生報告的科目'); return false; }
  const name = scope === 'student' || scope === 'student-flagged' ? `缺課明細表_${result.students.find((s) => s.student.id === studentId)?.student.name ?? ''}` : '缺課明細表_已達';
  const label = `${name}${mode === officialOf(app.data) ? '' : '_參考試算'}${sections ? '_選擇版' : ''}`;
  const out = bundleReports(app.data, c, result, items, kinds, label, sections, new Date(), { mode, summaries: !partial });   // 只挑幾科時不附總表（總表會列出全部科目）
  if (out.count) { downloadFile(out.file); keepProof('缺課明細表', 'evidence', [{ classId: c.id, pairs: pairsOf(items) }], { mode }); }
  const what = kinds.map((k) => (k === 'docx' ? 'Word' : 'Excel')).join('＋');
  const extra = out.summaryCount ? `，另附總表 ${out.summaryCount} 人` : '';
  (out.failed.length ? problem : toast)(out.failed.length ? `已打包 ${out.count} 份${extra}；${out.failed.length} 份自我核對不一致未輸出：${out.failed.map((f) => f.subject).join('、')}` : `已打包 ${out.count} 份${extra}（${what}${sections ? '，選擇版' : ''}，依「${MODE_LABELS[mode]}」）`);
  return out.count > 0;
}

/** 第 1 項：全校（或年級）整批缺課明細表，每班一個資料夾 */
/** 全校預警單（設計稿 P02）：預警單以班為單位，依班分開，每班一個資料夾 */
function downloadSchoolSlips(keys, mode) {
  const members = rangeClasses(app.data, app.ui.range);
  const folders = new Map();
  const scopes = new Map();
  for (const key of keys) {
    const [classId, studentId] = key.split(':');
    const k = members.find((x) => x.id === classId);
    if (!k) continue;
    const f = slipFile(k, studentId, 'docx', mode);
    if (!f) continue;
    scopes.set(classId, [...(scopes.get(classId) ?? []), studentId]);
    if (!folders.has(k.name)) folders.set(k.name, []);
    folders.get(k.name).push(f);
  }
  const files = [...folders].flatMap(([name, list]) => list.map((f) => ({ name: `${fileNamePart(name)}/${f.fileName}`, data: f.bytes })));
  if (!files.length) { problem('沒有要預警的學生'); return; }
  downloadFile({ bytes: createZip(files), mime: 'application/zip', fileName: `缺曠預警單_${fileNamePart(rangeName(app.data, app.ui))}_${todayIso().replace(/-/g, '')}.zip` });
  keepProof('預警單', 'slip', [...scopes].map(([classId, students]) => ({ classId, students })), { mode: mode || reportModeOf(app) });
  toast(`已打包 ${folders.size} 班 ${files.length} 份預警單，每班一個資料夾`);
}

/** 全校的班級總表（設計稿 P02）：每班一份 Word＋Excel，依班分開 */
function downloadSchoolSummaries() {
  const mode = reportModeOf(app);
  const members = rangeClasses(app.data, app.ui.range).filter((x) => canCompute(app.data, x));
  const files = [];
  const failed = [];
  const done = [];
  for (const k of members) {
    if (!hasAbsenceData(app.data, [k])) continue;   // 沒有缺曠紀錄的班不出總表（按鈕旁已寫明）
    const result = compute(app.data, k, app.rev);
    if (!result || result.error) { failed.push(k.name); continue; }
    try {
      const out = summaryReport(app.data, k, result, undefined, { mode });
      for (const kind of ['docx', 'xlsx']) files.push({ name: `${fileNamePart(k.name)}/${out[kind].fileName}`, data: out[kind].bytes });
      done.push({ classId: k.id });
    } catch (err) { failed.push(`${k.name}（${err.message}）`); }
  }
  if (!files.length) { problem(`無法產生班級總表：${failed.join('、') || '這個範圍沒有可以計算的班級'}`); return; }
  downloadFile({ bytes: createZip(files), mime: 'application/zip', fileName: `班級總表_${fileNamePart(rangeName(app.data, app.ui))}_${todayIso().replace(/-/g, '')}.zip` });
  keepProof('班級總表', 'class', done, { mode });
  (failed.length ? problem : toast)(`已打包 ${files.length / 2} 班的班級總表，每班一個資料夾${failed.length ? `；${failed.join('、')} 無法產生` : ''}`);
}

/** 全校總表（一律全校）：Word 直接下載，PDF 開列印視窗 */
function downloadSchoolSummary(kind) {
  try {
    const model = schoolSummaryModel(app.data, { rev: app.rev, variant: app.ui.variant });
    if (kind === 'pdf') printSchoolSummary(app.data, model);
    else { downloadFile(schoolSummaryDocx(app.data, model)); toast('已下載全校總表'); }
    keepSchoolProof();
  } catch (err) { problem(`無法產生全校總表：${err.message}`); }
}

// ---------- 自訂下載（清單第 22 項，設計稿「下載報表」） ----------
const REPORT_ORDER = REPORT_KINDS.map(([k]) => k);
const FORMAT_ORDER = FORMATS.map(([k]) => k);
/** 視窗的範圍：全校（或年級）、這一班、這位學生（只列這位學生的班） */
function dlParts(dl) {
  const classes = dl.scope === 'school' ? rangeClasses(app.data, app.ui.range) : [app.data.classes.find((x) => x.id === dl.cls) ?? cls()].filter(Boolean);
  return classes.filter((k) => canCompute(app.data, k)).map((k) => ({ cls: k, result: formalResult(app.data, k, compute(app.data, k, app.rev)) }));
}
let dlCache = null;
/** 名單、科目、規劃與一句話摘要（同一份資料、同一組選擇只算一次） */
function dlModel() {
  const dl = app.ui.dl;
  if (!dl) return null;
  const mode = reportModeOf(app);
  const variant = app.ui.variant;
  const trial = mode !== officialOf(app.data);
  // 「每科幾位超標」算第 2 區列出的學生：從學生頁打開、其他學生收合時只算這位學生（設計稿改進 C）
  const only = dl.scope === 'student' && !dl.others ? dl.student : '';
  const key = JSON.stringify([app.rev, dl.scope, dl.cls, app.ui.range, mode, variant]);
  if (dlCache?.key !== key) {
    const roster = dialogRoster(dlParts(dl), mode, variant);
    const orders = roster.map((g) => subjectOrder(timetableOf(app.data, g.cls)));
    dlCache = { key, roster, rank: (x) => Math.min(999, ...orders.map((f) => f(x))), statsBy: new Map() };
  }
  if (!dlCache.statsBy.has(only)) dlCache.statsBy.set(only, subjectStats(onlyStudent(dlCache.roster, only), dlCache.rank));
  const stats = dlCache.statsBy.get(only);
  const { roster } = dlCache;
  const prefs = { ...dl.prefs, reports: trial ? dl.prefs.reports.filter((k) => k !== 'evidence') : dl.prefs.reports };
  const scopeName = dlScopeName(dl, roster);
  const day = todayIso().replace(/-/g, '');
  const classes = roster.filter((g) => !g.result.blocked && hasAbsenceData(app.data, [g.cls]));   // 班級總表
  const todoName = dl.scope === 'school' ? scopeName : roster[0]?.cls.name ?? '';
  const plan = planDownload(roster, dl.selected, prefs, { mode, scopeName, day, trial, term: app.data.semester?.label ?? '', classes, todoName });
  const st = dl.scope === 'student' ? roster.flatMap((g) => g.students).find((x) => x.key === dl.student) : null;
  const title = st ? `下載報表・${roster[0]?.cls.name ?? ''} ${st.st.student.seat ?? ''} 號 ${st.st.student.name ?? ''}` : dl.scope === 'school' ? `下載報表・${rangeName(app.data, app.ui)}` : `下載報表・${roster[0]?.cls.name ?? ''}`;
  return { roster, stats, plan, prefs, summary: planSummary(plan, prefs), title, trial, mode, variant, scopeName, day, signOff: !!app.data.settings.schoolSummarySign, staleNote: staleNote(app) };
}
function dlScopeName(dl, roster) {
  if (dl.scope === 'school') return rangeName(app.data, app.ui);
  const k = roster[0]?.cls;
  const st = dl.scope === 'student' ? roster.flatMap((g) => g.students).find((x) => x.key === dl.student)?.st.student : null;
  return st ? `${k?.name ?? ''}_${String(st.seat ?? '').padStart(2, '0')}_${st.name ?? ''}` : k?.name ?? '';
}
function dlView() {
  if (!app.ui.dl) return '';
  return downloadDialog(app.ui.dl, dlModel());
}
/** 只重畫下載視窗：全校名單很長，整頁重畫一次要一兩秒，勾一個學生不該等那麼久 */
function renderDl() {
  if (painting.batch) { painting.batch.dl = true; return; }
  renderDlNow();
  syncPickAll();
}
function renderDlNow() {
  const old = root.querySelector('.dialog-back[data-action="dl-backdrop"]');
  if (app.ui.dl && !old && root.querySelector('[role=dialog][aria-modal="true"]')) { render(); return; }
  const markup = String(dlView());
  if (old && markup) {
    // 視窗開著時只換視窗本身；焦點只在視窗裡找，不掃整頁
    const active = document.activeElement;
    const saved = old.contains(active) ? saveFocus(old, active) : null;
    const caret = saved && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
    const top = old.querySelector('.body')?.scrollTop ?? 0;
    old.insertAdjacentHTML('afterend', markup); old.remove();
    const now = root.querySelector('.dialog-back[data-action="dl-backdrop"]');
    now.querySelector('.body').scrollTop = top;
    for (const box of now.querySelectorAll('input.dl-mixed')) box.indeterminate = true;
    const el = findFocus(now, saved) ?? now.querySelector('h2');
    el?.focus({ preventScroll: true });
    if (caret) try { el.setSelectionRange(caret[0], caret[1]); } catch { /* 不支援選取範圍的欄位 */ }
    return;
  }
  const focus = captureFocus();
  const top = 0;
  if (old) { if (markup) old.insertAdjacentHTML('afterend', markup); old.remove(); } else if (markup) root.insertAdjacentHTML('beforeend', markup);
  const now = root.querySelector('.dialog-back[data-action="dl-backdrop"]');
  if (now) {
    now.querySelector('.body').scrollTop = top;
    for (const box of now.querySelectorAll('input.dl-mixed')) box.indeterminate = true;
  }
  restoreFocus(focus);
}
function openDl(scope, clsId, studentId) {
  const dl = { scope: scope || 'class', cls: clsId || app.data.currentClassId, student: '', selected: [], prefs: downloadPrefs(app.data), q: '', open: [], others: false, moreSubj: false };
  app.ui.dl = dl;
  const m = dlModel();
  if (scope === 'student') {
    const k = m.roster[0]?.cls;
    const st = k && m.roster[0].students.find((x) => x.st.student.id === studentId);
    dl.student = st ? studentKey(k, st.st) : '';
    dl.selected = dl.student ? [dl.student] : [];
    // 從學生頁開：不沿用先前勾的班級總表、全校總表、待處理清單（避免和給這位學生家長的預警單併在一起）
    const own = dl.prefs.reports.filter((k) => !['class', 'school', 'todo'].includes(k));
    dl.prefs = { ...dl.prefs, reports: own.length ? own : ['slip'] };
  } else dl.selected = overKeys(m.roster);
  if (m.trial && !dl.prefs.reports.some((k) => k !== 'evidence')) dl.prefs.reports = ['slip'];
  renderDl();
  document.getElementById('dl-title')?.focus();
}
function closeDl() { app.ui.dl = null; dlCache = null; renderDl(); }
function dlSelect(test) {
  const m = dlModel();
  app.ui.dl.selected = m.roster.flatMap((g) => g.students.filter(test).map((x) => x.key));
  renderDl();
}
function dlPrefs(fn) {
  const m = dlModel();
  const p = { ...app.ui.dl.prefs, reports: [...app.ui.dl.prefs.reports], formats: [...app.ui.dl.prefs.formats], subjects: [...app.ui.dl.prefs.subjects] };
  fn(p, m);
  const order = m.stats.map((x) => x.subject);
  p.subjects = [...new Set(p.subjects)].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  app.ui.dl.prefs = p;
  renderDl();
}
/** 按「下載」：缺課明細表、各科總表是正式文件，先確認調課單與待處理事項（和各頁直接下載一樣） */
function dlDownload(t) {
  const m = dlModel();
  if (!m?.plan.files.length) return;
  if (m.prefs.reports.some((k) => k !== 'slip' && k !== 'todo') && (!confirmMoves(t) || !confirmOpen(t))) return;
  const scope = app.ui.dl.scope;
  const zipName = zipNameOf(app.data.semester.label ?? '', m.scopeName, m.day, m.trial);
  const school = (format) => {
    const model = schoolSummaryModel(app.data, { rev: app.rev, variant: app.ui.variant, omit: m.plan.omit?.school });
    return format === 'html' ? schoolPrintPage(app.data, model).html : schoolSummaryDocx(app.data, model).bytes;
  };
  const todo = (format) => {
    const list = todoModel(scope === 'school', m.roster[0]?.cls);
    if (!list) throw new Error('還不能計算，無法產生待處理清單');
    return (format === 'docx' ? renderTodoDocx : renderTodoXlsx)({ ...list, omit: m.plan.omit?.todo });
  };
  const out = buildDownload(app.data, m.plan, { mode: m.mode, variant: m.variant, today: todayIso(), zipName, school, todo });
  const jobs = [];
  try { const merged = mergedPrint(out.prints, zipName); if (merged) jobs.push(merged); } catch (err) { out.failed.push({ name: 'PDF', message: err.message }); }
  jobs.push(...out.prints.filter((p) => p.html));
  const { prefs, scope: openedFrom } = app.ui.dl;
  app.ui.dl = null; dlCache = null;
  // 學生頁開窗時拿掉的班級總表、全校總表、待處理清單，存檔時留著原本記住的勾選
  if (!readOnlyNow()) change((data) => {
    const keep = openedFrom === 'student' ? downloadPrefs(data).reports.filter((k) => ['class', 'school', 'todo'].includes(k)) : [];
    savePrefs(data, { ...prefs, reports: [...new Set([...prefs.reports, ...keep])] });
  });   // 唯讀的舊學期照樣能下載，只是不記住選擇
  if (out.file) downloadFile(out.file);
  if (out.made || jobs.length) keepPlanProof(m);
  const failed = out.failed.length ? `；${out.failed.length} 份沒有產生：${out.failed.slice(0, 3).map((f) => `${f.name}（${f.message}）`).join('、')}${out.failed.length > 3 ? '…' : ''}` : '';
  const printing = jobs.length ? '列印視窗開了，選「另存為 PDF」' : '';
  const done = out.made ? `已下載 ${out.made} 份${out.made > 1 ? '（一個 zip）' : ''}${printing ? `；${printing}` : ''}` : printing || '沒有產生檔案';
  (out.failed.length || (!out.made && !jobs.length) ? problem : toast)(`${done}${failed}`);
  printPages(jobs);
}

/** 待處理清單的內容（和待處理頁同一份事項）。cross＝跨班（全校／年級範圍）；算不出來回 null */
function todoModel(cross, one) {
  const members = cross ? rangeClasses(app.data, app.ui.range) : [one].filter(Boolean);
  if (!members.length) return null;
  const view = cross ? { id: '__all__', name: '', members } : classView(app.data, one);
  const result = cross ? computeAll(app.data, app.rev, members) : compute(app.data, one, app.rev);
  if (!result || result.error) return null;
  const issues = issuesFor(app, view, result);
  const groupName = new Map(GROUPS);
  const nameOf = new Map(app.data.classes.map((k) => [k.id, k.name]));
  const text = (x) => String(x ?? '').replace(/<[^>]+>/g, '').trim();
  const rows = issues.open.map((x) => {
    const className = nameOf.get(x.classId) ?? '';
    const title = text(x.title);
    return { className, group: groupName.get(x.group) ?? '', title: className && title.startsWith(`${className}：`) ? title.slice(className.length + 1) : title,
      detail: text(x.detail), lines: x.lines.map(text), state: issueState(x) };
  });
  const scopeName = cross ? rangeName(app.data, app.ui) : one?.name ?? '';
  return { title: '零學分檢核待處理清單', scopeName, termLabel: app.data.semester.label ?? '', generatedAtText: todayIso(), rows };
}

/** 待處理清單（設計稿 P02）：列成 Excel */
function downloadTodoList() {
  const list = todoModel(!!app.ui.cross, cls());
  if (!list) { problem('還不能計算，無法產生待處理清單'); return; }
  downloadFile({ bytes: renderTodoXlsx(list), mime: MIME.xlsx, fileName: `待處理清單_${fileNamePart(list.scopeName)}_${todayIso().replace(/-/g, '')}.xlsx` });
  toast(`已產生待處理清單（${list.rows.length} 件）`);
}

function downloadSchoolBundle() {
  const mode = reportModeOf(app);
  const members = rangeClasses(app.data, app.ui.range).filter((x) => canCompute(app.data, x));
  const parts = members.map((cls) => { const result = formalResult(app.data, cls, compute(app.data, cls, app.rev)); return { cls, result, items: result.error ? [] : reportItems(result, { mode, variant: app.ui.variant, scope: 'flagged' }) }; });
  if (!parts.some((p) => p.items.length)) { problem('沒有需要產生報告的科目'); return; }
  const label = `缺課明細表_已達${mode === officialOf(app.data) ? '' : '_參考試算'}`;
  const out = bundleSchool(app.data, parts, ['docx', 'xlsx'], label, rangeName(app.data, app.ui), undefined, new Date(), { mode, summaries: true });
  if (out.count) { downloadFile(out.file); keepProof('缺課明細表', 'evidence', parts.filter((p) => p.items.length).map((p) => ({ classId: p.cls.id, pairs: pairsOf(p.items) })), { mode }); }
  const extra = out.summaryCount ? `，另附總表 ${out.summaryCount} 人` : '';
  (out.failed.length ? problem : toast)(out.failed.length ? `已打包 ${out.classCount} 班 ${out.count} 份${extra}；${out.failed.length} 份自我核對不一致未輸出` : `已打包 ${out.classCount} 班 ${out.count} 份${extra}，每班一個資料夾`);
}

root.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-action]');
  const clicked = e.target.closest('button, a[href], input, select, textarea, [tabindex]') ?? t;
  setClicked(clicked);
  setAnchor(saveFocus(root, clicked));
  // 行事曆檔是剛下載的：支援的瀏覽器直接把選檔視窗開在「下載」資料夾
  const icsInput = e.target.closest('label.btn')?.querySelector('input[data-kind="ics"]');
  if (icsInput && e.target !== icsInput && canStartInDownloads(window)) {
    e.preventDefault();
    const file = await pickFromDownloads(window, { description: '行事曆檔（.ics）', accept: { 'text/calendar': ['.ics'] } });
    if (file === undefined) icsInput.click();
    else if (file) await readImport('ics', [file]).catch((err) => { console.error(err); problem(`發生錯誤：${importError(err).message}`); });
    return;
  }
  if (!t || t.tagName === 'INPUT' || t.tagName === 'SELECT') return;
  const a = t.dataset.action;
  const d = t.dataset;
  const c = cls();
  try {
    if (FORMAL_DOCS.has(a) && blockedByStale(a)) return;
    switch (a) {
      case 'pick-group': await pickAllOf(t); break;
      case 'credit-rules-reset': change((data) => { data.settings.creditRules = null; }); toast('「哪些課沒有學分」已還原預設'); break;
      case 'ui': app.ui[d.key] = d.value; if (['mvIssue', 'mvCls', 'mvKind', 'mvView'].includes(d.key)) app.ui.sheetPin = null; if (d.key === 'ttTool') app.ui.ttSel = ''; if (d.key.startsWith('roll')) { app.ui.rollMenu = null; app.ui.rollAnchor = null; } render(); break;
      case 'ui-toggle': app.ui[d.key] = !app.ui[d.key]; render(); break;
      case 'help-open': app.ui.helpSide = d.v; app.ui.todoSide = false; render(); document.getElementById('help-side-title')?.focus(); break;
      case 'help-close': app.ui.helpSide = ''; render(); break;
      case 'mv-day': app.ui.mvDay = app.ui.mvDay === d.value ? '' : d.value; render(); break;
      case 'mv-ver': app.ui.mvVer = app.ui.mvVer === d.value ? '' : d.value; render(); break;
      case 'print': window.print(); break;
      case 'theme': setTheme(d.value); render(); break;
      case 'narrow-notice-ok': change((data) => { delete data.settings.narrowNotice; }); break;
      case 'denom-notice-ok': change((data) => { delete data.settings.denomNotice; }); break;
      case 'week-notice-ok': change((data) => { delete data.settings.weekNotice; }); break;
      case 'closing-notice-ok': change((data) => { delete data.settings.closingNotice; }); break;
      case 'morning-notice-ok': change((data) => { delete data.settings.morningNotice; }); break;
      case 'open-ask-yes': answerOpen(e); break;
      case 'open-ask-no': app.ui.openAsk = null; render(); break;
      case 'open-ask-list': app.ui.openAsk = null; app.ui.todoSide = true; render(); document.getElementById('todo-side-title')?.focus(); break;
      case 'todo-side-go': app.ui.todoSide = false; if (t.getAttribute('href') === location.hash) render(); break;
      case 'sel-abs': app.ui.selAbs = app.ui.selAbs === d.id ? '' : d.id; render(); break;
      case 'wipe-open': app.ui.wipeFiles = false; app.ui.wipe = { kind: d.kind, manual: false }; render(); break;
      case 'wipe-cancel': app.ui.wipe = null; render(); break;
      case 'wipe-confirm': {
        const { kind, manual } = app.ui.wipe ?? {};
        if (!kind) break;
        const before = JSON.stringify(app.data);
        app.ui.wipe = null;
        change((data) => wipe(data, kind, { includeManual: manual }), { rerender: false });
        app.ui.wipeUndo = { kind, before, rev: app.rev };   // 只有下一步之前可以復原
        render();
        wipeArchive();
        break;
      }
      case 'wipe-undo': {
        const u = app.ui.wipeUndo;
        if (!u || u.rev !== app.rev) break;
        app.ui.wipeUndo = null;
        change(() => { app.data = JSON.parse(u.before); });
        toast('已復原');
        break;
      }
      case 'export-jump': document.querySelector('.export-card')?.scrollIntoView({ block: 'start' }); window.scrollBy(0, -90); document.querySelector('.export-card button:not([disabled])')?.focus({ preventScroll: true }); break;
      // ---------- 批次（#302） ----------
      case 'sel-clear': app.ui.sel = { ...app.ui.sel, [d.list]: [] }; render(); break;
      case 'sel-all': app.ui.sel = { ...app.ui.sel, [d.list]: d.value ? [...new Set([...(app.ui.sel?.[d.list] ?? []), ...d.keys.split(',')])] : (app.ui.sel?.[d.list] ?? []).filter((k) => !d.keys.split(',').includes(k)) }; render(); break;
      // 學生缺曠預警單
      case 'slip-dl': downloadSlip(app.data.classes.find((x) => x.id === d.cls) ?? c, d.student, d.kind, d.mode); break;

      // 設定
      case 'default-restore': change((data) => { data.settings[d.key] = structuredClone(emptyData().settings[d.key]); if (['calRules', 'amLast'].includes(d.key)) syncCalendar(data); }); toast('已還原預設'); break;
      // 本頁還原預設值（使用者 2026-12-30）：確認視窗 → 改 → 復原列
      case 'reset-open': app.ui.resetDlg = d.value; app.ui.resetPick = []; render(); document.querySelector('[data-action="reset-cancel"]')?.focus(); break;
      case 'reset-cancel': app.ui.resetDlg = ''; render(); break;
      case 'reset-backdrop': if (e.target === t) { app.ui.resetDlg = ''; render(); } break;
      case 'reset-confirm': {
        const theme = app.theme;
        const picked = [...(app.ui.resetPick ?? [])];
        const count = resetPlan(app.data, d.value, theme).changes.length + picked.length;
        app.ui.resetDlg = '';
        if (!count) { render(); toast('沒有勾選要清掉的內容'); break; }
        const undo = applyUndoable((data) => applyReset(data, d.value, picked), () => setTheme(theme));
        undo.label = `已還原「${SETTINGS_TABS.find(([k]) => k === d.value)[1]}」頁 ${count} 項`;
        undo.undoText = '復原';
        if (d.value === 'remind') setTheme('system');
        render(); break;
      }
      case 'attcode-add': {
        const code = document.getElementById('new-attcode')?.value.trim();
        const type = document.getElementById('new-atttype')?.value;
        if (!code) { toast('請先填代碼'); break; }
        const clash = ruleConflict(app.data, { kind: 'code', scope: { file: 'attendance' }, match: code, to: type });
        if (clash) { toast(clash); break; }
        change((data) => { saveRule(data, { kind: 'code', scope: { file: 'attendance' }, match: code, to: type }); });
        toast(`已加入：${code}`); break;
      }
      case 'rule-log': app.ui.rulesDlg = { kind: 'log' }; render(); break;
      case 'rule-dlg-close': app.ui.rulesDlg = null; render(); break;
      case 'rule-ask': {
        if (d.act === 'edit') { app.ui.rulesDlg = { kind: 'edit', id: d.id }; render(); break; }
        const act = d.act === 'edit-preview' ? 'edit' : d.act;
        const to = act === 'edit' ? document.getElementById('rule-to').value.trim() : undefined;
        try { app.ui.rulesDlg = { kind: 'confirm', id: d.id, act, to, impact: ruleImpact(app.data, d.id, act, to) }; render(); }
        catch (err) { problem(err.message); }
        break;
      }
      case 'rule-apply': { const dlg = app.ui.rulesDlg; app.ui.rulesDlg = null; change((data) => { applyRuleChange(data, dlg); }); break; }
      case 'rules-export': {
        const url = URL.createObjectURL(new Blob([JSON.stringify(exportRules(app.data), null, 2)], { type: 'application/json' }));
        const a = Object.assign(document.createElement('a'), { href: url, download: `0學分-修正規則-${todayIso()}.json` });
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        break;
      }
      case 'attcode-del': change((data) => { removeRule(data, rulesOf(data).find((r) => r.kind === 'code' && !r.scope.classKey && r.match === d.code)?.id); }); break;
      case 'settings-reset': if (!armed('settings-reset')) break; change((data) => { data.settings.modeRules = { broad: [...DEFAULT_MODE_RULES.broad], loose: [] }; }); break;
      case 'marktype-add': {
        const name = val('new-marktype').trim();
        if (!name) return;
        const key = `custom_${Date.now().toString(36)}`;
        change((data) => { data.settings.markTypes = { ...data.settings.markTypes, [key]: name }; });
        toast(`已新增「${name}」，預設照常上課；要扣請在上面的表勾選`); break;
      }
      case 'marktype-del': if (!armed(`marktype-del:${d.type}`)) break; change((data) => {
        const { [d.type]: _, ...rest } = data.settings.markTypes; data.settings.markTypes = rest;
        for (const m of ['broad', 'loose']) data.settings.modeRules[m] = data.settings.modeRules[m].filter((k) => k !== d.type);
      }); break;

      // 缺課明細表
      case 'report': {
        if (!officialOnly() || !confirmMoves(t) || !confirmOpen(t)) break;
        const result = compute(app.data, c, app.rev);
        try {
          const out = subjectReport(app.data, c, result, d.student, d.subject, undefined, { mode: reportModeOf(app) });
          downloadFile(out[d.kind]);
          keepProof('缺課明細表', 'evidence', [{ classId: c.id, pairs: [[d.student, d.subject]] }], { mode: reportModeOf(app) });
          toast(`已產生 ${out[d.kind].fileName}（自我核對 ${out.model.checks.length} 項皆一致）`);
        } catch (err) { problem(err.message); }
        break;
      }
      case 'report-bundle': {
        if (!officialOnly() || !confirmMoves(t) || !confirmOpen(t)) break;
        if (d.scope === 'school') { downloadSchoolBundle(); break; }
        const result = compute(app.data, c, app.rev);
        downloadBundle(c, result, d.scope, d.student, ['docx', 'xlsx'], undefined);
        break;
      }

      // 缺課達 1/3 總表（每生或全班）
      case 'report-summary': {
        if (!confirmMoves(t) || !confirmOpen(t)) break;
        const result = compute(app.data, c, app.rev);
        try {
          const out = summaryReport(app.data, c, result, d.scope === 'student' ? d.student : undefined, { mode: reportModeOf(app) });
          downloadFile(out[d.kind]);
          keepProof('各科總表', 'summary', [{ classId: c.id, ...(d.scope === 'student' ? { students: [d.student] } : {}) }], { mode: reportModeOf(app) });
          toast(`已產生 ${out[d.kind].fileName}（${out.model.rows.length} 科次）`);
        } catch (err) { problem(err.message); }
        break;
      }

      // 自訂下載（清單第 22 項）
      case 'dl-open-dialog': openDl(d.scope, d.cls, d.student); if (d.report) { app.ui.dl.prefs = { ...app.ui.dl.prefs, reports: [d.report] }; renderDl(); } break;   // 首頁常用下載：只這次預選，不改記住的勾選
      case 'dl-backdrop': if (e.target === t) closeDl(); break;
      case 'dl-close': closeDl(); break;
      case 'dl-all': dlSelect(() => !!d.value); break;
      case 'dl-over': dlSelect((s) => s.over.length > 0); break;
      case 'dl-open': { const open = new Set(app.ui.dl.open ?? []); if (open.has(d.cls)) open.delete(d.cls); else open.add(d.cls); app.ui.dl.open = [...open]; renderDl(); break; }
      case 'dl-others': app.ui.dl.others = true; renderDl(); break;
      case 'dl-moresubj': app.ui.dl.moreSubj = true; renderDl(); break;
      case 'dl-sall': dlPrefs((p, m) => { p.subjects = d.value ? m.stats.map((x) => x.subject) : []; }); break;
      case 'dl-go': dlDownload(t); break;
      case 'dl-itembox': {
        e.preventDefault();   // 開合自己記，重畫後才照舊
        const open = new Set(app.ui.dl.openItems ?? [REPORT_ORDER.find((k) => dlModel().prefs.reports.includes(k))]);
        if (open.has(d.kind)) open.delete(d.kind); else open.add(d.kind);
        app.ui.dl.openItems = [...open]; renderDl(); break;
      }
      case 'dl-items': dlPrefs((p) => { p.omit = { ...p.omit, [d.kind]: d.value ? [] : itemKeys(d.kind) }; }); break;

      // 缺課明細表：選擇項目面板
      case 'pick-open': app.ui.pick = { scope: d.scope, student: d.student ?? '', subject: d.subject ?? '' };
        if (!app.ui.pickModeSet) { app.ui.pickMode = Array.isArray(app.data.settings.reportSections) ? 'custom' : 'full'; }
        render(); document.getElementById('pick-title')?.focus(); break;
      case 'pick-close': app.ui.pick = null; render(); break;
      case 'pick-subj-all': if (app.ui.pick) { app.ui.pick.off = d.value ? [] : pickChoices(); render(); } break;
      case 'pick-mode': app.ui.pickMode = d.value; app.ui.pickModeSet = true; render(); break;
      case 'pick-all': change((data) => { data.settings.reportSections = d.value === '1' ? REPORT_SECTIONS.map((x) => x.key) : []; }); break;
      case 'pick-download': {
        if (!officialOnly() || !confirmMoves(t) || !confirmOpen(t)) break;
        const p = app.ui.pick;
        const kinds = [app.ui.pickWord !== false ? 'docx' : null, app.ui.pickExcel !== false ? 'xlsx' : null].filter(Boolean);
        const sections = pickedSections(app);
        const result = compute(app.data, c, app.rev);
        if (p.scope === 'subject') {
          try {
            const out = subjectReport(app.data, c, result, p.student, p.subject, sections, { mode: reportModeOf(app) });
            kinds.forEach((k, i) => setTimeout(() => downloadFile(out[k]), i * 400));
            if (kinds.length) keepProof('缺課明細表', 'evidence', [{ classId: c.id, pairs: [[p.student, p.subject]] }], { mode: reportModeOf(app) });
            toast(`已產生${out.model.edition.label}：${kinds.map((k) => out[k].fileName).join('、')}（自我核對 ${out.model.checks.length} 項皆一致）`);
          } catch (err) { problem(err.message); break; }
        } else if (!downloadBundle(c, result, p.scope, p.student, kinds, sections, pickedSubjects(p, pickChoices()))) break;
        app.ui.pick = null; render(); break;
      }
      case 'apply-undo': undoApply(); break;
      case 'apply-undo-close': app.ui.undo = null; render(); break;
      // 頂部 0 學分檢核對象：先開摘要浮層
      case 'page-top': window.scrollTo({ top: 0, behavior: 'smooth' }); break;
      // 第 1、8 項：頁內的班級清單點一班＝把頁首「目前查看」切到那一班；「改看全校」切回全校
      case 'pick-class': if (app.data.classes.some((x) => x.id === d.id)) { narrowTo(d.id); app.ui.ttVersion = ''; app.ui.ttSel = ''; } render(); break;
      case 'rules-default': change((data) => {
        data.settings.modeRules = structuredClone(emptyData().settings.modeRules);
        if (data.settings.calRules) delete data.settings.calRules.activity;
        syncCalendar(data);
      }); toast('「不上課的類別」已還原預設值'); break;
      case 'projection': setProjection(!projectionOn()); render(); break;
      case 'view-school': leaveHomeStudent(); app.ui.cross = true; app.ui.range = null; app.ui.scopeNote = ''; render(); break;
      case 'todo-school': 
        app.ui.cross = true; app.ui.range = null; app.ui.scopeNote = '';
        if (['student', 'subject'].includes(parseRoute().name)) location.hash = '#/todo'; else render();
        break;
      case 'crumb-settings': e.preventDefault(); app.ui.setTab = 'rules'; render(); break;
      case 'close-menu': app.ui.stepMenu = false; if (t.tagName !== 'A' || t.getAttribute('href') === location.hash) render(); break;
      case 'slip-all': downloadSlips(c, d.students.split(','), d.mode); break;
      case 'slip-school': downloadSchoolSlips(d.students.split(',').filter(Boolean), d.mode); break;
      case 'summary-school': if (confirmMoves(t) && confirmOpen(t)) downloadSchoolSummaries(); break;
      case 'school-summary': if (confirmMoves(t) && confirmOpen(t)) downloadSchoolSummary(d.kind); break;
      case 'todo-export': downloadTodoList(); break;
      default: if (Object.hasOwn(CLICK, a)) await CLICK[a]({ t, d, c, e, a });
    }
  } catch (err) {
    if (err instanceof ReadOnlyError) { problem(err.message); render(); return; }
    console.error(err);
    problem(`發生錯誤：${err.message}`);
  }
});

// 點浮層以外的地方就收起。只拿掉浮層、不重畫：重畫會把正要打開的選單換掉
document.addEventListener('click', (e) => {
  if (!e.target.isConnected) return;
  if (app.ui.termMenu && !e.target.closest('.term-wrap')) {
    app.ui.termMenu = false;
    document.querySelector('.term-pop')?.remove();
    document.querySelector('.term-btn')?.setAttribute('aria-expanded', 'false');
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

// #303：頁首「更多 ▾」點外面或按 Esc 收起
const closeMore = (keep) => document.querySelectorAll('details.head-more[open]').forEach((d) => { if (!d.contains(keep)) d.open = false; });
document.addEventListener('click', (e) => closeMore(e.target));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMore(null); });
window.addEventListener('resize', () => fitCrumbs(document));

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (app.ui.rollMenu || app.ui.rollAnchor) { app.ui.rollMenu = null; app.ui.rollAnchor = null; render(); return; }
  if (app.ui.movesAsk) { app.ui.movesAsk = null; render(); }
  else if (app.ui.origAccept) { app.ui.origAccept = null; render(); }
  else if (app.ui.verdictLog) { app.ui.verdictLog = false; render(); }
  else if (app.ui.orig) { app.ui.orig = null; render(); }
  else if (app.ui.proof) { app.ui.proof = null; render(); }
  else if (app.ui.attWipe) { app.ui.attWipe = false; render(); }
  else if (app.ui.rosterWipe) { app.ui.rosterWipe = false; render(); }
  else if (app.ui.verDlg) { app.ui.verDlg = null; render(); }
  else if (app.ui.openAsk) { app.ui.openAsk = null; render(); }
  else if (app.ui.resetDlg) { app.ui.resetDlg = ''; render(); }
  else if (app.ui.dl) closeDl();
  else if (app.ui.folderAsk) closeFolderAsk();
  else if (app.ui.termWiz) { app.ui.termWiz = null; app.ui.termWizBase = null; render(); }
  else if (app.ui.termMenu) { app.ui.termMenu = false; render(); document.querySelector('.term-btn')?.focus(); }
  else if (Object.values(app.ui.imp ?? {}).some(Boolean)) closeImport();
  else if (app.ui.calForm) { app.ui.calForm = null; render(); }
  else if (app.ui.fxDate) { app.ui.fxDate = null; render(); }
  else if (app.ui.fxNew) { app.ui.fxNew = null; render(); }
  else if (app.ui.dedDel) { app.ui.dedDel = ''; render(); }
  else if (app.ui.mvOpen) { app.ui.mvOpen = false; render(); }
  else if (app.ui.pick) { app.ui.pick = null; render(); }
  else if (app.ui.drawer) { app.ui.drawer = null; render(); }
  else if (app.ui.peek) { app.ui.peek = null; render(); }
  else if (app.ui.ttSel && parseRoute().name === 'timetable') { app.ui.ttSel = ''; render(); }
  else if (app.ui.todoAt) { app.ui.todoAt = ''; render(); }
  else if (app.ui.stepMenu) { app.ui.stepMenu = false; render(); }
  else if (app.ui.helpSide) { app.ui.helpSide = ''; render(); }
  else if (app.ui.todoSide) { app.ui.todoSide = false; render(); }
});

// 拖曳刷格（滑鼠與觸控筆）：一次拖曳＝一批，放開時才寫入並重繪；觸控改用點選（拖曳要留給捲動）
let stroke = null;
let hoverCell = null;   // 滑鼠停著的補登格（停著按 1～9 直接套用）
root.addEventListener('mouseover', (e) => { const b = e.target.closest?.('[data-action="roll-cell"]'); hoverCell = b && !b.disabled ? rollCellOf(b) : null; });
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

// 打字中的欄位
root.addEventListener('input', (e) => applyInput(e.target));
function applyInput(t) {
  const a = t.dataset?.action;
  switch (a) {
      case 'dl-q': 
        if (app.ui.dl) app.ui.dl.q = t.value;
        debounce(renderDl, 150);
        break;
      default: if (Object.hasOwn(INPUT, a)) INPUT[a]({ t, a });
  }
}

root.addEventListener('change', (e) => applyChange(e.target));
// 使用前同意：勾了才能按「同意並開始使用」
root.addEventListener('change', (e) => { if (e.target.id === 'consent-check') document.getElementById('consent-ok').disabled = !e.target.checked; });
// 匯入預覽「和前一版不同的地方」：記住使用者開合過的班，重畫（改日期、選取代或保留）後照舊
root.addEventListener('toggle', (e) => {
  const key = e.target.dataset?.diff;
  if (key) app.ui.impDiffOpen = { ...app.ui.impDiffOpen, [key]: e.target.open };
  const sheet = e.target.dataset?.sheet;
  if (sheet) {
    app.ui.sheetOpen = { ...app.ui.sheetOpen, [sheet]: e.target.open };
    if (!e.target.open) app.ui.sheetPin = null;
  }
}, true);
root.addEventListener('click', (e) => { input.shiftDown = e.shiftKey; }, true);
/** 一個方塊或欄位改了：照它的 data-action 處理（全選時也逐個走這裡） */
async function applyChange(t) {
  const a = t.dataset?.action;
  if (!a) return;
  setAnchor(saveFocus(root, t));
  const d = t.dataset;
  const c = cls();
  try {
    switch (a) {
      case 'ui-check': app.ui[d.key] = t.checked; render(); break;
      case 'sel-box': {
        const order = [...root.querySelectorAll(`[data-action="sel-box"][data-list="${d.list}"]`)].map((x) => x.dataset.key);
        app.ui.sel = toggleSel(app.ui.sel, d.list, d.key, t.checked, { last: input.shiftDown && app.ui.selLast?.list === d.list ? app.ui.selLast.key : '', order });
        app.ui.selLast = { list: d.list, key: d.key }; render(); break;
      }
      case 'dl-st': case 'dl-cls': {
        const m = dlModel();
        const keys = a === 'dl-st' ? [d.key] : (m.roster.find((g) => g.cls.id === d.cls)?.students ?? []).map((x) => x.key);
        const sel = new Set(app.ui.dl.selected);
        for (const k of keys) { if (t.checked) sel.add(k); else sel.delete(k); }
        app.ui.dl.selected = [...sel]; renderDl(); break;
      }
      case 'dl-rep': case 'dl-fmt': case 'dl-subj': dlPrefs((p) => {
        const field = { 'dl-rep': 'reports', 'dl-fmt': 'formats', 'dl-subj': 'subjects' }[a];
        const set = new Set(p[field]); const k = a === 'dl-subj' ? d.subj : d.key;
        if (t.checked) set.add(k); else set.delete(k);
        p[field] = a === 'dl-subj' ? [...set] : ({ reports: REPORT_ORDER, formats: FORMAT_ORDER })[field].filter((x) => set.has(x));
      }); break;
      // 改「指定科目」又還沒勾過：先勾已選學生超標的科目（沒有就勾全部有人超標的）
      case 'dl-smode': dlPrefs((p, m) => {
        p.subjectMode = t.value;
        if (t.value !== 'pick' || p.subjects.length) return;
        const sel = new Set(app.ui.dl.selected);
        const mine = m.roster.flatMap((g) => g.students.filter((x) => sel.has(x.key)).flatMap((x) => x.over));
        p.subjects = mine.length ? mine : m.stats.filter((x) => x.over).map((x) => x.subject);
      }); break;
      case 'dl-split': dlPrefs((p) => { p.split = t.value; }); break;
      case 'dl-byclass': dlPrefs((p) => { p.byClass = t.value === '1'; }); break;
      case 'dl-item': dlPrefs((p) => {
        const off = new Set(p.omit?.[d.kind]);
        if (t.checked) off.delete(d.key); else off.add(d.key);
        p.omit = { ...p.omit, [d.kind]: [...off] };
      }); break;
      case 'pick-format': app.ui[d.key] = t.checked; render(); break;
      case 'pick-subj': if (app.ui.pick) { const off = new Set(app.ui.pick.off ?? []); if (t.checked) off.delete(d.key); else off.add(d.key); app.ui.pick.off = [...off]; render(); } break;
      case 'pick-sec': change((data) => {
        const on = new Set(customSections(data));
        if (t.checked) on.add(d.key); else on.delete(d.key);
        data.settings.reportSections = REPORT_SECTIONS.map((x) => x.key).filter((k) => on.has(k));
      }); break;
      case 'ui-input': app.ui[d.key] = t.value; if (d.key === 'ttDate') app.ui.ttSel = ''; render(); break;
      case 'class-switch': {
        app.ui.sheetPin = null; app.ui.sheetOpen = {};
        leaveHomeStudent();
        app.ui.scopeNote = '';   // 自己從頁首換的，不用再提示
        app.ui.range = null;
        app.ui.creditFrom = null;
        app.ui.ttVersion = ''; app.ui.ttSel = ''; app.ui.selAbs = '';
        if (t.value === '__all__' || t.value.startsWith('__grade:')) {
          app.ui.cross = true;
          app.ui.range = t.value === '__all__' ? null : { grade: Number(t.value.slice(8)) };
          if (['student', 'subject'].includes(parseRoute().name)) location.hash = '#/overview'; else render();
          break;
        }
        app.ui.cross = false;
        if (t.value.startsWith('school:')) {
          // 全校課表裡還沒有班級資料的班：建立班級資料（預設整班檢核），名冊之後照第 1 步匯入
          change((data) => { data.currentClassId = ensureClassRecord(data, t.value.slice(7)).id; }, { rerender: false });
          if (!['timetable', 'calendar', 'moves'].includes(parseRoute().name)) location.hash = '#/timetable';
          render(); break;
        }
        app.data.currentClassId = t.value;
        if (app.ui.leaveText?.trim()) refreshLeavePreview();
        if (['student', 'subject'].includes(parseRoute().name)) location.hash = '#/overview'; else render(); break;
      }
      case 'rule': {
        // 勾「開學典禮」「學生活動」和判讀規則衝突：以勾選為準，關掉「學校活動一律照常上課」
        const overrides = t.checked && ['opening', 'activity'].includes(d.type) && calRulesOf(app.data.settings).activity;
        change((data) => {
          const list = new Set(overrides ? modeRulesOf(data)[d.mode] : data.settings.modeRules[d.mode]);
          if (t.checked) list.add(d.type); else list.delete(d.type);
          data.settings.modeRules = { ...data.settings.modeRules, [d.mode]: [...list] };
          if (overrides) { data.settings.calRules = { ...(data.settings.calRules ?? {}), activity: false }; syncCalendar(data); }
        });
        if (overrides) toast('以你的勾選為準：已關閉判讀規則「學校活動一律照常上課」');
        break;
      }
      case 'set': 
        change((data) => { data.settings[d.key] = t.value; }); break;
      case 'set-check': change((data) => { data.settings[d.key] = t.checked; }); break;
      case 'counted-period': change((data) => {
        // 第 15 項：計入節次；和預設（第 1～7 節）相同時存 null
        const on = new Set(countedPeriodsOf(data.settings));
        if (t.checked) on.add(Number(d.p)); else on.delete(Number(d.p));
        const list = [...on].sort((a, b) => a - b);
        data.settings.countedPeriods = list.length && JSON.stringify(list) !== JSON.stringify([...DEFAULT_COUNTED_PERIODS]) ? list : null;
      }); break;
      case 'credit-kw': change((data) => { setCreditKeywords(data.settings, t.value); }); break;
      case 'sem-credit': change((data) => { setSemesterCredits(data.settings, d.key, t.value); }); break;
      case 'delivery-markers': change((data) => {
        const list = parseKeywords(t.value);
        data.settings.deliveryMarkers = list.join() === DELIVERY_MARKERS.join() ? null : list;
      }); break;
      case 'warning-note': change((data) => { data.settings.warningNote = cleanSchoolNote(t.value); }); break;
      case 'reset-pick': { const rest = (app.ui.resetPick ?? []).filter((x) => x !== d.id); app.ui.resetPick = t.checked ? [...rest, d.id] : rest; break; }
      case 'set-num': change((data) => { data.settings[d.key] = numberSetting(d.key, t.value); }); break;
      case 'am-last': change((data) => { data.settings.amLast = Number(t.value); }); break;
      case 'near': { const [n, den] = t.value.split('/').map(Number); change((data) => { data.settings.near = { numerator: n, denominator: den }; }); toast(`「預警」改成 ${n}/${den}，「提醒」跟著調成 ${n}/${den + 1}`); break; }
      case 'final-wait': change((data) => { const w = { ...waitOf(data.settings) }; if (d.key === 'n') w.n = Math.min(366, Math.max(0, Math.round(Number(t.value) || 0))); else w.unit = t.value; data.settings.finalWait = w; }); break;
      case 'operator': change((data) => { data.operator = t.value.trim(); }); break;
      case 'rules-file': {
        const f = t.files?.[0];
        t.value = '';
        if (!f) break;
        try {
          let file;
          try { file = JSON.parse(await f.text()); } catch { file = null; }
          const draft = structuredClone(app.data);
          const result = importRules(draft, file);
          app.ui.rulesDlg = { kind: 'imported', result };
          change((data) => { data.rules = draft.rules; data.rulesLog = draft.rulesLog; });
        } catch (err) { problem(err.message); }
        break;
      }

      case 'wipe-files': { app.ui.wipeFiles = t.checked; render(); break; }
      case 'wipe-manual': { if (app.ui.wipe) app.ui.wipe.manual = t.checked; render(); break; }
      default: if (Object.hasOwn(CHANGE, a)) await CHANGE[a]({ t, d, c, a });
    }
  } catch (err) {
    if (err instanceof ReadOnlyError) { problem(err.message); render(); return; }
    console.error(err);
    problem(`發生錯誤：${err.message}`);
  }
}
const DROP_HINT = 'drop-hint';
function showDropHint(on) {
  const el = document.getElementById(DROP_HINT);
  if (!on) { el?.remove(); return; }
  if (el) return;
  const box = document.createElement('div');
  box.id = DROP_HINT; box.className = 'dialog-back no-print'; box.setAttribute('aria-hidden', 'true');
  box.style.pointerEvents = 'none';   // 不擋住底下的 dragover／drop
  box.innerHTML = String(html`<section class="dialog"><header><h2>放開滑鼠就匯入</h2><span class="small muted">調課單、缺曠檔可以一次放多個，也可以兩種一起放；課表、行事曆、備份檔一次一個。會先出預覽，按套用前不改動資料。</span></header></section>`);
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
  const fail = (err) => { console.error(err); problem(`發生錯誤：${importError(err).message}`); };
  // 拖進來的是資料夾：items 只在事件當下讀得到，要先取出來
  const entries = [...(e.dataTransfer.items ?? [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (entries.some((x) => x.isDirectory)) {
    if (!app.data || modalDialog()) { problem(app.data ? '請先關閉目前的視窗，再把資料夾拖進來' : '請先建立或開啟資料，再把資料夾拖進來匯入'); return; }
    filesFromEntries(entries).then(readImportFolder).catch(fail);
    return;
  }
  const files = [...e.dataTransfer.files];
  if (files.length) dropImport(files).catch(fail);
});

// ---------- 啟動 ----------
(async function start() {
  setTheme(readTheme());
  if (supportsFolderAccess()) app.recalled = await recallFolder().catch(() => null);
  render();
  window.zccBooted?.();
  watchForUpdate({ current: ENGINE_VERSION, box: document.getElementById('update-bar') });
})();

export { app, normalizeLeaveType };
