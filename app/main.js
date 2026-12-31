// 0 學分檢核小幫手：網頁介面入口（純前端，資料只存在使用者電腦）
import { toggleSel } from './batch.js';
import { errorHelp } from './errorhelp.js';
import { importError } from '../src/import/common.js';
import { parserStamp, sha256Hex } from '../src/import/rev.js';
import { remindFor, DEFAULT_COUNTED_PERIODS, DELIVERY_MARKERS } from '../src/constants.js';
import { importers, ENGINE_VERSION, DEFAULT_MODE_RULES, halfDayPeriods, normalizeLeaveType } from '../src/index.js';
import { appFoot } from './foot.js';
import { copyrightView } from './copyright.js';
import { consentDialog, hasConsent, saveConsent } from './consent.js';
import { FolderStore, AutoSaver, supportsFolderAccess, pickFolder, rememberFolder, recallFolder, forgetFolder, downloadData, readDataFile, unwrap, unsavedCount, needsSwitchConfirm, termFileName, listTermFiles, migrateLegacyFile, DATA_FILE } from './storage.js';
import { EditLock, editKey } from './tablock.js';
import { dataTermKey, termKey, parseTermKey, longName, carryOver, termPrompt, suggestTerm, isReadOnly, readOnlySafe, snoozeUntil } from './terms.js';
import { termMenu, termSheetRows, termPromptBar, readOnlyBar, termWizard } from './views/termview.js';
import { dataSummary, readFolder, applyFolderChoice } from './folder.js';
import { folderDialog } from './views/folderview.js';
import { setupView } from './views/setup.js';
import { useSchoolClassOrder } from './dashboard.js';
import { homeModel } from './home.js';
import { homeView } from './views/home.js';
import { projectionOn, setProjection, studentNames, applyProjection } from './projection.js';
import { homeroomOf } from './homeroom.js';
import { emptyData, normalizeData, migrationNoteOf, newClass, applyLeaveRecords, attendanceOf, compute, computeAll, canCompute, uid, addDays, allMarkTypes, classView, classKeyOf, ensureSchoolClass, marksOf, trackedStudents, trackedClasses, toggleImportedMajor, formalResult, emptySchool, movesConfirmed, movesSignature, countedPeriodsOf, syncCalendar, modeRulesOf, subjectOrder, timetableOf, numberSetting, setActualCourse } from './model.js';
import { calRulesOf } from '../src/calendar-rules.js';
import { CAL_RULES } from '../src/calendar-rules.js';
import { applyTimetableImport, applyCalendarImport, calendarImportChanges, confirmPendingMove, confirmPendingGroup, confirmMoveWithGroup, setMovesCancelled, cancelMoves, cancelPendingSheet, fixPendingMove, toggleKeepMove, leftoverMovesOf, defaultTimetableChoice, timetablePublishDate, copyVersion, ensureClassRecord, fillVersionDates, deleteMove, rememberedAccepts, calendarForSemester, forgetAlias, rejectPendingMoves, applyTimetableFiles, loadData, fileDigest, periodTimesOf, periodTimeNote, refreshResumes, deleteClassVersion, logMove } from './school.js';
import { classRulesOf, exportRules, importRules, removeRule, ruleConflict, ruleStamp, rulesOf, saveRule } from './rules.js';
import { trackDecisions, setMajorReview, isReviewed, addWarning, addAppeal, removeRecord, dropStudentRecords } from './decisions.js';
import { basisFor } from './basis.js';
import { decisionRows, decisionCsv } from './decisionlist.js';
import { finalChecks, finalFacts, finalize, unfinalize, canFinalize, lockedFinal, waitOf } from './final.js';
import { applyRuleChange, ruleImpact } from './views/myrules.js';
import { demoData } from './demo.js';
import { watchForUpdate } from './update.js';
import { versionsByDate } from './credits.js';
import { html, raw, icon, fmtDate, periodLabel, todayIso, verdictView, officialOf, reportModeOf, freshUi, resetUi, joinArrows, saveFocus, findFocus, focusablesIn, initialFocusIn, tabTarget } from './ui.js';
import { overviewView, isClassHold, seatName } from './views/overview.js';
import { todoView } from './views/todo.js';
import { issuesFor, finalStatus, issueStep, issueHref, issueState, GROUPS } from './issues.js';
import { askable, sheetKeys, suggestedKeys, sheetCauses, groupOf } from './views/mvreview.js';
import { wipeDialog, rosterWipeDialog, rosterWipeScope, attendanceWipeDialog } from './views/wipe.js';
import { wipe, wipeRoster } from './wipe.js';
import { subjectView } from './views/subject.js';
import { studentView } from './views/student.js';
import { timetableView } from './views/timetable.js';
import { versionDialog } from './views/tt-versions.js';
import { schoolVersions, versionAt, startError, setVersionStart, removeSchoolVersion } from './tt-versions.js';
import { ttSnapshot, ttEntry, ttRevert } from './tt-undo.js';
import { calendarLinks } from './gcal.js';
import { canStartInDownloads, pickFromDownloads } from './pickfile.js';
import { expandArchives, isArchiveName } from '../src/import/archive.js';
import { scanFolder, defaultFolderChoice, folderQueue, filesFromEntries } from './folderimport.js';
import { pendKey, pendSource, ackPending, deletePending, restorePending, dismissMoveNotice, confirmReadIssues } from './pending.js';
import { settingsView, SETTINGS_TABS } from './views/settings.js';
import { resetPlan, applyReset } from './settings-reset.js';
import { classesView, parseRoster, fillSeats, skipExisting, rosterIssues } from './views/classes.js';
import { importDialog, timetableSkipReason } from './views/importview.js';
import { calendarView } from './views/calendar.js';
import { syncFixed, fixedRows, setFixedDates, semesterDateEdited, removeFixedItem, restoreFixedItems, addFixedItem, isRange, termOf } from './fixed.js';
import { termRange } from '../src/fixed-events.js';
import { refKey, schoolEntries, formPreview } from './views/deductions.js';
import { ALL_PERIODS, formEntry, quickPressed, pickScope, saveEntry, deleteEntry, adoptEntry, checkValues, setActual, restoreEntry, entriesForClass, batchPending, batchSetActual, batchSetGrades, takeKey, untakeEntry } from './calendar-list.js';
import { movesView, manualValue, weekdayNote } from './views/moves.js';
import { manualCheck, sideNote, goBlock } from './views/movecheck.js';
import { leaveView } from './views/leave.js';
import { rollView, weekModel, fullDiff } from './views/roll.js';
import { PRESENT, RESET, BRUSHES, overlayOf, baseCodes, cellKey, effectiveCode, sameCode, planBrush, strokeMode, toEvents, undoLast, diffCsv, parseSeats, planCopyWeek, planCopyUntil, rectCells } from './roll.js';
import { nextTrail, locBar, fitCrumbs } from './trail.js';
import { crumbsFor, STUDENT_TABS } from './crumbs.js';
import { enhanceWideTables, watchWideTables } from './widetable.js';
import { measureSticky, watchSticky } from './stickylist.js';
import { flowNav, flowMobile, stepMenu, todoButton, todoSide, openAskDialog, stepHead, scopeText, classSelect, themeSwitch, helpSide } from './views/shell.js';
import { rangeClasses, rangeName } from './views/rangecard.js';
import { flowStatus, stepOfRoute, STEPS, hasAbsenceData } from './flow.js';
import { parseLeavePaste, toAbsences, makeResolver, rowEffect } from './leavepaste.js';
import { undoBar } from './views/undo.js';
import { movesAskDialog } from './views/movesconfirm.js';
import { originalsDialog, staleNote } from './views/originals.js';
import { buildProof, hashText, sourcesOf, replayProof, findByPrint, proofLabel } from './proof.js';
import { clearArchive, saveOriginal, saveProof, listProofs, loadProofData, checkOriginals, isProof } from './proofstore.js';
import { proofDialog } from './views/proofs.js';
import { localDay } from '../src/date.js';
import { currentVerdicts, sourceSignature, updateVerdicts, acknowledgeVerdicts, verdictChanges } from './verdicts.js';
import { verdictLogDialog } from './views/verdictcard.js';
import { staleReason, acceptStale, markChecked, compareOriginals, missingFiles, applyChoices, previewImpact, sourceNames, diffRows, storedReading } from './originals.js';
import { columnsState, columnsPicked } from './readcols.js';
import { rememberName, rememberNameEdit, confirmSameName, withFixes } from './attendance.js';
import { noChoices, ruleChoices, rememberPicks, toggleRule, pickClass, pickSame, pickCode, keepPick, rosterAliases, rememberRosterPicks, noReadPicks, readOptions, rememberReadPicks, readFilesOf, rosterRuleUse, skipCount } from './rulepicks.js';
import { logRosterUse } from './ruleuse.js';
import { startText } from '../src/import/clean.js';
import { MULTI_KINDS, KIND_NAME, readAttendance, prepareAttendance, applyAttendanceBatch, previewMoves, applyMovesBatch, kindsForDrop, readTimetable, readMoves, readRoster, planDrop, rosterCandidates, addRoster, applyVacantSeats, rosterFileCandidates, defaultRosterChoice, rosterProblemsFor, levelSnapshot, newlyFlagged, noChangeText } from './importbatch.js';
import { subjectReport, bundleReports, bundleSchool, summaryReport, reportItems, schoolSummaryModel, schoolSummaryDocx, schoolPrintPage, printPages, printSchoolSummary, reportDatesText } from './report.js';
import { MODE_LABELS } from '../src/constants.js';
import { dataDates, dataDatesText } from './datadates.js';
import { formatShortDate } from '../src/report/model.js';
import { pmText } from '../src/wording.js';
import { reportPickView, customSections, pickedSections, pickedSubjects } from './views/reportpick.js';
import { REPORT_SECTIONS } from '../src/report/index.js';
import { downloadFile, buildWarningSlip, renderWarningDocx, renderWarningXlsx, MIME, fileNamePart, createZip, renderTodoXlsx, renderTodoDocx } from '../src/report/index.js';
import { itemKeys } from '../src/report/items.js';
import { daySlots } from '../src/index.js';
import { creditsInput, setCreditKeywords, setSemesterCredits, parseKeywords } from './credits.js';
import { cleanSchoolNote } from '../src/report/warning.js';
import { pickState, pickCountText } from './pickall.js';
import { downloadDialog } from './views/downloaddlg.js';
import { REPORT_KINDS, FORMATS, mergedPrint, downloadPrefs, savePrefs, dialogRoster, overKeys, onlyStudent, subjectStats, planDownload, planSummary, buildDownload, zipNameOf, studentKey } from './download.js';

const root = document.getElementById('app');
const app = {
  data: null, rev: 0,
  mode: null,              // 'folder' | 'manual' | 'demo'
  store: null, saver: null,
  save: { state: 'idle' }, manualDirty: 0,
  recalled: null,          // 上次的資料夾（待重新允許）
  ui: freshUi(),
  // 第 21 項：學期切換
  terms: [],               // 資料夾裡的學期檔（新的在前）
  termKey: null,           // 範例、手動存檔模式目前的學期（資料夾模式看 store.term）
  demoTerms: null,         // 範例模式：分頁裡的各學期資料 Map
  unlocked: new Set(),     // 這次解除唯讀的舊學期（不存檔，重新打開又唯讀）
  otherTab: false,         // 另一個分頁正在編輯這個資料檔，這裡只能看（#323）
};

// ---------- 學期（第 21 項） ----------
/** 目前開著的學期（115-1） */
function curTerm() {
  if (!app.data) return '';
  if (app.mode === 'folder' && app.store?.term) return app.store.term;
  return app.termKey ?? dataTermKey(app.data);
}
/** 有哪些學期（新的在前） */
function termKeys() {
  const cur = curTerm();
  const keys = app.mode === 'folder' ? app.terms : app.mode === 'demo' ? [...(app.demoTerms?.keys() ?? [])] : [];
  const n = (k) => { const t = parseTermKey(k); return t ? t.year * 10 + t.term : 0; };
  return [...new Set([...keys, cur])].filter(Boolean).sort((a, b) => n(b) - n(a));
}
/** 舊學期唯讀：開了新學期才鎖（手動存檔看不到別的學期檔，不鎖） */
function readOnlyNow() {
  return otherTabNow() || oldTermNow() || finalNow();
}
/** 學期最終定案（#328）：鎖定中只能解除定案 */
const finalNow = () => !!app.data && !!lockedFinal(app.data);
function oldTermNow() {
  return app.mode !== 'manual' && !!app.data && isReadOnly(curTerm(), termKeys(), app.unlocked.has(curTerm()));
}
function otherTabNow() { return app.mode === 'folder' && app.otherTab; }
const OTHER_TAB = '另一個分頁正在編輯，這裡只能看。要在這裡改請按上方的「改由這裡編輯」。';
const readOnlyMessage = () => otherTabNow() ? OTHER_TAB : !oldTermNow() && finalNow() ? `${curTerm()} 已最終定案，資料已鎖定。要修改請到「檢核結果」解除定案（要寫原因）。` : `${curTerm()} 是唯讀的舊學期，資料不能修改。要改請到「設定 → 資料與備份」解除唯讀。`;
/** 唯讀時擋下所有會改資料的動作（畫面上的按鈕已停用；這裡是最後一道） */
class ReadOnlyError extends Error {}
const termFileStore = (dir, key) => new FolderStore(dir, { file: termFileName(key), appVersion: ENGINE_VERSION });

// ---------- 一次只讓一個分頁編輯（#323） ----------
const editLock = new EditLock({ onYield: yieldEditing, onSaved: reloadFromFolder });
/** 換到某個資料檔：拿得到編輯權就能改，拿不到就唯讀 */
async function claimEditing(store) {
  app.otherTab = !(await editLock.claim(editKey(store)));
  editLock.keepOnly(editKey(store));
}
/** 另一個分頁要接手：先擋住新的修改，把還沒寫入的寫完；寫不進去就不交出 */
async function yieldEditing(key) {
  if (!app.store || editKey(app.store) !== key) return true;
  app.otherTab = true;
  await app.saver?.flush().catch(() => {});
  if (app.saver?.dirty) { app.otherTab = false; return false; }
  app.rev++;          // 讓先前的「復原」失效
  app.ui.undo = null;
  if (app.mode === 'folder') { render(); toast('編輯權已交給另一個分頁'); }
  return true;
}
/** 編輯中的分頁存檔後，唯讀分頁重讀資料檔 */
async function reloadFromFolder(key) {
  const store = app.store;
  if (!otherTabNow() || !store || editKey(store) !== key) return;
  let data;
  try { data = await store.load(); if (data) data = loadData(data); } catch { return; }   // 下次存檔通知再讀
  if (!data || app.store !== store || !otherTabNow()) return;
  showReloaded(data);
  render();
}
/** 目前看的班級不跟著另一個分頁跳 */
function showReloaded(data) {
  const here = app.data?.currentClassId;
  if (data.classes.some((c) => c.id === here)) data.currentClassId = here;
  app.data = data;
  app.save = { state: 'saved', savedAt: null, loaded: true };
  app.rev++;
}
/** 唯讀分頁按「改由這裡編輯」：對方存檔交出後，重讀資料檔才開放修改 */
async function takeOverEditing() {
  const store = app.store;
  const key = editKey(store);
  if (!(await editLock.takeOver(key))) { problem('無法改由這裡編輯：另一個分頁沒有回應，或還有修改沒寫入。請切到那個分頁看一下，或把它關掉後再按一次。'); render(); return; }
  let data;
  try { data = await store.load(); if (data) data = loadData(data); } catch (e) { editLock.release(key); problem(`讀取失敗：${e.message}`); render(); return; }
  if (app.store !== store) { editLock.release(key); return; }
  if (data) showReloaded(data);
  app.otherTab = false;
  render();
  toast('已改由這個分頁編輯');
}

// ---------- 資料變更與儲存 ----------
function cls() { return app.data?.classes.find((c) => c.id === app.data.currentClassId) ?? null; }
/** 目前班級在全校資料裡的課表與調課（必要時建立） */
function sch(c) { return ensureSchoolClass(app.data, c.classKey, c.name); }
function change(fn, { rerender = true, unlocking = false } = {}) {
  if (unlocking ? otherTabNow() || oldTermNow() : readOnlyNow()) throw new ReadOnlyError(readOnlyMessage());
  app.ui.problem = null;
  const recordDecisions = trackDecisions(app.data);   // #330
  fn(app.data);
  syncFixed(app.data);   // 第 20 項：固定行事表產生的扣除項目跟著資料重算
  recordDecisions(app.data);
  app.rev++;
  if (app.mode === 'folder' && app.saver) app.saver.schedule(app.data);
  else if (app.mode === 'manual') app.manualDirty++;
  if (rerender) render();
}
/**
 * 判定改變（#321）：打開檢核結果時記下目前判定並和基準比。這是程式自己記的，不算使用者的修改
 * （不動 app.rev、不讓手動存檔變成「有未下載的修改」）；唯讀的舊學期只比對、不寫。
 */
function syncVerdicts() {
  const current = currentVerdicts(app.data, app.rev);
  const ro = readOnlyNow();
  const store = ro ? { verdicts: app.data.verdicts, verdictLog: app.data.verdictLog } : app.data;
  const wrote = updateVerdicts(store, current, sourceSignature(app.data, todayIso()));
  if (wrote && !ro && app.mode === 'folder') app.saver?.schedule(app.data);
  return verdictChanges(store, current);
}
/**
 * 套用類動作（匯入、貼上、手動新增）：先留一份套用前的資料；之後沒再改過就能整批復原（規則 14）。
 * summary 在套用完才知道，所以由呼叫端事後填 app.ui.undo.label。
 * @param {() => void} [restoreUi] 復原時一併還原畫面暫存（例如貼上框的內容）
 */
function applyUndoable(fn, restoreUi) {
  const before = structuredClone(app.data);
  change(fn, { rerender: false });
  app.ui.undo = { label: '已套用', before, rev: app.rev, restore: restoreUi };
  return app.ui.undo;
}
function undoApply() {
  const u = app.ui.undo;
  app.ui.undo = null;
  if (!u || u.rev !== app.rev) { problem('套用之後又改過資料，沒辦法整批復原'); render(); return; }
  change(() => { app.data = u.before; }, { rerender: false });
  u.restore?.();
  render();
  toast('已復原，回到套用前');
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
  if (!entry) { problem('沒有可以還原的課表修改'); return; }
  const s = sch(c);
  if (!ttRevert(entry, c, s)) {
    app.ttUndo = app.ttUndo.filter((x) => x.classId !== c.id);
    problem('這一步之後資料已在別處改過，無法還原'); render(); return;
  }
  app.ttUndo = app.ttUndo.filter((x) => x !== entry);
  change(() => {});
  toast(`已還原：${entry.label}`);
}
/** 從班上拿掉學生和他們的缺曠紀錄 */
function removeStudents(c, ids) {
  dropStudentRecords(app.data, { studentIds: ids });
  c.students = c.students.filter((s) => !ids.has(s.id));
  c.absences = c.absences.filter((x) => !ids.has(x.studentId));
  c.trackedStudentIds = (c.trackedStudentIds ?? []).filter((x) => !ids.has(x));
}
/** 按一下就做、提示裡給「復原」（#302）：之後沒再改過資料才能復原 */
function changeUndoable(fn, msg) {
  if (readOnlyNow()) throw new ReadOnlyError(readOnlyMessage());
  const before = JSON.stringify(app.data);
  change(fn);
  const rev = app.rev;
  toast(typeof msg === 'function' ? msg() : msg, { label: '復原', run: () => {
    if (app.rev !== rev) { toast('之後又改過資料，沒辦法復原了'); return; }
    change(() => { app.data = JSON.parse(before); });
    toast('已復原');
  } });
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
    problem(`無法先備份目前的資料（${err.message}），已取消。請先按「下載備份」另存一份。`);
    return false;
  }
}
function setStatus(s) {
  app.save = s;
  if (s.state === 'saved' && app.store) editLock.saved(editKey(app.store));
  if (s.conflict) problem(`資料夾裡的存檔被另一台電腦或另一個瀏覽器改過。那一份已備份成「${s.conflict}」，目前存的是這個分頁的內容。請只留一處編輯。`);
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
  const probe = new FolderStore(dir, { appVersion: ENGINE_VERSION });
  if (!(await probe.ensurePermission(true))) { problem('沒有取得資料夾的存取權限'); return; }
  await app.saver.flush().catch(() => {});
  // 第 21 項：比較同一學期的檔；那邊只有舊版單一檔就比舊檔，只有別的學期就比最新那份。按下決定前不轉換、不寫檔
  let listed;
  try { listed = await listTermFiles(dir); } catch (e) { problem(`讀不了資料夾「${dir.name}」：${e.message}`); return; }
  const cur = curTerm();
  const file = listed.keys.includes(cur) ? termFileName(cur) : listed.legacy ? DATA_FILE : listed.keys[0] ? termFileName(listed.keys[0]) : termFileName(cur);
  const store = new FolderStore(dir, { file, appVersion: ENGINE_VERSION });
  let there, here;
  try {
    there = await readFolder(store);
    here = await readFolder(app.store).catch(() => null);
  } catch (e) { problem(`讀不了資料夾「${dir.name}」裡的資料檔：${e.message}`); return; }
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
  if ((how === 'load' || how === 'blank') && app.saver.dirty) { problem('目前資料夾還有修改沒寫入。請先按右上角重新允許或下載存檔，再換資料夾。'); return; }
  if (how === 'load') {
    // 載入那邊的資料：照打開資料夾的流程（舊版單一檔先轉成學期檔、打開最新學期）
    app.folderStore = null; app.ui.folderAsk = null;
    const before = app.store;
    await useFolder(store.dir, { intent: 'open' });
    if (app.store !== before) { location.hash = startHash(); toast(`已換到資料夾「${store.name}」`); }
    return;
  }
  // 寫過去的是學期檔（目前學期；建立空白資料就是今天所在的學期）
  const target = termFileStore(store.dir, how === 'blank' ? dataTermKey(emptyData()) : curTerm());
  if (!(await editLock.claim(editKey(target)))) { problem('沒有換資料夾：另一個分頁正在編輯那個資料夾，請先把那個分頁關掉。'); return; }
  let out;
  try {
    out = await applyFolderChoice(target, how, { current: app.data, blank: emptyData });
  } catch (e) { editLock.keepOnly(editKey(app.store)); problem(`沒有換資料夾：${e.message}`); return; }
  app.store = target;
  app.otherTab = false;
  editLock.keepOnly(editKey(target));
  app.terms = (await listTermFiles(target.dir).catch(() => ({ keys: [target.term] }))).keys;
  app.termKey = null;
  app.unlocked = new Set();
  app.saver = new AutoSaver(target, { onStatus: setStatus });
  app.folderStore = null;
  app.ui.folderAsk = null;
  if (how === 'load' || how === 'blank') { app.data = out.data; app.ui = resetUi(app.ui); }
  app.save = how === 'load' ? { state: 'saved', savedAt: null, loaded: true } : { state: 'saved', savedAt: new Date(out.savedAt) };
  app.rev++;
  await rememberFolder(store.dir).catch(() => {});
  if (how === 'blank') location.hash = '#/classes';
  else if (how === 'load') location.hash = startHash();
  render();
  toast(`已換到資料夾「${store.name}」`);
}

async function useFolder(dir, { fresh = false, intent = '' } = {}) {
  if (app.saver) await app.saver.flush().catch(() => {});   // 換資料夾前先把舊資料夾還沒寫入的修改寫完
  const probe = new FolderStore(dir, { appVersion: ENGINE_VERSION });
  if (!(await probe.ensurePermission(true))) { problem('沒有取得資料夾的存取權限'); return; }
  let listed;
  try { listed = await listTermFiles(dir); } catch (e) { problem(`讀取失敗：${e.message}`); return; }
  // 第 21 項：舊版單一檔（0學分資料.json）依開學日判斷學期，改名成學期檔，原檔留在備份資料夾
  let converted = '';
  if (listed.legacy) {
    try {
      const old = loadData(unwrap(await probe.readCurrent()).data);
      const out = await migrateLegacyFile(dir, dataTermKey(old));
      converted = out.existed ? `資料夾裡已經有「${out.file}」，舊的 ${DATA_FILE} 已移到「備份」資料夾。` : `舊存檔已轉成學期檔「${out.file}」，原檔留在「備份」資料夾。`;
      listed = await listTermFiles(dir);
    } catch (e) { problem(`舊存檔轉成學期檔失敗（${e.message}），沒有開啟。請先把資料夾裡的 ${DATA_FILE} 另存一份再試。`); return; }
  }
  let store = listed.keys.length ? termFileStore(dir, listed.keys[0]) : null;   // 打開最新的學期
  let data = null;
  try { if (store) { data = await store.load(); if (data) data = loadData(data); } } catch (e) { problem(`讀取失敗：${e.message}`); return; }
  // 要接著做之前的工作卻選到空資料夾：不建立任何東西，請使用者重選
  if (!data && intent === 'open') { problem(`資料夾「${dir.name}」裡沒有存檔（0學分資料-學期.json），請選放資料的那個資料夾。要建立新資料請按「開始建立…」。`); return; }
  await rememberFolder(dir).catch(() => {});
  if (data && intent === 'new') problem('這個資料夾裡已經有資料，已經載入，沒有覆蓋。');
  if (!data && (!app.data || fresh)) { app.data = emptyData(); app.ui = resetUi(app.ui); }   // 沿用目前資料（換到空資料夾）時畫面暫存不動
  if (!data) store = termFileStore(dir, dataTermKey(app.data));
  await claimEditing(store);
  app.store = store;
  app.saver = new AutoSaver(store, { onStatus: setStatus });
  app.mode = 'folder';
  app.recalled = null;
  app.terms = listed.keys;
  app.termKey = null;
  app.unlocked = new Set();
  const moved = data && migrationNoteOf(data);
  if (moved && !app.otherTab && !isReadOnly(store.term, listed.keys)) {
    // 一次性移轉（改成全校檢核）：先把資料夾裡移轉前的存檔備份一份，再存新版
    try { await store.backupCurrent(); } catch (e) { problem(`無法先備份移轉前的存檔（${e.message}），沒有開啟。請先把資料夾裡的存檔另存一份再試。`); return; }
  }
  if (data) { app.data = data; app.save = { state: 'saved', savedAt: null, loaded: true }; app.ui = resetUi(app.ui); if (moved && !readOnlyNow()) app.saver.schedule(app.data); }
  else if (!app.otherTab) app.saver.schedule(app.data);
  app.rev++;
  if (!location.hash || location.hash === '#/setup') location.hash = app.data.classes.length ? startHash() : '#/classes';
  render();
  if (data) showMigration(data);
  if (converted) toast(converted);
}

/** 第 21 項：換到同一個資料夾裡的另一個學期檔（範例模式換分頁裡的另一份） */
async function openTerm(key) {
  app.ui.termMenu = false;
  app.ui.stepMenu = false;
  if (key === curTerm()) { render(); return; }
  if (app.mode === 'folder') {
    await app.saver?.flush().catch(() => {});
    if (app.saver?.dirty) { problem('目前的學期還有修改沒寫入，請先按右上角重新允許或下載存檔，再換學期。'); render(); return; }
    const store = termFileStore(app.store.dir, key);
    let data;
    try { data = await store.load(); } catch (e) { problem(`讀不了 ${termFileName(key)}：${e.message}`); render(); return; }
    if (!data) { problem(`資料夾裡找不到 ${termFileName(key)}`); render(); return; }
    await claimEditing(store);
    app.store = store;
    app.saver = new AutoSaver(store, { onStatus: setStatus });
    app.data = loadData(data);
    app.save = { state: 'saved', savedAt: null, loaded: true };
    app.terms = (await listTermFiles(store.dir).catch(() => ({ keys: app.terms }))).keys;
  } else if (app.mode === 'demo') {
    app.demoTerms.set(curTerm(), app.data);
    const d = app.demoTerms.get(key);
    if (!d) return;
    app.data = d; app.termKey = key;
  } else return;
  app.ui = resetUi(app.ui);
  app.ui.cross = undefined;
  app.rev++;
  render();
  toast(`已切換到 ${longName(key)}${readOnlyNow() ? '（唯讀）' : ''}`);
}

/** 開始新學期精靈：預先選下一個學期 */
async function openTermWizard() {
  app.ui.termMenu = false;
  app.ui.stepMenu = false;
  if (otherTabNow()) { problem(OTHER_TAB); render(); return; }
  try { app.ui.termWizBase = await termWizBase(); } catch (e) { problem(`讀不了最新學期的存檔：${e.message}`); render(); return; }
  const newest = termKeys()[0];
  const sug = suggestTerm(newest, todayIso());
  app.ui.termWiz = { step: 1, year: sug.to.year, term: sug.to.term, roster: null };
  render();
  document.getElementById('tw-title')?.focus();
}
/** 精靈要用的上下文：帶過去的那份資料是最新學期的（看舊學期時也一樣） */
async function termWizBase() {
  const keys = termKeys();
  if (keys[0] === curTerm()) return app.data;
  if (app.mode === 'demo') return app.demoTerms.get(keys[0]);
  if (app.mode === 'folder') return loadData(await termFileStore(app.store.dir, keys[0]).load());
  return app.data;
}
function termWizCtx() {
  const keys = termKeys();
  const base = app.ui.termWizBase ?? app.data;
  return { base, from: dataTermKey(base), keys, where: app.mode, suggest: suggestTerm(keys[0], todayIso()) };
}
/** 精靈按「建立」：新學期的資料以最新學期為底，依規則帶過去／清空；舊學期的檔不動 */
async function createTerm() {
  if (otherTabNow()) { problem(OTHER_TAB); render(); return; }
  const w = app.ui.termWiz;
  const to = { year: Number(w.year), term: Number(w.term) };
  const key = termKey(to);
  const base = await termWizBase();
  const next = carryOver(base, to, w.roster === null ? {} : { roster: w.roster });
  syncFixed(next);
  if (app.mode === 'folder') {
    await app.saver?.flush().catch(() => {});
    const store = termFileStore(app.store.dir, key);
    if (!(await store.ensurePermission(true))) { problem('沒有取得資料夾的存取權限'); render(); return; }
    if ((await store.readCurrent()) !== null) { problem(`資料夾裡已經有 ${termFileName(key)}，沒有覆蓋。到頁首學期選單切過去。`); render(); return; }
    if (!(await editLock.claim(editKey(store)))) { problem(`另一個分頁正在建立或編輯 ${termFileName(key)}，沒有建立。`); render(); return; }
    try { await store.save(next); } catch (e) { editLock.release(editKey(store)); problem(`建立 ${termFileName(key)} 失敗：${e.message}`); render(); return; }
    editLock.keepOnly(editKey(store));
    app.store = store;
    app.saver = new AutoSaver(store, { onStatus: setStatus });
    app.save = { state: 'saved', savedAt: new Date() };
    app.terms = (await listTermFiles(store.dir).catch(() => ({ keys: [...app.terms, key] }))).keys;
  } else if (app.mode === 'demo') {
    app.demoTerms.set(curTerm(), app.data);
    app.demoTerms.set(key, next);
    app.termKey = key;
  } else {
    app.termKey = key;
    app.manualDirty = 1; app.manualDownloaded = false;
  }
  const from = dataTermKey(base);
  app.data = next;
  app.unlocked = new Set();
  app.ui = resetUi(app.ui);
  app.ui.cross = undefined;
  app.rev++;
  location.hash = next.classes.length ? '#/timetable' : '#/classes';
  render();
  toast(`已建立 ${longName(key)}${app.mode === 'folder' ? `（${termFileName(key)}）` : ''}；${from} 的資料不動。${next.classes.length ? '接著匯入這學期的課表。' : '接著匯入這學年的名冊。'}${app.mode === 'manual' ? '記得下載存檔。' : ''}`);
}

/** 讀進舊存檔時做過的一次性移轉，畫面上說一次 */
function showMigration(data) {
  const m = migrationNoteOf(data);
  const say = [];
  if (m?.schoolWide) say.push('已轉成全校檢核：有名單的班全部檢核。');
  if (m?.resumed) say.push(`${m.resumed} 班的補充課表到期後原本沒有課表，已接回原課表。`);
  if (m?.calRules) say.push(`已依行事曆判讀規則整理行事曆：${[m.calRules.activity ? `${m.calRules.activity} 筆活動照常上課` : '', m.calRules.exam ? `${m.calRules.exam} 筆考試改成有考的年級整天不上課` : ''].filter(Boolean).join('、')}。規則可在「設定」逐條關掉。`);
  if (say.length) toast(say.join(''));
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
  // 手動模式還沒改過也沒下載過：寫「還沒有修改」，不說「已下載」（設計稿第二份第 35 項）
  if (app.mode === 'manual') return html`<span id="save-status" class="actions"><span class="pill ${app.manualDirty ? 'warn' : app.manualDownloaded ? 'ok' : 'info'}"><span>${app.manualDirty ? html`! ${wide('手動存檔：')}${app.manualDirty} 項${wide('修改尚')}未下載` : app.manualDownloaded ? html`✓ 已下載${wide('最新存檔')}` : '還沒有修改'}</span></span><button class="btn sm" data-action="manual-download">${icon('download', 16)} <span>下載${wide('存檔')}</span></button></span>`;
  const s = app.save;
  const name = app.store?.name ?? '';
  if (s.state === 'saving' || s.state === 'pending') return html`<span id="save-status" class="pill info">● 儲存中…</span>`;
  if (s.state === 'needs-permission') return html`<button id="save-status" class="pill warn" data-action="regrant">! <span>${wide('需要')}重新允許${wide('存取資料夾（按這裡）')}</span></button>`;
  if (s.state === 'error') return html`<button id="save-status" class="pill danger" data-action="manual-download" title="${s.error?.message ?? ''}">✕ <span>未儲存${wide('：資料夾無法寫入')}，按這裡下載${wide('存檔')}</span></button>`;
  const t = s.savedAt ? new Date(s.savedAt).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
  // 只報狀態、不能點（2026-12-30：和「更換資料夾」分開，換資料夾在設定頁）
  return html`<span id="save-status" class="actions"><span class="save-text">${icon('check', 14)} ${t ? html`${wide('已自動')}儲存 ${t}` : '已開啟'}</span><a class="btn sm" href="#/settings?backup=1" data-nav="root" title="資料位置：資料夾「${name}」">${icon('folder', 16)} 資料位置</a></span>`;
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
function nav(route, flow, issues, schoolOpen = null) {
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

const DETAIL_ROUTES = ['student', 'subject', 'roll'];
function stepMarks(route) {
  const step = stepOfRoute(route);
  return DETAIL_ROUTES.includes(route) ? { cur: null, under: step } : { cur: step, under: null };
}
/** 學生頁、單科明細的手機頁首：學生名，下面小字是分頁或科目 */
function detailName(route) {
  const [sid, subject] = parseRoute().args;
  const st = app.data.classes.flatMap((c) => c.students).find((x) => x.id === sid);
  return { title: st ? seatName(st) : '學生', sub: route === 'subject' ? subject ?? '' : STUDENT_TABS[app.ui.stuTab] ?? STUDENT_TABS.subjects };
}
/** 首頁個人視角換了「目前查看」：回到範圍首頁 */
function leaveHomeStudent() {
  const r = parseRoute();
  if (r.name === 'home' && r.args.length) history.replaceState(null, '', '#/home');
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
/** 目前範圍的代號：用來判斷「範圍被換掉了」（#300） */
const scopeKey = () => (app.ui.cross ? `r:${app.ui.range?.grade ?? ''}:${app.ui.range?.ids?.join(',') ?? ''}` : `c:${app.data.currentClassId}`);
/** 不是用頁首選單、而是點卡片或連結把範圍縮小了：記下來，畫面上說一次 */
function noteNarrowed(before) {
  if (scopeKey() === before || (app.ui.cross && !app.ui.range)) return;
  app.ui.scopeNote = scopeKey();
  app.ui.scopeFlash = true;
}
function narrowTo(classId) {
  const before = scopeKey();
  app.data.currentClassId = classId; app.ui.cross = false; app.ui.range = null;
  noteNarrowed(before);
}
/** 換範圍的提示（DESIGN.md §38，#300） */
function scopeNote(route) {
  if (!app.ui.scopeNote || app.ui.scopeNote !== scopeKey() || !crossRoute(route)) return '';
  const name = app.ui.cross ? rangeName(app.data, app.ui) : app.data.classes.find((c) => c.id === app.data.currentClassId)?.name;
  return String(html`<div class="note info scope-switched no-print" role="status">● 已切到${name}，其他頁也只看這${app.ui.cross ? '個範圍' : '班'}。<button type="button" class="btn sm" data-action="view-school">改回全校</button></div>`);
}

/** 第 1、8 項：頁首「目前查看」在每一頁都能選全校；學生頁、單科明細只屬一班（點進來自動切到該生班級，返回時仍是全校） */
const crossRoute = (route) => !['student', 'subject'].includes(route);

/** 第 1、15 項：開啟資料時的預設畫面（設定頁「開啟時預設畫面」）：預設全校；也可記住上次的班級 */
function openingView() {
  const s = app.data.settings ?? {};
  const last = s.defaultScope === 'last' && app.data.classes.some((c) => c.id === app.data.currentClassId);
  // 導師：沒指定「上次看的班」時，打開就看自己的班（§52）
  const mine = !last && app.data.classes.find((c) => c.name === s.homeroomClass);
  if (mine) app.data.currentClassId = mine.id;
  app.ui.cross = !last && !mine;
  if (app.ui.cross) app.ui.range = null;
  const h = location.hash;
  if (!h || h === '#' || h === '#/') { if (app.data.classes.length) history.replaceState(null, '', startHash()); }
  else if (s.defaultPage === 'todo' && h === '#/overview') history.replaceState(null, '', '#/todo');
}
/** 「打開時的頁面」：首頁（預設）、檢核結果、待處理 */
const startHash = () => ({ results: '#/overview', todo: '#/todo' })[app.data?.settings?.defaultPage] ?? '#/home';

/** 目前查看哪一班：全站唯一的班級選單，每一頁、每個寬度都在同一個位置（窄螢幕收在選單裡） */
function focusedClass(route, id = 'class-switch') {
  const select = classSelect(app.data, { label: '目前查看', allowCross: crossRoute(route), cross: app.ui.cross, range: app.ui.range, id });
  const flash = app.ui.scopeFlash ? ' flash' : '';
  app.ui.scopeFlash = false;
  return select ? html`<span class="class-focus${flash}"><span class="lbl" aria-hidden="true">目前查看</span>${select}</span>` : '';
}

/** 頁面上還要決定的事：寫進狀態列，不寫「已完成」 */
function pageWarn(key) {
  if (!app.data) return '';
  if (key === 'classes') {
    const bad = rosterIssues(app.data);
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
const menuExtra = (route) => html`<div class="sheet-extra">${focusedClass(route, 'class-switch-menu')}
    ${app.mode === 'demo' ? html`<button class="btn" data-action="goto-setup">${icon('exit', 16)} 離開範例，回開始頁</button>` : ''}
    ${datesLine()}</div>`;

// ---------- 路由 ----------
function parseRoute() {
  const [path, query] = (location.hash.slice(1) || '/overview').split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  return { name: parts[0] || 'home', args: parts.slice(1), query: new URLSearchParams(query ?? '') };
}

// ---------- 全選／全不選（全站原則，app/pickall.js）----------
// 整批勾選時，每個方塊照它自己的處理方式改資料，但畫面只在最後重畫一次
let batch = null;
/** 整批進行中先記下、最後做一次（重算預覽等比較重的動作） */
const later = (fn) => { if (batch) batch.fns.add(fn); else fn(); };
const pickBoxesOf = (group, only = '') => [...root.querySelectorAll(`[data-pick="${CSS.escape(group)}"] input[type="checkbox"]${only}:not([data-pick-skip])`)]
  .map((el) => ({ el, checked: el.checked, disabled: el.disabled, hidden: !!el.closest('[hidden]') || (el.getClientRects().length === 0 && !el.closest('details:not([open])')) }));
/** 重畫後：每個全選按鈕依畫面上那組方塊寫字（全選／全不選）、半選狀態、已選幾項；不到兩項就不出現 */
function syncPickAll() {
  for (const btn of root.querySelectorAll('[data-action="pick-group"]')) {
    const st = pickState(pickBoxesOf(btn.dataset.group, btn.dataset.only));
    const unit = btn.dataset.unit || '項';
    const wrap = btn.closest('.pick-all-wrap');
    if (wrap) wrap.hidden = !st.show;
    btn.textContent = st.label;
    btn.setAttribute('aria-pressed', st.pressed);
    btn.setAttribute('aria-label', `${st.label}${btn.dataset.what ? `（${btn.dataset.what}）` : ''}，${pickCountText(st, unit)}`);
    const n = wrap?.querySelector('.pick-count');
    if (n) n.textContent = pickCountText(st, unit);
  }
}
async function pickAllOf(btn) {
  const boxes = pickBoxesOf(btn.dataset.group, btn.dataset.only);
  const { next } = pickState(boxes);
  batch = { render: false, dl: false, fns: new Set() };
  try {
    for (const b of boxes) if (!b.disabled && !b.hidden && b.el.checked !== next) { b.el.checked = next; await applyChange(b.el); }
  } finally {
    const done = batch; batch = null;
    for (const fn of done.fns) fn();
    lastAnchor = saveFocus(root, btn);
    if (done.render) render(); else if (done.dl) renderDl(); else syncPickAll();
  }
}

function render() {
  if (batch) { batch.render = true; return; }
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

/** 每一頁固定位置的版號（含開始頁）；符號說明只放在用到符號的表格旁（使用者 2026-12-28 定案的設計稿） */
/** 舊存檔拿掉「只算授課」後提示一次（使用者 2026-12-29） */
function narrowNotice(n) {
  if (!n) return '';
  return html`<div class="banner note info no-print" role="status">● 「只算授課」算法已拿掉，只剩「到校都算」「照學分算」。${n.official ? '正式判定原本是「只算授課」，已改為「到校都算」，應出席節數與判定可能改變。' : ''}${n.loose ? '「照學分算」固定不扣任何日子，原本勾的扣除已取消。' : ''}${n.custom ? html`自訂類別（${n.custom.join('、')}）要不要扣，請到<a href="#/settings">設定</a>確認。` : ''}<button class="u-ml8 btn sm" data-action="narrow-notice-ok">知道了</button></div>`;
}

/**
 * 正在看「整張調課單與前後課表」時取消或恢復一筆（#256）：表格保持展開、停在原來的捲動位置；
 * 那張單因此沒有要處理的事時，原位置留著這張表（app.ui.sheetPin，views/movelist.js）。
 */
function keepSheetPlace(btn, apply) {
  const item = btn.closest('.mv-issue, .issue');
  const fold = btn.closest('.sheet-fold') ?? item?.querySelector('.sheet-fold[open]');
  if (!fold) { apply(); return; }
  const { sheet, class: classId, ids } = fold.dataset;
  const inFold = fold.contains(btn);
  const top = (inFold ? btn : fold).getBoundingClientRect().top;
  app.ui.sheetOpen = { ...app.ui.sheetOpen, [sheet]: true };
  if (item?.classList.contains('mv-issue')) app.ui.sheetPin = { classId, ids: ids.split(','), at: [...item.parentElement.children].indexOf(item) };
  apply();
  const now = [...root.querySelectorAll('.sheet-fold[open]')].find((x) => x.dataset.sheet === sheet) ?? root.querySelector('.mv-issue.open .sheet-fold');
  const same = inFold ? [...(now?.querySelectorAll('button[data-action]') ?? [])].find((x) => x.dataset.action === btn.dataset.action && x.dataset.id === btn.dataset.id) : null;
  const anchor = same ?? now;
  if (!anchor) return;
  window.scrollBy(0, anchor.getBoundingClientRect().top - top);
  same?.focus({ preventScroll: true });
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
  if (key !== lastRoute) { app.ui.confirmSource = ''; app.ui.armed = ''; app.ui.recForm = ''; app.ui.selAbs = ''; if (!keepQuery) app.ui.dashQuery = ''; app.ui.stepMenu = false; app.ui.calForm = null; app.ui.dedDel = ''; app.ui.stuAt = ''; app.ui.drawer = null; app.ui.attWipe = false; app.ui.peek = null; app.ui.moveAt = null; app.ui.gcal = null; app.ui.helpSide = ''; app.ui.dl = null; app.ui.fxDate = null; app.ui.fxNew = null; app.ui.resetDlg = ''; app.ui.sheetPin = null; app.ui.sheetOpen = {}; app.ui.mvPick = []; app.ui.sel = {}; app.ui.crumbOpen = false; app.ui.todoAt = ''; app.ui.calGradeBulk = ''; window.scrollTo(0, 0);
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

/** 錯誤與需要注意的訊息：留在剛才操作的位置旁邊，直到按「知道了」、換頁或資料改動（規則 24） */
function problem(msg) {
  app.ui.problem = { msg, tone: /^發生錯誤|失敗|讀不了|無法/.test(msg) ? 'danger' : 'warn', at: lastAnchor, route: location.hash, time: Date.now() };
  setTimeout(paintProblem);
}
function paintProblem() {
  document.querySelectorAll('.problem').forEach((x) => x.remove());
  const p = app.ui.problem;
  if (!p || p.route !== location.hash) return;
  const note = document.createElement('div');
  note.className = `note ${p.tone} problem no-print`; note.setAttribute('role', 'alert');
  // 三段：發生什麼、為什麼、怎麼修（按鈕直接到該欄位或那一頁）
  const help = errorHelp(p.msg);
  const text = document.createElement('span'); text.className = 'problem-text';
  for (const [tag, line] of [['b', `${p.tone === 'danger' ? '✕' : '!'} ${p.msg}`], ['span', `為什麼：${help.why}`], ['span', `怎麼修：${help.how}`]]) {
    const el = document.createElement(tag); el.textContent = line; text.append(el);
  }
  const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'btn sm'; ok.textContent = '知道了';
  ok.onclick = () => { app.ui.problem = null; note.remove(); };
  const fix = help.fix && fixButton(help.fix, p);
  note.append(text, ...(fix ? [fix] : []), ok);
  const dlg = modalDialog();
  const el = findFocus(root, p.at);
  if (el && !el.closest('header, .top') && (!dlg || dlg.contains(el))) (el.closest('.actions, .toolbar') ?? el.closest('label') ?? el).insertAdjacentElement('afterend', note);
  else (dlg?.querySelector('.body') ?? root.querySelector('.page') ?? root).prepend(note);
  note.scrollIntoView({ block: 'nearest' });
}
let lastAnchor = null;
let jumpTimer = 0;
/** 跳到名單後框出來幾秒並移焦點（#259：名單已在畫面上時，只捲動看不出有反應） */
function markJump(el) {
  clearTimeout(jumpTimer);
  document.querySelectorAll('.jump-hit').forEach((x) => x.classList.remove('jump-hit'));
  el.classList.add('jump-hit'); el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true });
  jumpTimer = setTimeout(() => el.classList.remove('jump-hit'), 2500);
}
function fixButton(fix, p) {
  const el = document.createElement(fix.href ? 'a' : 'button');
  el.className = 'btn sm primary'; el.textContent = fix.label;
  if (fix.href) el.href = fix.href;
  else {
    el.type = 'button';
    if (fix.action) el.dataset.action = fix.action;
    else el.onclick = () => {
      const target = fix.retry ? findFocus(root, p.at) : root.querySelector(fix.focus);
      if (!target) return;
      target.scrollIntoView({ block: 'center' });
      if (fix.retry) (target.closest('label') ?? target).click(); else target.focus();
    };
  }
  return el;
}

function toast(msg, action) {
  document.querySelectorAll('.toast').forEach((x) => x.remove());
  const el = document.createElement('div');
  el.className = 'toast'; el.setAttribute('role', 'status'); el.textContent = msg;
  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'btn sm'; btn.textContent = action.label;
    btn.addEventListener('click', () => { el.remove(); try { action.run(); } catch (err) { problem(err.message); } });
    el.appendChild(btn);
  }
  document.body.appendChild(el);
  // 對話框開著時放在標題列下方，不蓋住右上角的 ✕；平常放在頂端導覽（含步驟條）下方，不遮住步驟條（設計稿第二份第 28 項）
  setTimeout(() => {
    const head = document.querySelector('.dialog-back .dialog > header') ?? document.querySelector('.nav');
    if (head) { el.style.top = `${Math.max(12, head.getBoundingClientRect().bottom + 8)}px`; el.style.bottom = 'auto'; }
  });
  setTimeout(() => el.remove(), Math.max(action ? 10000 : 3000, msg.length * 100));
}

// ---------- 事件 ----------
/** 「11/28（六） 第 1 節」併成「11/28（六）第 1 節」（第三批回饋規則 21） */
const slotSpacing = (markup) => joinArrows(markup.replace(/） 第 /g, '）第 '));

const val = (id) => document.getElementById(id)?.value ?? '';
const checkedValue = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value ?? '';
/** 手動新增的欄位：記下選擇，只更新欄位旁的說明與送出鈕（不整頁重畫、不捲動） */
function keepMoveField(t) {
  app.ui.mv = { ...app.ui.mv, [t.dataset.key]: t.value, ask: false };
  const side = t.dataset.key.split('-')[0];
  const note = document.getElementById(`mv-${side}-wd`);
  if (note) note.textContent = weekdayNote(checkedValue(`mv-${side}-m`), val(`mv-${side}-day`));
  refreshMoveCheck();
}
function refreshMoveCheck() {
  const view = classView(app.data, cls());
  const check = manualCheck(app, view, manualValue(app));
  for (const [id, part] of [['mv-from-note', sideNote('原訂', check.from)], ['mv-to-note', sideNote('改訂', check.to)], ['mv-go', goBlock(check, app.ui.mv?.ask)]]) {
    const el = document.getElementById(id);
    if (el) el.outerHTML = String(part);
  }
}
const calRef = (d) => (d.store === 'ceremony' ? { store: 'ceremony', which: d.which } : { store: d.store, i: Number(d.i), ...(d.class ? { classId: d.class } : {}) });
/** 表單預設值（e 為清單項目；沒有就是新增） */
const calValues = (e) => ({ date: e?.date ?? '', endDate: e?.endDate ?? '', type: e?.type ?? 'holiday', followWeekday: e?.followWeekday ?? null, label: e?.label ?? '', periods: e?.periods ?? [...ALL_PERIODS], grades: e?.grades ?? [], classes: e?.classes ?? [], allSchool: !e?.grades?.length && !e?.classes?.length, actual: e?.actual ?? null, dismiss: !!e?.dismiss });
/** 新增行事曆對話框目前勾選與填寫的內容（存檔前用 formEntry 換成存檔值） */
function readCalForm() {
  const checked = (name) => [...document.querySelectorAll(`input[name=${name}]:checked`)].map((x) => x.value);
  const has = (name) => !!document.querySelector(`input[name=${name}]`);
  const pick = checked('cal-actual')[0];
  const out = { date: val('cal-date'), endDate: val('cal-end'), type: val('cal-type'), followWeekday: Number(val('cal-follow')) || null, label: val('cal-label'), periods: has('cal-period') ? checked('cal-period').map(Number) : [...ALL_PERIODS], grades: checked('cal-grade').map(Number), classes: checked('cal-class'), allSchool: has('cal-grade-all') ? !!checked('cal-grade-all').length : true, actual: pick === 'yes' ? true : pick === 'no' ? false : null, dismiss: !!checked('cal-dismiss').length };
  if (!checked('cal-bygrade').length || out.type === 'makeup') return out;
  const prev = app.ui.calForm?.values ?? {};
  // 剛勾上「分年級」：畫面上還沒有各年級的列，用原本的年級與節次當起點
  if (!prev.byGrade) return { ...out, byGrade: Object.fromEntries((out.grades.length ? out.grades : [1, 2, 3]).map((g) => [g, out.periods])) };
  return { ...out, byGrade: Object.fromEntries(checked('cal-grade-on').map((g) => [g, checked(`cal-period-g${g}`).map(Number)])) };
}
const previewStudent = () => (parseRoute().name === 'subject' ? cls()?.students.find((x) => x.id === parseRoute().args[0]) ?? null : null);

/** 「全校」和年級、班級的勾選連動 */
function syncScope(clicked) {
  if (!document.querySelector('input[name=cal-grade-all]')) return;
  const boxes = (name) => [...document.querySelectorAll(`input[name=${name}]`)];
  const next = pickScope({ allSchool: boxes('cal-grade-all')[0].checked, grades: boxes('cal-grade').filter((x) => x.checked).map((x) => Number(x.value)), classes: boxes('cal-class').filter((x) => x.checked).map((x) => x.value) }, clicked);
  boxes('cal-grade-all')[0].checked = next.allSchool;
  for (const x of boxes('cal-grade')) x.checked = next.grades.includes(Number(x.value));
  for (const x of boxes('cal-class')) x.checked = next.classes.includes(x.value);
}

/** 行事曆對話框：讀表單、只換存檔前試算那一塊 */
function refreshCalPreview(c) {
  app.ui.calForm.values = readCalForm();
  // 整天／上午／下午：勾選剛好符合的那一顆變色
  const half = halfDayPeriods(app.data.settings.amLast);
  for (const row of document.querySelectorAll('.period-quick')) {
    const name = row.dataset.grade ? `cal-period-g${row.dataset.grade}` : 'cal-period';
    const on = quickPressed([...document.querySelectorAll(`input[name=${name}]:checked`)].map((x) => Number(x.value)), half);
    for (const b of row.querySelectorAll('button[aria-pressed]')) b.setAttribute('aria-pressed', String(b.dataset.v === on));
  }
  const box = document.getElementById('cal-preview');
  if (box) box.innerHTML = String(formPreview(app, c, app.ui.calForm.values, app.ui.calForm.ref, previewStudent()));
}

const saveMovesConfirmed = (data) => {
  const now = new Date();
  data.settings.movesConfirmed = { sig: movesSignature(data), at: `${todayIso()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}` };
};
/** 開確認框；action／data＝確認後要接著做的動作（下載） */
function askMoves(action = '', data = {}) {
  app.ui.movesAsk = { action, data, at: Date.now() };
  render();
  document.getElementById('moves-ask-title')?.focus();
}
/** 正式文件（缺課明細表、總表）下載前要確認調課單都匯入了（使用者 2026-12-26）。沒確認就開確認框，不是「再按一次」 */
function confirmMoves(el) {
  if (movesConfirmed(app.data)) return true;
  askMoves(el.dataset.action, { ...el.dataset });
  return false;
}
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
/** 確認框按「確認」：記下確認，再接著做原本要做的下載 */
function answerMoves(e) {
  const ask = app.ui.movesAsk;
  // 連按兩下的第二下不算確認（確認框剛出現時，滑鼠可能還停在按鈕的位置）
  if (!ask || e.detail > 1 || Date.now() - ask.at < 600) return;
  app.ui.movesAsk = null;
  change(saveMovesConfirmed);
  if (!ask.action) { toast('已確認調課單都已匯入；之後有新的調課單或缺曠檔會再問一次'); return; }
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
  if (batch) { batch.dl = true; return; }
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
  lastClicked = e.target.closest('button, a[href], input, select, textarea, [tabindex]') ?? t;
  lastAnchor = saveFocus(root, lastClicked);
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
      case 'consent-accept': saveConsent(); render(); break;
      case 'pick-group': await pickAllOf(t); break;
      // 姓名不同的學生：一次全部當同一人／全部取消（全選按鈕，data-value＝'1' 全選）
      case 'att-same-pick': { app.ui.impAttRules = pickSame(app.ui.impAttRules, d.key, d.value ? JSON.parse(d.value) : null); later(reprepareAttendance); render(); break; }
      case 'roster-rule-off': { app.ui.impRosterRules = toggleRule(app.ui.impRosterRules ?? noChoices(), d.key, '2', !!d.value); if (d.value) chooseRosterClass(classRulesOf(app.data).find((r) => ruleStamp(r) === d.key)?.to); render(); break; }
      case 'att-rule-off': { app.ui.impAttRules = toggleRule(app.ui.impAttRules, d.key, '2', !!d.value); later(reprepareAttendance); render(); break; }
      // 欄名與略過列（#319）
      case 'col-apply': {
        const { columns, readPicks } = app.ui.imp;
        app.ui.imp.readPicks = columnsPicked(columns, readPicks);
        rereadImport().catch((err) => { console.error(err); problem(`發生錯誤：${importError(err).message}`); });
        break;
      }
      case 'read-off': changeReading((p) => ({ ...p, off: d.value ? p.off.filter((x) => x !== d.key) : [...p.off, d.key] })); break;
      case 'read-drop': changeReading((p) => { const { [d.key]: _, ...rest } = p[d.group]; return { ...p, [d.group]: rest }; }); break;
      case 'foot-open': { app.ui.imp.foot = { id: d.key, text: d.value, keep: true }; app.ui.imp.openFile = d.file; render(); break; }
      case 'foot-cancel': { app.ui.imp.foot = null; render(); break; }
      case 'foot-apply': {
        const { text, keep } = app.ui.imp.foot;
        app.ui.imp.foot = null;
        changeReading((p) => ({ ...p, skip: { ...p.skip, [startText(text)]: { keep } } }));
        break;
      }
      case 'att-name-keep': {
        const s = new Set(app.ui.impAttSame ?? []);
        for (const k of (d.keys ?? '').split(' ').filter(Boolean)) if (d.value) s.add(k); else s.delete(k);
        app.ui.impAttSame = [...s]; render(); break;
      }
      case 'credit-rules-reset': change((data) => { data.settings.creditRules = null; }); toast('「哪些課沒有學分」已還原預設'); break;
      case 'ui': app.ui[d.key] = d.value; if (['mvIssue', 'mvCls', 'mvKind', 'mvView'].includes(d.key)) app.ui.sheetPin = null; if (d.key === 'ttTool') app.ui.ttSel = ''; if (d.key.startsWith('roll')) { app.ui.rollMenu = null; app.ui.rollAnchor = null; } render(); break;
      case 'ui-toggle': app.ui[d.key] = !app.ui[d.key]; render(); break;
      case 'ov-all': app.ui.ovAll = { ...app.ui.ovAll, [d.v]: !app.ui.ovAll?.[d.v] }; render(); break;
      case 'ov-class': e.preventDefault(); app.ui.ovClosed = (app.ui.ovClosed ?? []).includes(d.id) ? app.ui.ovClosed.filter((x) => x !== d.id) : [...(app.ui.ovClosed ?? []), d.id]; render(); break;
      case 'help-open': app.ui.helpSide = d.v; app.ui.todoSide = false; render(); document.getElementById('help-side-title')?.focus(); break;
      case 'help-close': app.ui.helpSide = ''; render(); break;
      case 'cal-view': app.ui.calView = d.value; render(); break;
      case 'mv-day': app.ui.mvDay = app.ui.mvDay === d.value ? '' : d.value; render(); break;
      case 'mv-ver': app.ui.mvVer = app.ui.mvVer === d.value ? '' : d.value; render(); break;
      case 'print': window.print(); break;
      case 'proof-run': {
        const record = app.proofs?.list?.find((x) => x.file === d.file);
        if (record) await runProof(record, () => loadProofData(app.store.dir, record));
        break;
      }
      case 'proof-find': {
        app.ui.proofQuery = val('proof-print').trim();
        const found = findByPrint(app.proofs?.list ?? [], app.ui.proofQuery);
        if (found.length === 1) await runProof(found[0], () => loadProofData(app.store.dir, found[0])); else render();
        break;
      }
      case 'proof-find-clear': app.ui.proofQuery = ''; render(); break;
      case 'proof-backdrop': if (e.target !== t) break;   // falls through
      case 'proof-close': app.ui.proof = null; render(); break;
      case 'orig-open': app.ui.dl = null; app.ui.pick = null; app.ui.drawer = null; app.ui.orig = { step: 'pick' }; render(); document.getElementById('orig-title')?.focus(); break;
      case 'orig-close': app.ui.orig = null; render(); break;
      case 'verdict-ack': {
        const current = currentVerdicts(app.data, app.rev);
        change((data) => acknowledgeVerdicts(data, current, sourceSignature(data, todayIso())));
        break;
      }
      case 'verdict-log': app.ui.verdictLog = true; render(); document.getElementById('vd-log-title')?.focus(); break;
      case 'verdict-log-close': app.ui.verdictLog = false; render(); break;
      case 'verdict-more': app.ui.vdAll = true; render(); break;
      case 'orig-accept': app.ui.origAccept = { names: d.missing ? app.ui.orig?.missing ?? [] : null }; render(); document.getElementById('orig-accept-title')?.focus(); break;
      case 'orig-accept-no': app.ui.origAccept = null; render(); break;
      case 'orig-accept-yes': { const names = app.ui.origAccept?.names ?? null; app.ui.origAccept = null; app.ui.orig = null; change((data) => { acceptStale(data, new Date().toISOString(), names); }); toast('已確認沿用舊資料，可以下載正式文件'); break; }
      case 'orig-choose': app.ui.orig.choices = { ...app.ui.orig.choices, [d.key]: d.value }; render(); break;
      case 'orig-all': app.ui.orig.choices = { ...app.ui.orig.choices, ...Object.fromEntries(diffRows(app.ui.orig.diffs).filter((r) => r.group === d.group).map((r) => [r.key, d.value])) }; render(); break;
      case 'orig-preview': { const o = app.ui.orig; o.impact = previewImpact(app.data, o.diffs, o.choices, o.reads, app.ui.variant); o.step = 'impact'; render(); document.getElementById('orig-title')?.focus(); break; }
      case 'orig-back': app.ui.orig.step = 'diff'; render(); break;
      case 'orig-apply': applyOriginals(); break;
      case 'theme': setTheme(d.value); render(); break;
      case 'narrow-notice-ok': change((data) => { delete data.settings.narrowNotice; }); break;
      case 'denom-notice-ok': change((data) => { delete data.settings.denomNotice; }); break;
      case 'week-notice-ok': change((data) => { delete data.settings.weekNotice; }); break;
      case 'closing-notice-ok': change((data) => { delete data.settings.closingNotice; }); break;
      case 'morning-notice-ok': change((data) => { delete data.settings.morningNotice; }); break;
      case 'moves-confirm': askMoves(); break;
      case 'moves-ask-yes': answerMoves(e); break;
      case 'open-ask-yes': answerOpen(e); break;
      case 'open-ask-no': app.ui.openAsk = null; render(); break;
      case 'open-ask-list': app.ui.openAsk = null; app.ui.todoSide = true; render(); document.getElementById('todo-side-title')?.focus(); break;
      case 'todo-side-go': app.ui.todoSide = false; if (t.getAttribute('href') === location.hash) render(); break;
      case 'moves-ask-no': app.ui.movesAsk = null; if (t.getAttribute('href') === location.hash || !t.getAttribute('href')) render(); break;
      case 'moves-revoke': change((data) => { data.settings.movesConfirmed = null; }); toast('已撤銷確認'); break;
      case 'sel-abs': app.ui.selAbs = app.ui.selAbs === d.id ? '' : d.id; render(); break;
      case 'confirm-source': app.ui.confirmSource = d.value; render(); break;
      case 'demo': if (!(await okToSwitchSource('demo'))) break;
        app.data = demoData(); app.mode = 'demo'; app.demoTerms = new Map([[dataTermKey(app.data), app.data]]); app.termKey = null; app.unlocked = new Set(); app.rev++; app.ui = resetUi(app.ui); app.ui.ttDate = '2026-11-23'; app.ui.absDate = '2026-11-26'; location.hash = startHash(); render(); break;
      case 'goto-setup': app.recalled = await recallFolder().catch(() => null); location.hash = '#/setup'; render(); break;
      case 'pick-folder': { let dir; try { dir = await pickFolder(); } catch (err) { if (err.name !== 'AbortError') problem(`無法開啟資料夾：${err.message}`); return; }
        await useFolder(dir, { fresh: app.mode === 'demo', intent: d.intent }); break; }
      // 第 21 項：學期選單、開新學期提示、精靈、解除唯讀
      case 'term-menu': app.ui.termMenu = !app.ui.termMenu; render(); if (app.ui.termMenu) document.querySelector('.term-pop .term-item.on, .term-pop .term-item')?.focus(); break;
      case 'term-open': await openTerm(d.key); break;
      case 'term-new': await openTermWizard(); break;
      case 'term-later': { const next = termPrompt(curTerm(), termKeys(), todayIso())?.next ?? ''; change((data) => { data.settings.termSnooze = { next, until: snoozeUntil(todayIso()) }; }); toast('兩週後再提示；頁首「學期」選單隨時可以開始新學期'); break; }
      case 'term-unlock': {
        // 解除唯讀要確認兩次：第一下換成「再按一次確定」，第二下換成「最後一次確定」，第三下才解除
        const stage = app.ui.armed === 'term-unlock' ? 1 : app.ui.armed === 'term-unlock-2' ? 2 : 0;
        if (stage < 2) { app.ui.armed = stage ? 'term-unlock-2' : 'term-unlock'; render(); document.querySelector('[data-action="term-unlock"]')?.focus(); break; }
        app.ui.armed = ''; app.unlocked.add(curTerm()); render(); toast(`${curTerm()} 已解除唯讀，這次可以修改；重新打開後又會唯讀`); break;
      }
      case 'term-unlock-cancel': app.ui.armed = ''; render(); break;
      case 'tab-takeover': await takeOverEditing(); break;
      case 'tw-backdrop': if (e.target !== t) break;   // falls through
      case 'tw-cancel': app.ui.termWiz = null; app.ui.termWizBase = null; render(); break;
      case 'tw-next': app.ui.termWiz.step = 2; render(); document.getElementById('tw-title')?.focus(); break;
      case 'tw-back': app.ui.termWiz.step = 1; render(); break;
      case 'tw-create': await createTerm(); break;

      case 'folder-change': {
        app.ui.stepMenu = false;
        let dir; try { dir = await pickFolder(); } catch (err) { if (err.name !== 'AbortError') problem(`無法開啟資料夾：${err.message}`); render(); return; }
        render(); await askFolderSwitch(dir); break;
      }
      case 'folder-apply': await switchFolder(d.how); break;
      case 'folder-cancel': closeFolderAsk(); break;
      case 'folder-backdrop': if (e.target === t) closeFolderAsk(); break;
      case 'use-recalled': await useFolder(app.recalled, { fresh: app.mode === 'demo' }); break;
      case 'regrant': if (await app.store.ensurePermission(true)) { await app.saver.flush(); } break;
      case 'manual-new': if (!(await okToSwitchSource('manual-new'))) break;
        app.data = emptyData(); app.ui = resetUi(app.ui); app.mode = 'manual'; app.termKey = null; app.manualDirty = 0; app.manualDownloaded = false; app.rev++; location.hash = '#/classes'; render(); break;
      case 'manual-download': downloadData(app.data, { filename: termFileName(curTerm()), appVersion: ENGINE_VERSION }); app.manualDirty = 0; app.manualDownloaded = true; render(); break;
      case 'export-backup': downloadData(app.data, { filename: `0學分資料-${curTerm()}-備份-${todayIso()}.json`, appVersion: ENGINE_VERSION }); break;

      // 學生頁
      case 'add-absence': {
        const periods = [...document.querySelectorAll('input[name=absPeriod]:checked')].map((x) => x.value);
        if (!periods.length) { problem('請勾選節次'); return; }
        const date = app.ui.absDate || todayIso();
        const type = document.querySelector('select[name=absType]').value;
        const majorEvent = document.querySelector('input[name=absMajor]').checked && type === 'personal';
        const note = document.querySelector('input[name=absNote]').value.trim();
        applyUndoable(() => { c.absences = [...c.absences.filter((a) => !(a.studentId === d.student && a.date === date && periods.includes(String(a.period)))), ...periods.map((p) => ({ id: uid('a'), studentId: d.student, date, period: /^\d+$/.test(p) ? Number(p) : p, type, ...(majorEvent ? { majorEvent } : {}), ...(note ? { note } : {}), source: '人工登記' }))]; }).label = `已登記 ${periods.length} 節`;
        render(); break;
      }
      case 'del-absence':
        if (app.ui.confirmDelAbs !== d.id) { app.ui.confirmDelAbs = d.id; render(); break; }
        app.ui.confirmDelAbs = '';
        change(() => { c.absences = c.absences.filter((x) => x.id !== d.id); }); toast('已刪除'); break;
      case 'abs-month': app.ui.absMonths = { ...app.ui.absMonths, [d.key]: d.value === '1' }; render(); break;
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
      case 'att-wipe-open': app.ui.wipeFiles = false; app.ui.attWipe = true; render(); break;
      case 'att-wipe-cancel': app.ui.attWipe = false; render(); break;
      case 'att-wipe-confirm': {
        if (!app.ui.attWipe) break;
        const before = JSON.stringify(app.data);
        app.ui.attWipe = false;
        app.ui.leavePreview = null; app.ui.leaveReplace = [];
        change((data) => wipe(data, 'attendance', { includeManual: true }), { rerender: false });
        app.ui.attUndo = { before, rev: app.rev };   // 只有下一步之前可以復原
        refreshLeavePreview(); render();
        wipeArchive();
        break;
      }
      case 'att-wipe-undo': {
        const u = app.ui.attUndo;
        if (!u || u.rev !== app.rev) break;
        app.ui.attUndo = null;
        change(() => { app.data = JSON.parse(u.before); });
        toast('已復原');
        break;
      }
      case 'roster-wipe-open': app.ui.wipeFiles = false; app.ui.rosterWipe = d.all ? 'all' : true; render(); break;
      case 'roster-wipe-cancel': app.ui.rosterWipe = false; render(); break;
      case 'roster-wipe-confirm': {
        if (!app.ui.rosterWipe) break;
        const { ids, name } = rosterWipeScope(app);
        const before = JSON.stringify(app.data);
        app.ui.rosterWipe = false;
        app.ui.pastePreview = null; app.ui.pasteText = '';
        change((data) => wipeRoster(data, ids), { rerender: false });
        app.ui.rosterUndo = { name, before, rev: app.rev };   // 只有下一步之前可以復原
        render();
        wipeArchive();
        break;
      }
      case 'roster-wipe-undo': {
        const u = app.ui.rosterUndo;
        if (!u || u.rev !== app.rev) break;
        app.ui.rosterUndo = null;
        change(() => { app.data = JSON.parse(u.before); });
        toast('已復原');
        break;
      }
      case 'pend-open': app.ui.pendOpen = app.ui.pendOpen === d.key ? '' : d.key; render(); break;
      case 'pend-ack': { const a = pendAt(d.key); if (!a) break; change((data) => { for (const x of a.members ?? [a]) ackPending(data, x); }); toast('已確認，可在清單下方取回'); break; }
      case 'pend-del': {
        const item = pendAt(d.key);
        if (!item) break;
        const kind = pendSource(app.data, item)?.kind;
        changeUndoable((data) => {
          const src = pendSource(data, item);
          if (kind === 'mark') deleteEntry(data, src.entry.ref);
          else for (const x of kind === 'absence' ? item.members ?? [item] : [item]) deletePending(data, x);
        }, '已刪除');
        break;
      }
      case 'movenote-ok': {
        const result = app.ui.cross ? computeAll(app.data, app.rev) : compute(app.data, c, app.rev);
        const all = [...(result?.moveNotices ?? []), ...trackedClasses(app.data).flatMap((k) => compute(app.data, k, app.rev)?.moveNotices ?? [])];
        const notice = all.find((n) => n.key === d.key) ?? { key: d.key, title: '調課提示' };
        change((data) => dismissMoveNotice(data, notice)); toast('已確認無誤、收起提示；可在檢核結果下方取回'); break;
      }
      case 'pend-restore': change((data) => { restorePending(data, d.id); }); toast('已取回'); break;
      case 'tt-issues-ok': {
        let n = 0;
        change((data) => { n = confirmReadIssues(data, d.ck, d.id ?? ''); });
        if (n) toast('已確認無誤，不改任何課表格子；可在待處理頁下方取回');
        break;
      }
      case 'pend-edit': {
        const a = pendAt(d.key);
        const src = a && pendSource(app.data, a);
        if (src?.kind !== 'mark') break;
        app.ui.calNext = { ref: src.entry.ref, error: '', imported: src.entry.source.startsWith('ics:'), values: calValues(src.entry) };
        location.hash = '#/calendar'; break;
      }
      case 'show-anomalies':
        app.ui.showAnomalies = true;
        if (parseRoute().name === 'todo') { render(); document.getElementById('anomalies')?.scrollIntoView({ block: 'start' }); } else location.hash = '#/todo';
        break;
      case 'toggle-major': change(() => { c.absences = c.absences.map((x) => (x.id === d.id ? { ...x, majorEvent: !x.majorEvent } : x)); }); break;
      case 'final-do': {
        const checks = finalChecks(finalFacts(app.data, app.rev));
        if (!canFinalize(checks)) { problem('還不能最終定案：看卡片上還差哪幾項。'); render(); return; }
        if (app.ui.armed !== 'final') { app.ui.armed = 'final'; render(); document.querySelector('[data-action="final-do"]')?.focus(); break; }
        app.ui.armed = ''; change((data) => { finalize(data, checks); }); toast('已最終定案，資料已鎖定'); break;
      }
      case 'final-unlock': {
        const reason = (app.ui.finalReason ?? '').trim();
        if (!reason) { problem('解除定案要寫原因。'); render(); return; }
        app.ui.finalReason = ''; change((data) => { unfinalize(data, reason); }, { unlocking: true }); toast('已解除定案'); break;
      }
      case 'major-review': {
        const box = t.closest('[data-review-box]');
        const review = Object.fromEntries([...box.querySelectorAll('[data-review]')].map((x) => [x.dataset.review, x.value]));
        if (!isReviewed(review)) { problem('會議名稱、會議日期、決議都要填。'); return; }
        app.ui.majorEdit = '';
        change(() => { for (const p of d.periods.split(',')) setMajorReview(c, d.student, d.date, p, review); });
        toast('已儲存審議資料'); break;
      }
      case 'major-cancel': app.ui.majorEdit = ''; change(() => { for (const p of d.periods.split(',')) toggleImportedMajor(c, d.student, d.date, p); }); toast('已取消重大變故'); break;
      case 'decision-csv': downloadFile({ bytes: new TextEncoder().encode(decisionCsv(decisionRows(app.data))), mime: 'text/csv;charset=utf-8', fileName: `人工決定清單_${todayIso().replace(/-/g, '')}.csv` }); break;
      // 預警通知、申復・申訴（#330）
      case 'rec-open': app.ui.recForm = d.value; app.ui.armed = ''; render(); document.querySelector('[data-rec-form] [data-rec]')?.focus(); break;
      case 'rec-cancel': app.ui.recForm = ''; render(); break;
      case 'warn-add': case 'appeal-add': {
        const form = Object.fromEntries([...t.closest('[data-rec-form]').querySelectorAll('[data-rec]')].map((x) => [x.dataset.rec, x.value]));
        if (!form.date) { problem('請填日期。'); return; }
        if (a === 'appeal-add' && !form.basis.trim()) { problem('依據要填。'); return; }
        app.ui.recForm = '';
        change((data) => { (a === 'warn-add' ? addWarning : addAppeal)(data, { ...form, classId: c.id, studentId: d.student }); });
        toast(a === 'warn-add' ? '已記下這次通知' : '已記下申復結果'); break;
      }
      case 'warn-del': case 'appeal-del': {
        if (!armed(`${a}:${d.id}`)) break;
        change((data) => { removeRecord(data, a === 'warn-del' ? 'warnings' : 'appeals', d.id); });
        toast('已刪除'); break;
      }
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
        if (next) problem(next.split ? `已複製成新版本（${fmtDate(next.from, false)} 起），原版改到 ${fmtDate(next.baseEnd, false)}；要改日期時兩版一起改，或按還原` : '已複製成新版本，請調整開始與結束日期，避免與舊版重疊'); break;
      }
      case 'ver-del': if (!armed(`ver-del:${d.id}`)) break; app.ui.ttVersion = ''; ttChange('刪除版本', () => { const s = sch(c); s.timetableVersions = deleteClassVersion(s.timetableVersions, d.id, app.data.semester); }); break;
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
          s.timetableVersions = refreshResumes(s.timetableVersions.map((x) => (x.id === v.id ? { ...x, cells } : x)), app.data.semester, v.id);
        });
        toast('已更新'); break;
      }
      case 'move-add': {
        const value = manualValue(app);
        const check = manualCheck(app, classView(app.data, c), value);
        if (!check.ok) { refreshMoveCheck(); break; }
        // 可疑但允許：先列出來，按「仍要新增」才送出
        if (check.warnings.length && d.confirmed !== '1') { app.ui.mv = { ...app.ui.mv, ask: true }; refreshMoveCheck(); break; }
        for (const key of ['from-day', 'to-day', 'from-d', 'to-d', 'subj', 'ask']) if (app.ui.mv) delete app.ui.mv[key];   // 月份、節次留著，下一筆填日期就好
        applyUndoable(() => { const s = sch(c); s.moves = [...s.moves, { id: uid('m'), sheetId: '人工', subject: value.subject || undefined, from: { date: value.from.date, period: value.from.period }, to: { date: value.to.date, period: value.to.period }, source: '人工登記' }]; })
          .label = `已新增調課：${fmtDate(value.from.date)} ${periodLabel(value.from.period)}${value.subject ? ` ${value.subject}` : ''} → ${fmtDate(value.to.date)} ${periodLabel(value.to.period)}`;
        render(); break;
      }
      case 'export-jump': document.querySelector('.export-card')?.scrollIntoView({ block: 'start' }); window.scrollBy(0, -90); document.querySelector('.export-card button:not([disabled])')?.focus({ preventScroll: true }); break;
      case 'mv-open': app.ui.mvOpen = true; render(); break;
      case 'mv-close': app.ui.mvOpen = false; render(); break;
      case 'mv-backdrop': if (e.target === t) { app.ui.mvOpen = false; render(); } break;
      case 'move-add-no': app.ui.mv = { ...app.ui.mv, ask: false }; refreshMoveCheck(); break;
      case 'move-cancel': keepSheetPlace(t, () => change(() => { const s = d.ck ? app.data.school.classes[d.ck] : sch(c); s.moves = s.moves.map((m) => { if (m.id !== d.id) return m; const { voided, ...rest } = m; return { ...rest, cancelled: !m.cancelled, log: logMove(m, m.cancelled ? 'restore' : 'cancel') }; }); })); break;
      case 'sheet-pin-close': app.ui.sheetPin = null; app.ui.sheetOpen = {}; render(); break;
      case 'move-cancel-leftover': { let n = 0; change((data) => { n = cancelMoves(data, d.ck, JSON.parse(d.ids)); }); toast(`已取消 ${n} 筆舊調課；要改回來在調課紀錄按「恢復這筆」`); break; }
      case 'move-del': changeUndoable((data) => { deleteMove(data, d.ck ?? c.classKey, d.id); }, '已刪除這筆調課'); break;
      // ---------- 批次（#302） ----------
      case 'sel-clear': app.ui.sel = { ...app.ui.sel, [d.list]: [] }; render(); break;
      case 'sel-all': app.ui.sel = { ...app.ui.sel, [d.list]: d.value ? [...new Set([...(app.ui.sel?.[d.list] ?? []), ...d.keys.split(',')])] : (app.ui.sel?.[d.list] ?? []).filter((k) => !d.keys.split(',').includes(k)) }; render(); break;
      case 'mv-batch-confirm': case 'mv-batch-cancel': case 'mv-batch-restore': case 'mv-batch-del': {
        const items = d.keys.split(',').map((k) => { const i = k.lastIndexOf('|'); return [k.slice(0, i), k.slice(i + 1)]; });
        const word = { 'mv-batch-confirm': '已確認套用', 'mv-batch-cancel': '已取消', 'mv-batch-restore': '已恢復', 'mv-batch-del': '已刪除' }[a];
        app.ui.sel = { ...app.ui.sel, mv: [] };
        changeUndoable((data) => {
          for (const [ck, id] of items) {
            if (a === 'mv-batch-confirm') confirmMoveWithGroup(data, ck, id);
            else if (a === 'mv-batch-del') deleteMove(data, ck, id);
            else setMovesCancelled(data, ck, [id], a === 'mv-batch-cancel');
          }
        }, `${word} ${items.length} 筆調課${a === 'mv-batch-confirm' ? '（互換的另一筆一併套用）' : ''}`);
        break;
      }
      case 'pend-batch-ack': case 'pend-batch-del': {
        const items = d.keys.split(',').map(pendAt).filter(Boolean);
        app.ui.sel = { ...app.ui.sel, pend: [] };
        changeUndoable((data) => {
          for (const item of items) {
            const src = a === 'pend-batch-del' ? pendSource(data, item) : null;
            if (src?.kind === 'mark') deleteEntry(data, pendSource(data, item).entry.ref);
            else for (const x of a === 'pend-batch-ack' || src?.kind === 'absence' ? item.members ?? [item] : [item]) (a === 'pend-batch-ack' ? ackPending : deletePending)(data, x);
          }
        }, `${a === 'pend-batch-ack' ? '已確認' : '已刪除'} ${items.length} 筆`);
        break;
      }
      case 'fx-batch-del': {
        const ids = d.keys.split(',');
        app.ui.sel = { ...app.ui.sel, fx: [] };
        changeUndoable((data) => { for (const id of ids) removeFixedItem(data, id); }, `已刪除 ${ids.length} 個固定項目`);
        break;
      }
      case 'stu-batch-del': {
        const ids = new Set(d.keys.split(','));
        app.ui.sel = { ...app.ui.sel, stu: [] };
        changeUndoable(() => removeStudents(cls(), ids), `已刪除 ${ids.size} 位學生（含缺曠紀錄）`);
        break;
      }
      case 'mv-filter-clear': app.ui.mvf = {}; render(); break;
      case 'issue-ack': {
        const item = issuesFor(app, app.ui.cross ? { id: '__all__', name: '', members: rangeClasses(app.data, app.ui.range) } : classView(app.data, c), app.ui.cross ? computeAll(app.data, app.rev, rangeClasses(app.data, app.ui.range)) : compute(app.data, c, app.rev)).items.find((x) => x.id === d.id);
        if (!item?.acks?.length) break;
        // 有指定調課（逐筆、多筆）就只解除牽到那幾筆的
        const only = d.moves ? new Set(d.moves.split(',')) : null;
        const acks = only ? (item.ackFacts ?? []).filter((f) => f.moveIds.some((id) => only.has(id))).map((f) => f.anomaly) : item.acks;
        if (!acks.length) break;
        app.ui.ackPick = [];
        change((data) => { for (const a of acks) for (const x of a.members ?? [a]) ackPending(data, x); });
        toast(only ? `${only.size} 筆調課已確認無誤、收起提示；可在待處理頁取回` : '已確認無誤、收起這一項提示；可在頁面下方取回');
        break;
      }
      case 'issue-move-cancel': { let n = 0; change((data) => { n = rejectPendingMoves(data, d.ck, d.ids.split(',')); }); toast(`已記成不套用 ${n} 筆；要改回來在調課紀錄按「恢復這筆」`); break; }
      case 'activity-legacy-ok': {
        // 第 5 項升級說明看過了：舊的活動決定留在存檔（相容），不再套用也不再提示
        change((data) => { const cls2 = data.classes.find((x) => x.id === d.class); if (cls2) cls2.activityDecisionsReviewed = true; });
        toast('知道了；活動上的曠課照節次規則計算');
        break;
      }
      case 'alias-delete': change((data) => { forgetAlias(data, Number(d.i)); }); toast('已刪除這筆對應'); break;
      case 'move-confirm': change((data) => { confirmPendingMove(data, d.ck ?? c.classKey, d.id); }); toast('已確認，這筆調課開始套用'); break;
      // 第 7 項：待確認的四種處理
      case 'move-confirm-one': change((data) => { confirmPendingMove(data, d.ck ?? c.classKey, d.id, { only: true }); }); toast('只套用這一筆；同一張單其他待確認的不變'); break;
      case 'move-sheet': {
        let n = 0;
        if (d.do === 'confirm') change((data) => { confirmPendingMove(data, d.ck, d.id); });
        else change((data) => { n = cancelPendingSheet(data, d.ck, d.id); });
        toast(d.do === 'confirm' ? '整張調課單已套用' : `整張取消 ${n} 筆；要改回來在調課紀錄按「恢復這筆」`);
        break;
      }
      // #308 逐組：data-ids 是整個互換組（或勾選的幾組）
      case 'mvg-apply': case 'mvg-reject': case 'mvg-cancel': case 'mvg-restore': {
        const ids = d.ids.split(',');
        let n = 0;
        keepSheetPlace(t, () => change((data) => {
          n = a === 'mvg-apply' ? confirmPendingGroup(data, d.ck, ids) : a === 'mvg-reject' ? rejectPendingMoves(data, d.ck, ids) : setMovesCancelled(data, d.ck, ids, a === 'mvg-cancel');
        }));
        app.ui.mvPick = (app.ui.mvPick ?? []).filter((x) => !ids.some((id) => x === `${d.ck}:${id}`));
        render();
        toast(a === 'mvg-apply' ? `已套用 ${n} 筆` : a === 'mvg-restore' ? `已恢復 ${n} 筆` : `已記成不套用 ${n} 筆；要改回來按「恢復」`);
        break;
      }
      case 'mvg-all': case 'mvg-clear': {
        const keys = d.ids.split(',').map((id) => `${d.ck}:${id}`);
        const next = new Set(app.ui.mvPick ?? []);
        for (const k of keys) if (a === 'mvg-all' && d.value) next.add(k); else next.delete(k);
        app.ui.mvPick = [...next]; render(); break;
      }
      case 'move-fix': {
        const m = app.data.school.classes[d.ck]?.moves.find((x) => x.id === d.id);
        if (!m) break;
        app.ui.mvFix = { ck: d.ck, id: d.id, subject: m.subject ?? '', fromDate: m.from?.date ?? '', fromPeriod: m.from?.period ?? 1, toDate: m.to?.date ?? '', toPeriod: m.to?.period ?? 1 };
        render(); break;
      }
      case 'move-fix-close': app.ui.mvFix = null; render(); break;
      case 'move-fix-apply': {
        const f = app.ui.mvFix;
        if (!f?.fromDate || !f?.toDate) { toast('請填原訂與改訂日期'); break; }
        change((data) => { fixPendingMove(data, f.ck, f.id, { subject: f.subject.trim(), from: { date: f.fromDate, period: f.fromPeriod }, to: { date: f.toDate, period: f.toPeriod } }); });
        app.ui.mvFix = null; toast('已改正並套用這筆調課'); break;
      }
      case 'move-keep': { let now = null; change((data) => { now = toggleKeepMove(data, d.ck, d.id); }); toast(now ? '已恢復：這筆不再由較新的單自動取代（同一節若有兩筆會列為同節多課）' : '已改回由較新的單自動取代'); break; }
      case 'mv-sheet-toggle': { const s0 = new Set(app.ui.mvSheets ?? []); if (s0.has(d.key)) s0.delete(d.key); else s0.add(d.key); app.ui.mvSheets = [...s0]; render(); break; }
      // 學生缺曠預警單
      case 'slip-dl': downloadSlip(app.data.classes.find((x) => x.id === d.cls) ?? c, d.student, d.kind, d.mode); break;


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
      case 'cal-pick-all': app.ui.calPicked = d.value ? shownPendingKeys() : []; render(); break;
      case 'cal-batch-adopt': batchCalendar('adopt'); break;
      case 'cal-batch-del': case 'cal-batch-set': {
        const keys = shownPendingKeys().filter((k) => (app.ui.calPicked ?? []).includes(k));
        app.ui.calPicked = [];
        let n = 0;
        changeUndoable((data) => { n = a === 'cal-batch-del' ? batchPending(data, keys, 'delete').done : batchSetActual(data, keys, !!d.value); },
          () => (a === 'cal-batch-del' ? `已移到「已刪除」 ${n} 筆` : `已把 ${n} 筆設為${d.value ? '不上課' : '照常上課'}`));
        break;
      }
      case 'cal-batch-grade': {
        const chosen = [...document.querySelectorAll('input[name="bulk-grade"]:checked')].map((x) => x.value);
        if (!chosen.length) { problem('先勾要適用的年級（或全校）'); break; }
        const grades = chosen.includes('all') || chosen.length === 3 ? [] : chosen.map(Number);
        const keys = shownPendingKeys().filter((k) => (app.ui.calPicked ?? []).includes(k));
        app.ui.calPicked = []; app.ui.calGradeBulk = '';
        let out;
        changeUndoable((data) => { out = batchSetGrades(data, keys, grades); },
          () => `已把 ${out.done} 筆改成${grades.length ? grades.map((n) => ['高一', '高二', '高三'][n - 1]).join('、') : '全校'}${out.failed ? `；${out.failed} 筆要先個別修改` : ''}${out.done + out.failed < keys.length ? '；待確認、固定行事表與自動列沒有改' : ''}`);
        break;
      }
      case 'todo-step-go': if (d.start) app.ui.todoSeq = [...document.querySelectorAll('.issue-list > li.issue:not(.issue-done)')].map((x) => x.id.replace(/^iss-/, '')); app.ui.todoAt = d.id; render(); document.getElementById('todo-step-title')?.focus(); break;
      case 'todo-step-close': app.ui.todoAt = ''; render(); break;
      case 'cal-new': app.ui.dedDel = ''; app.ui.calForm = { ref: null, error: '', values: calValues(d.scope === 'class' ? { classes: [c.name] } : undefined) }; render(); break;
      case 'cal-edit': {
        if (d.store === 'fixed') { openFxDate(d.which); break; }
        const ref = calRef(d);
        const found = schoolEntries(app.data).find((x) => refKey(x.ref) === refKey(ref));
        if (!found) break;
        app.ui.calForm = { ref, error: '', imported: found.source.startsWith('ics:'), values: calValues(found) }; render(); break;
      }
      case 'cal-take': {   // 照常上課的行事 → 改成不上課：開對話框選年級與節次，存成手動項目（記住原本那筆）
        const ruled = d.ruled !== undefined && d.ruled !== '' ? app.data.school.calendar?.ruled?.[Number(d.ruled)]?.mark : null;
        const src = ruled ? { ...ruled, type: ruled.type ?? ruled.kind, grades: ruled.grades?.length ? ruled.grades.map(Number) : null, classes: ruled.classes?.length ? ruled.classes : null }
          : schoolEntries(app.data).find((x) => refKey(x.ref) === refKey(calRef(d)));
        if (!src) break;
        app.ui.dedDel = '';
        app.ui.calForm = { ref: null, take: takeKey(src), classes: src.classes ?? [], error: '', values: { ...calValues({ ...src, periods: src.periods?.length ? src.periods : null, grades: src.grades ?? [], classes: src.classes ?? [] }), actual: true, dismiss: false } };
        render(); break;
      }
      case 'cal-untake': {
        let ok = false;
        app.ui.calForm = null;
        change((data) => { ok = untakeEntry(data, calRef(d)); });
        if (ok) toast('已改回照常上課'); break;
      }
      case 'cal-half': {   // 整天／上午／下午：改勾節次後只重算試算
        const half = halfDayPeriods(app.data.settings.amLast);
        const want = d.v === 'am' ? half.am : d.v === 'pm' ? half.pm : d.v === 'all' ? ALL_PERIODS : [];
        for (const x of document.querySelectorAll(`input[name=${d.grade ? `cal-period-g${d.grade}` : 'cal-period'}]`)) x.checked = want.includes(Number(x.value));
        refreshCalPreview(c); break;
      }
      case 'cal-cancel': app.ui.calForm = null; render(); break;
      case 'cal-backdrop': if (e.target === t) { app.ui.calForm = null; render(); } break;
      case 'cal-save': {
        const f = app.ui.calForm;
        const raw = readCalForm();
        const v = formEntry(f.take ? { ...raw, took: f.take } : raw);
        let error = checkValues(v, app.data.semester);
        if (!error) change((data) => { error = saveEntry(data, f.ref, v, { typeName: v.type === 'makeup' ? '補課' : allMarkTypes(data)[v.type] }); }, { rerender: false });
        if (error) { f.values = raw; f.error = error; render(); break; }
        app.ui.calForm = null; render(); toast('已儲存'); break;
      }
      case 'cal-del': if (d.store === 'fixed') { openFxDate(d.which); break; } app.ui.dedDel = refKey(calRef(d)); render(); break;
      // ---------- 固定行事表（第 20 項） ----------
      case 'fx-filter': app.ui.fxFilter = d.v ?? ''; render(); break;
      case 'fx-del': {
        const name = fixedRows(app.data).find((r) => r.item.id === d.id)?.item.name ?? '';
        changeUndoable((data) => { removeFixedItem(data, d.id); }, `已刪除「${name}」；之後也可按「還原預設項目」加回內建項目`);
        break;
      }
      case 'fx-restore': { let n = 0; change((data) => { n = restoreFixedItems(data); }); toast(n ? `已還原 ${n} 項內建項目` : '沒有刪掉的內建項目'); break; }
      case 'fx-date': openFxDate(d.id); break;
      case 'fx-date-add': app.ui.fxDate = { ...readFxDate(), error: '' }; app.ui.fxDate.entries.push({}); render(); break;
      case 'fx-date-rm': { const s0 = readFxDate(); s0.entries.splice(Number(d.i), 1); app.ui.fxDate = { ...s0, error: '' }; render(); break; }
      case 'fx-date-cancel': app.ui.fxDate = null; render(); break;
      case 'fx-date-backdrop': if (e.target === t) { app.ui.fxDate = null; render(); } break;
      case 'fx-date-clear': { const id = app.ui.fxDate?.id; app.ui.fxDate = null; change((data) => { setFixedDates(data, id, []); }); toast('已改回行事曆或規定的日期'); break; }
      case 'fx-date-save': saveFxDate(); break;
      case 'fx-new': app.ui.fxNew = { deduct: 'day', grades: [1, 2, 3], term: [1, 2] }; render(); document.getElementById('fx-n-name')?.focus(); break;
      case 'fx-new-cancel': app.ui.fxNew = null; render(); break;
      case 'fx-new-backdrop': if (e.target === t) { app.ui.fxNew = null; render(); } break;
      case 'fx-new-save': {
        const v = readFxNew();
        let error = null;
        change((data) => { error = addFixedItem(data, v, uid); }, { rerender: false });
        if (error) { app.ui.fxNew = { ...v, error }; render(); break; }
        app.ui.fxNew = null; render(); toast(`已新增固定項目「${v.name.trim()}」`); break;
      }
      case 'ded-del-cancel': app.ui.dedDel = ''; render(); break;
      case 'ded-del-backdrop': if (e.target === t) { app.ui.dedDel = ''; render(); } break;
      case 'ded-del-keep': app.ui.dedDel = ''; change((data) => { setActual(data, calRef(d), false); }); toast('已改成照常上課'); break;
      case 'ded-del-ok': app.ui.dedDel = ''; change((data) => { deleteEntry(data, calRef(d)); }); toast('已移到「已刪除」'); break;
      case 'ded-restore': {
        let error = null;
        change((data) => { error = restoreEntry(data, Number(d.index)); });
        (error ? problem : toast)(error ?? '已復原'); break;
      }
      case 'ded-set':   // 按目前已選的那一邊不動作（不必因此變成「單筆指定」）
        if (t.getAttribute('aria-pressed') !== 'true') change((data) => { setActual(data, calRef(d), d.v === 'off'); });
        break;
      case 'ded-check': document.getElementById('ded-school')?.scrollIntoView({ behavior: 'smooth' }); break;
      case 'ded-follow': change((data) => { setActual(data, calRef(d), null); }); break;
      case 'ded-zero': app.ui.dedZero = !app.ui.dedZero; render(); break;
      case 'ded-open': app.ui.dedOpen = app.ui.dedOpen === d.key ? '' : d.key; render(); break;
      case 'ded-trash': app.ui.dedTrash = !app.ui.dedTrash; break;
      case 'cal-adopt': {
        let error = null;
        change((data) => { error = adoptEntry(data, calRef(d)); });
        (error ? problem : toast)(error ?? '已採用，計入節數'); break;
      }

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

      // 班級與學生
      case 'class-add': {
        const name = val('new-class').trim() || `新班級 ${app.data.classes.length + 1}`;
        const exist = app.data.classes.find((x) => x.classKey === classKeyOf(name));
        if (exist) { app.data.currentClassId = exist.id; app.ui.cross = false; render(); toast(`已有「${exist.name}」，已切換過去`); break; }
        // 同名班級自動帶入全校課表、調課、行事曆標記（依 classKey 對應）
        change((data) => { const nc = newClass(name); const sc = data.school.classes[nc.classKey]; if (sc?.grade) nc.grade = sc.grade + 9; data.classes = [...data.classes, nc]; data.currentClassId = nc.id; }, { rerender: false });
        app.ui.cross = false; render(); break;
      }
      case 'roster-open':
        // 課表裡有、還沒有名冊的班：先建班級資料（預設整班）再貼名單
        if (!d.id && d.key) { let id = ''; change((data) => { id = ensureClassRecord(data, d.key).id; }); d.id = id; }
        if (!d.id) break;
        if (app.data.currentClassId !== d.id) { app.ui.pastePreview = null; app.ui.pasteText = ''; }
        app.data.currentClassId = d.id; app.ui.cross = false; app.ui.rosterOpen = true; render();
        document.getElementById('roster')?.scrollIntoView?.({ block: 'start' }); document.getElementById('paste-roster')?.focus();
        break;
      case 'class-pick': e.preventDefault(); narrowTo(d.id); render(); break;
      case 'class-del':
        if (app.ui.confirmDelClass !== c.id) { app.ui.confirmDelClass = c.id; render(); break; }
        if (!(await backupBeforeReplace())) break;
        app.ui.confirmDelClass = ''; change((data) => { dropStudentRecords(data, { classId: c.id }); data.classes = data.classes.filter((x) => x.id !== c.id); data.currentClassId = data.classes[0]?.id ?? null; }); break;
      case 'student-add': {
        const k = (d.cls && app.data.classes.find((x) => x.id === d.cls)) || c;
        if (k !== c) { app.data.currentClassId = k.id; app.ui.cross = false; }   // 在全校清單裡新增：切到該班，下方名單接著填姓名
        change(() => {
          const seat = app.data.settings.autoSeat ? Math.max(0, ...k.students.map((s) => Number(s.seat) || 0)) + 1 : null;
          const id = uid('s');
          k.students = [...k.students, { id, seat, studentNo: '', name: '' }];
        });
        break;
      }
      case 'student-del': changeUndoable(() => removeStudents(cls(), new Set([d.id])), '已刪除這位學生（含缺曠紀錄）'); break;
      case 'seat-renumber': if (!armed(`renumber:${c.id}`)) break; change(() => { c.students = [...c.students].sort((x, y) => (x.seat ?? 999) - (y.seat ?? 999)).map((s, i) => ({ ...s, seat: i + 1 })); delete c.vacantSeats; }); break;
      case 'paste-clear': app.ui.pastePreview = null; app.ui.pasteText = ''; app.ui.rosterOpen = false; render(); break;
      case 'paste-apply': {
        if (app.ui.pasteFor !== c?.id) { app.ui.pastePreview = null; app.ui.pasteText = ''; render(); problem('名單預覽是別班的，請重新貼上'); break; }
        const { rows, skipped } = skipExisting(c.students, app.ui.pastePreview ?? []);
        change(() => {
          const added = rows.map((r) => ({ id: uid('s'), seat: r.seat, studentNo: r.studentNo, name: r.name }));
          c.students = [...c.students, ...added];
        }, { rerender: false });
        app.ui.pastePreview = null; app.ui.pasteText = ''; render(); toast(`已加入 ${rows.length} 位${skipped ? `，${skipped} 位學號已在名單上，略過` : ''}`); break;
      }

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

      // 請假紀錄批次貼上
      case 'leave-apply': {
        const pv = app.ui.leavePreview;
        if (!pv) break;
        const list = toAbsences(pv);
        const text = app.ui.leaveText;
        const keep = pv.keep;
        let n = { added: 0, skipped: 0 };
        const undo = applyUndoable((data) => { n = applyLeaveRecords(data, list, c?.id); }, () => { app.ui.leaveText = text; app.ui.leavePaste = true; refreshLeavePreview(); });
        undo.label = `已登記 ${n.added} 節${n.replaced ? `（其中取代 ${n.replaced} 節）` : ''}${keep.length ? `，${keep.length} 列待修正（留在貼上框）` : ''}${pv.skip ? `，略過 ${pv.skip} 節` : ''}${n.skipped ? `；${n.skipped} 節的班級或學生已不在名單裡，沒有加入` : ''}`;
        app.ui.leaveReplace = [];
        app.ui.leaveText = keep.join('\n'); app.ui.leavePaste = keep.length > 0;
        refreshLeavePreview(); render(); break;
      }
      case 'apply-undo': undoApply(); break;
      case 'apply-undo-close': app.ui.undo = null; render(); break;
      case 'leave-clear': app.ui.leavePreview = null; app.ui.leaveText = ''; app.ui.leaveReplace = []; app.ui.leavePaste = false; render(); break;
      case 'att-sort': if (app.ui.attSort === d.value) app.ui.attDir = -(app.ui.attDir ?? 1); else { app.ui.attSort = d.value; app.ui.attDir = d.value === 'seat' ? 1 : -1; } render(); break;
      case 'att-sort-near': app.ui.attSort = 'near'; app.ui.attDir = -1; render(); break;
      case 'att-sel': app.ui.attSel = d.type ? { sid: parseRoute().args[0], type: d.type, period: d.period === '' || d.period == null ? null : Number(d.period) } : null; render(); break;
      case 'att-apply': applyAttendance(); break;

      // 匯入
      case 'import-clear': closeImport(); break;
      case 'import-backdrop': if (e.target === t) closeImport(); break;
      // 頂部 0 學分檢核對象：先開摘要浮層
      case 'page-top': window.scrollTo({ top: 0, behavior: 'smooth' }); break;
      // 第 1、8 項：頁內的班級清單點一班＝把頁首「目前查看」切到那一班；「改看全校」切回全校
      case 'pick-class': if (app.data.classes.some((x) => x.id === d.id)) { narrowTo(d.id); app.ui.ttVersion = ''; app.ui.ttSel = ''; } render(); break;
      // 設定頁看某班學分：記住原本的範圍，「回各班清單」或離開設定時還原
      case 'credit-open': if (app.data.classes.some((x) => x.id === d.id)) { app.ui.creditFrom = { range: app.ui.range }; app.data.currentClassId = d.id; app.ui.cross = false; app.ui.range = null; render(); document.getElementById('credit-stats')?.scrollIntoView({ block: 'start' }); } break;
      case 'credit-back': app.ui.cross = true; app.ui.range = app.ui.creditFrom?.range ?? null; app.ui.creditFrom = null; render(); break;
      case 'move-unmark': app.ui.moveAt = null; render(); break;
      case 'ack-pick-all': { const keys = (d.keys ?? '').split('\n'); const s = new Set(app.ui.ackPick ?? []); for (const k of keys) if (d.value) s.add(k); else s.delete(k); app.ui.ackPick = [...s]; render(); break; }
      case 'status-go': {
        const list = document.getElementById('mv-issues') ?? document.getElementById('mv-uncounted');
        if (list) { list.open = true; list.scrollIntoView({ block: 'start' }); break; }
        app.ui.todoSide = true; render(); break;
      }
      case 'rules-default': change((data) => {
        data.settings.modeRules = structuredClone(emptyData().settings.modeRules);
        if (data.settings.calRules) delete data.settings.calRules.activity;
        syncCalendar(data);
      }); toast('「不上課的類別」已還原預設值'); break;
      case 'projection': setProjection(!projectionOn()); render(); break;
      case 'home-tab': app.ui.homeTab = d.v; app.ui.homeTable = false; render(); document.getElementById(`chart-tab-${d.v}`)?.focus(); break;
      case 'view-school': leaveHomeStudent(); app.ui.cross = true; app.ui.range = null; app.ui.scopeNote = ''; render(); break;
      case 'todo-school':
        app.ui.cross = true; app.ui.range = null; app.ui.scopeNote = '';
        if (['student', 'subject'].includes(parseRoute().name)) location.hash = '#/todo'; else render();
        break;
      case 'crumb-settings': e.preventDefault(); app.ui.setTab = 'rules'; render(); break;
      case 'tt-home': e.preventDefault(); app.ui.cross = true; app.ui.range = null; if (location.hash === '#/timetable') { render(); window.scrollTo(0, 0); } else location.hash = '#/timetable'; break;
      case 'ver-school-open': app.ui.verDlg = { kind: d.kind, start: d.start, date: d.start, cls: '' }; render(); break;
      case 'ver-school-diff': {
        const picks = [...(app.ui.verPick ?? [])].sort();
        if (picks.length !== 2) break;
        app.ui.verDlg = { kind: 'diff', start: picks[0], other: picks[1], cls: '' }; render(); break;
      }
      case 'ver-school-close': app.ui.verDlg = null; render(); break;
      case 'ver-school-edit': {
        const dlg = app.ui.verDlg;
        const rec = app.data.classes.find((x) => x.classKey === d.key);
        if (!dlg) break;
        if (!rec) { problem('這一班不在第 1 步的班級名單裡，先到第 1 步新增班級'); render(); break; }
        narrowTo(rec.id);
        app.ui.ttTab = 'versions'; app.ui.ttVersion = versionAt(app.data, d.key, dlg.start)?.id ?? ''; app.ui.verDlg = null; render(); window.scrollTo(0, 0); break;
      }
      case 'ver-school-save': case 'ver-school-delete': {
        const dlg = app.ui.verDlg;
        if (!dlg) break;
        const removing = a === 'ver-school-delete';
        if (!removing && startError(app.data, dlg.start, dlg.date)) break;
        const no = schoolVersions(app.data).find((x) => x.startDate === dlg.start)?.no;
        const before = JSON.stringify(app.data);
        app.ui.verDlg = null; app.ui.verPick = []; app.ui.ttVersion = '';
        change((data) => { if (removing) removeSchoolVersion(data, dlg.start); else setVersionStart(data, dlg.start, dlg.date); }, { rerender: false });
        app.ui.verUndo = { before, rev: app.rev, text: removing ? `已刪除第 ${no} 版。` : `第 ${no} 版的生效日期已改。` };   // 只有下一步之前可以復原
        render(); break;
      }
      case 'ver-school-undo': {
        const u = app.ui.verUndo;
        if (!u || u.rev !== app.rev) break;
        app.ui.verUndo = null;
        change(() => { app.data = JSON.parse(u.before); });
        toast('已復原');
        break;
      }
      case 'close-menu': app.ui.stepMenu = false; if (t.tagName !== 'A' || t.getAttribute('href') === location.hash) render(); break;
      case 'no-moves': change((data) => { data.settings.noMoves = d.value === '1'; }); toast(d.value === '1' ? '已標記本學期沒有調課' : '已取消標記'); break;
      case 'sem-save': {
        const startDate = val('sem-start'); const endDate = val('sem-end');
        if (!startDate || !endDate || startDate > endDate) { problem('請填開學日與休業式，開學日要早於休業式'); return; }
        change((data) => { data.semester = { ...data.semester, startDate, endDate }; semesterDateEdited(data, 'startDate'); semesterDateEdited(data, 'endDate'); fillVersionDates(data); }); toast('已儲存學期日期'); break;
      }
      case 'ics-apply': applyIcs(); break;
      case 'ics-all': {
        syncIcsSemester();   // 先照對話框裡的學期起訖重新判讀，全選的才是畫面上這一批
        app.ui.impIcsAccept = d.value ? [...new Set((app.ui.imp.ics?.reviewItems ?? []).map((i) => i.source))] : [];
        render(); break;
      }
      case 'tt-apply': applyTimetable(); break;
      case 'tt-apply-many': applyTimetableList(); break;
      case 'mv-apply': applyMoves(); break;
      case 'drawer': app.ui.drawer = { student: d.student, subject: d.subject }; render(); document.getElementById(d.focus || 'dr-title')?.focus(); break;
      case 'abs-day': app.ui.absDayOpen = app.ui.absDayOpen === d.key ? '' : d.key; render(); break;
      case 'drawer-close': app.ui.drawer = null; render(); break;
      case 'peek': app.ui.peek = d.what; app.ui.drawer = null; app.ui.excReason = d.v ?? ''; app.ui.excClass = ''; render(); document.getElementById('pk-title')?.focus(); break;
      case 'exc-reason': app.ui.excReason = d.v; render(); document.querySelector('.exc-drawer .exc-chip[aria-pressed="true"]')?.focus(); break;
      case 'peek-close': app.ui.peek = null; render(); break;
      case 'goto-reasons': {   // 結論卡的數字格也用這個跳到名單
        // #307：手機一次只看一欄，按數字卡要先切到那一欄
        if (t.classList.contains('ov-tile')) { app.ui.ovTab = d.v; render(); }
        const target = document.getElementById(d.v || 'reasons');
        target?.scrollIntoView({ block: 'start' });
        if (target && d.v) markJump(target);
        break;
      }
      case 'slip-all': downloadSlips(c, d.students.split(','), d.mode); break;
      case 'slip-school': downloadSchoolSlips(d.students.split(',').filter(Boolean), d.mode); break;
      case 'summary-school': if (confirmMoves(t) && confirmOpen(t)) downloadSchoolSummaries(); break;
      case 'school-summary': if (confirmMoves(t) && confirmOpen(t)) downloadSchoolSummary(d.kind); break;
      case 'todo-export': downloadTodoList(); break;
      case 'mv-group': {
        const { mv } = app.ui.imp;
        const s = new Set(app.ui.impMvConfirm ?? []);
        const causes = sheetCauses(mv.rows);
        for (const r of mv.rows.filter((x) => askable(x) && groupOf(causes, x) === d.cause)) for (const k of sheetKeys(mv, r.key)) if (d.value) s.add(k); else s.delete(k);
        app.ui.impMvConfirm = [...s]; render(); break;
      }
      case 'mv-pair-confirm': {
        const { mv } = app.ui.imp;
        const pair = mv.pairs.find((p) => p.key === d.key);
        if (!pair) break;
        const file = d.key.split('|')[0];
        const keys = mv.rows.filter((r) => r.key.split('|')[0] === file && r.sheetId === pair.sheetId && askable(r)).map((r) => r.key);
        const s = new Set(app.ui.impMvConfirm ?? []);
        const on = keys.every((k) => s.has(k));
        for (const k of keys) if (on) s.delete(k); else s.add(k);
        app.ui.impMvConfirm = [...s]; render(); break;
      }
      case 'mv-prev': {
        const imp = app.ui.imp;
        const set = new Set(app.ui.impMvPrev ?? []);
        if (set.has(d.sheet)) set.delete(d.sheet); else set.add(d.sheet);
        app.ui.impMvPrev = [...set];
        imp.mv = previewMoves(app.data, imp.reads, imp.failedReads, semesterOrNull(), { previousVersion: app.ui.impMvPrev });
        app.ui.impMvConfirm = suggestedKeys(imp.mv);
        render(); break;
      }
      case 'roster-all': app.ui.impRoster = d.value ? rosterFileCandidates(app.data, rosterNow()).groups.map((g) => g.key) : []; render(); break;
      case 'roster-apply': applyRoster(); break;
      case 'folder-all': app.ui.impFolder = d.value ? app.ui.imp.folder.items.filter((i) => i.kind).map((i) => i.id) : []; render(); break;
      case 'folder-start': await startFolder(); break;
      case 'changes-overview': closeImport(); app.ui.cross = true; app.ui.range = null; location.hash = '#/overview'; render(); break;
      case 'import-next': if (app.ui.imp.next) await nextImport(app.ui.imp.next); break;
      case 'backup-apply': {
        const b = app.ui.imp.backup;
        const restored = loadData(b.data);   // 先確認讀得進來，再備份、清畫面
        if (!(await backupBeforeReplace())) break;
        app.ui = resetUi(app.ui);   // 換整份資料：清掉舊資料的預覽、表單、草稿與日期
        change(() => { app.data = restored; }, { rerender: location.hash === '#/overview' });
        location.hash = '#/overview'; toast('已還原備份'); showMigration(restored); break;
      }
      default: break;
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
  const resultOf = (k) => (!k || k.id === c.id ? result : compute(app.data, app.data.classes.find((x) => x.id === k.id), app.rev));
  const slotsOf = (date, k) => {
    const r = resultOf(k);
    return r?.schedule ? daySlots(r.schedule, date) : [];
  };
  const effectOf = (row) => {
    const r = resultOf(row.cls);
    const covered = (x) => !!r?.attendance?.covered?.has(cellKey(x.student.id, x.date, x.period));
    return rowEffect(row, { result: r, mode: officialOf(app.data), covered });
  };
  app.ui.leavePreview = parseLeavePaste(app.ui.leaveText, {
    countedPeriods: countedPeriodsOf(app.data.settings), resolve: makeResolver(classes, app.ui.cross ? null : c.id), absences: withRoster.flatMap((x) => x.absences ?? []), semester: app.data.semester, slotsOf, effectOf, replace: app.ui.leaveReplace,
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
  return { c, view, result, wk: weekModel(app, view, result), base: baseCodes(attendanceOf(app.data, c, result), c), overlay: overlayOf(c) };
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
  if (!undone) { problem('沒有可以復原的補登'); return; }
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
  if (!cells.length) { problem('這個範圍沒有可以補登的課'); render(); return; }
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
  if (!cells.length) { problem('這裡沒有可以補登的課'); return; }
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
  if (parsed.error) { problem(parsed.error); return; }
  if (!parsed.seats.length) { problem('請輸入座號，例如 3 12 25'); return; }
  const [date, p] = slot.split('#');
  const list = rollStudents(ctx.c);
  const missing = parsed.seats.filter((n) => !list.some((s) => Number(s.seat) === n));
  const cells = parsed.seats.map((n) => list.find((s) => Number(s.seat) === n)).filter(Boolean).map((s) => ({ studentId: s.id, date, period: Number(p) }));
  if (!cells.length) { problem(`找不到座號 ${missing.join('、')}`); return; }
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
  if (!plan.length) { problem(skipped ? '下週沒有對得上的課（放假或課表不同），沒有複製' : '這週沒有補登可以複製（先在這週標出缺）'); return; }
  rollCommit(plan, `已複製 ${plan.length} 格到之後 ${weeks} 週${skipped ? `，${skipped} 格沒有課略過` : ''}`);
}
/** 長期請假：複製到指定日期為止（超過休業式以休業式為準） */
function rollCopyUntil() {
  const ctx = rollCtx();
  if (!ctx) return;
  const sid = app.ui.rollSid ?? rollStudents(ctx.c)[0]?.id;
  let until = val('roll-until');
  if (!until) { problem('請先選要複製到哪一天'); return; }
  if (app.data.semester.endDate && until > app.data.semester.endDate) until = app.data.semester.endDate;
  if (until < addDays(ctx.wk.monday, 7)) { problem('請選下一週以後的日期'); return; }
  const r = planCopyUntil(ctx.overlay, sid, ctx.wk.days, until, addDays, (date, p) => rollUsable(ctx, date, p), ctx.base);
  if (!r.plan.length) { problem(r.skipped ? '到那天為止沒有對得上的課（放假或課表不同），沒有複製' : '沒有可以複製的：這週沒有補登，或之後已經是一樣的內容'); return; }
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
  if (!rows.length) { problem('目前沒有和底稿不同的格子'); return; }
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

/** 關閉匯入預覽對話框＝放棄（不改動資料） */
function closeImport() {
  const next = app.ui.imp?.next;
  app.ui.imp = {}; app.ui.impTtClasses = null; app.ui.impTtFrom = ''; app.ui.impMvConfirm = []; app.ui.impMvRestore = []; app.ui.mvFilter = ''; app.ui.impIcsAccept = []; app.ui.impIcsDrop = [];
  // 前一種已套用、這一種取消：照樣列出新增的；結果放到前一種的復原列
  const note = finishImportBatch();
  if (note && app.ui.undo?.rev === app.rev) app.ui.undo.notes = [...(app.ui.undo.notes ?? []), note];
  if (next) { const names = []; for (let n = next; n; n = n.next) names.push(KIND_NAME[n.kind]); toast(`已取消；${names.join('、')}也沒有匯入`); }
  render();
}

// 貼上即預覽（DESIGN.md §4）：內容一變就重算預覽，不需要「預覽」按鈕
let previewTimer = null;
root.addEventListener('input', (e) => {
  const t = e.target;
  const a = t.dataset?.action;
  if (a === 'roll-until') { app.ui.rollUntil = t.value; return; }
  if (a === 'foot-text') {
    // 只改符合列數與按鈕，不整頁重畫（打字中）
    const foot = app.ui.imp?.foot;
    if (!foot) return;
    foot.text = t.value;
    const item = app.ui.imp.att.items.find((x) => foot.id.startsWith(`${x.imp.fileName}|`));
    const n = item ? skipCount(item.imp, t.value) : 0;
    const form = t.closest('.foot-form');
    form.querySelector('#foot-count').textContent = `這份檔案有 ${n} 列符合。開頭文字可以改短（例如只留固定的部分，不含日期）。`;
    form.querySelector('[data-action="foot-apply"]').disabled = !n;
    return;
  }
  if (a === 'mv-field') { keepMoveField(t); return; }
  if (a === 'mvfix-field') { if (app.ui.mvFix) app.ui.mvFix[t.dataset.key] = t.value; return; }
  if (a === 'mv-filter') {
    if (t.type !== 'search') return;   // 下拉與日期在 change 處理
    app.ui.mvf = { ...app.ui.mvf, subj: t.value };
    clearTimeout(previewTimer);
    previewTimer = setTimeout(render, 250);
    return;
  }
  if (a === 'dl-q') {
    if (app.ui.dl) app.ui.dl.q = t.value;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(renderDl, 150);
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
let shiftDown = false;
root.addEventListener('click', (e) => { shiftDown = e.shiftKey; }, true);
/** 一個方塊或欄位改了：照它的 data-action 處理（全選時也逐個走這裡） */
async function applyChange(t) {
  const a = t.dataset?.action;
  if (!a) return;
  lastAnchor = saveFocus(root, t);
  const d = t.dataset;
  const c = cls();
  try {
    switch (a) {
      case 'cal-rule': {   // 行事曆判讀規則逐條開關（預設全開，只存關掉的）。方塊只會送 change（click 對 input 直接略過）
        const on = t.checked;
        change((data) => {
          const next = { ...(data.settings.calRules ?? {}) };
          if (on) delete next[d.key]; else next[d.key] = false;
          data.settings.calRules = next;
          syncCalendar(data);
        });
        const name = CAL_RULES.find((r) => r.key === d.key)?.label ?? '規則';
        toast(on ? `已開啟「${name}」，行事曆照規則重新判讀` : `已關閉「${name}」，那些項目回到逐筆待確認`);
        break;
      }
      case 'ui-check': app.ui[d.key] = t.checked; render(); break;
      case 'sel-box': {
        const order = [...root.querySelectorAll(`[data-action="sel-box"][data-list="${d.list}"]`)].map((x) => x.dataset.key);
        app.ui.sel = toggleSel(app.ui.sel, d.list, d.key, t.checked, { last: shiftDown && app.ui.selLast?.list === d.list ? app.ui.selLast.key : '', order });
        app.ui.selLast = { list: d.list, key: d.key }; render(); break;
      }
      case 'mvg-pick': {   // 勾一筆就連同互換的另一筆一起勾（#308）
        const next = new Set(app.ui.mvPick ?? []);
        for (const id of d.ids.split(',')) if (t.checked) next.add(`${d.ck}:${id}`); else next.delete(`${d.ck}:${id}`);
        app.ui.mvPick = [...next]; keepSheetPlace(t, render); break;
      }
      case 'tw-year': app.ui.termWiz.year = t.value.trim(); app.ui.termWiz.roster = null; render(); break;
      case 'tw-term': app.ui.termWiz.term = t.value; app.ui.termWiz.roster = null; render(); break;
      case 'tw-roster': app.ui.termWiz.roster = t.checked; render(); break;
      case 'mv-field': keepMoveField(t); break;
      case 'actual-course':
        change((data) => setActualCourse(data.classes.find((x) => x.id === d.class), d.student, d.subject, t.value));
        break;
      case 'mvfix-field': if (app.ui.mvFix) app.ui.mvFix[d.key] = t.value; break;
      case 'exc-class': app.ui.excClass = t.value; render(); document.querySelector('.exc-drawer select')?.focus(); break;
      case 'att-sort-pick': app.ui.attSort = t.value; app.ui.attDir = t.value === 'seat' ? 1 : -1; render(); break;
      case 'mv-filter': if (t.type !== 'search') { app.ui.mvf = { ...app.ui.mvf, [d.key]: t.value }; app.ui.moveAt = null; render(); } break;
      case 'cal-filter': app.ui[d.key] = t.value; render(); break;
      case 'cal-field': {
        // 只換試算那一塊：整頁重畫會打斷日期輸入
        if (!app.ui.calForm) break;
        // 切換類別或「分年級」會改版面，整個重畫
        if (t.id === 'cal-type' || t.name === 'cal-bygrade') { app.ui.calForm.values = readCalForm(); render(); break; }
        const scope = { 'cal-grade-all': 'all', 'cal-grade': 'grade', 'cal-class': 'class' }[t.name];
        if (scope) syncScope(scope);
        refreshCalPreview(c);
        break;
      }
      case 'ics-carry': {
        const drop = new Set(app.ui.impIcsDrop ?? []); if (t.checked) drop.delete(d.key); else drop.add(d.key); app.ui.impIcsDrop = [...drop];
        later(syncIcsSemester);
        render(); break;
      }
      // 日期還在輸入中就重畫會打斷：離開欄位後才更新預覽（稍等一下，讓同時按下的按鈕先生效）
      case 'ics-sem': t.addEventListener('blur', () => setTimeout(() => { if (syncIcsSemester()) render(); }, 250), { once: true }); break;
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
      case 'ack-pick': { const s = new Set(app.ui.ackPick ?? []); if (t.checked) s.add(d.key); else s.delete(d.key); app.ui.ackPick = [...s]; render(); break; }
      case 'pick-subj': if (app.ui.pick) { const off = new Set(app.ui.pick.off ?? []); if (t.checked) off.delete(d.key); else off.add(d.key); app.ui.pick.off = [...off]; render(); } break;
      case 'pick-sec': change((data) => {
        const on = new Set(customSections(data));
        if (t.checked) on.add(d.key); else on.delete(d.key);
        data.settings.reportSections = REPORT_SECTIONS.map((x) => x.key).filter((k) => on.has(k));
      }); break;
      case 'cal-pick': { const set = new Set(app.ui.calPicked ?? []); if (t.checked) set.add(d.key); else set.delete(d.key); app.ui.calPicked = [...set]; app.ui.armed = ''; render(); break; }
      case 'cal-pick-type': if (t.value) { app.ui.calPicked = shownPendingKeys(t.value); app.ui.armed = ''; render(); } break;
      case 'roll-pick': app.ui.rollSid = t.value; app.ui.rollAnchor = null; render(); break;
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

      case 'ver-field': ttChange('版本名稱或日期', () => { const s = sch(c); s.timetableVersions = refreshResumes(s.timetableVersions.map((v) => (v.id === d.id ? { ...v, [d.key]: t.value, ...(d.key === 'endDate' ? { endsAtSemesterEnd: t.value >= app.data.semester.endDate } : {}) } : v)), app.data.semester, d.id); }); break;
      case 'ver-school-pick': {
        const picks = (app.ui.verPick ?? []).filter((x) => x !== d.start);
        app.ui.verPick = t.checked ? [...picks, d.start].slice(-2) : picks;   // 最多勾兩版：勾第三版時最早勾的取消
        render(); break;
      }
      case 'ver-school-date': if (app.ui.verDlg) app.ui.verDlg.date = t.value; render(); break;
      case 'ver-school-class': if (app.ui.verDlg) app.ui.verDlg.cls = t.value; render(); break;
      case 'ver-parity': {
        const s = sch(c);
        const v = s.timetableVersions.find((x) => x.id === app.ui.ttVersion) ?? versionsByDate(s.timetableVersions)[0];
        const [wd, p] = app.ui.ttVCell.split('#');
        ttChange('單雙週設定', () => {
          const cells = structuredClone(v.cells ?? {}); cells[wd] = cells[wd] ?? {};
          const cur = cells[wd][p];
          if (t.checked) cells[wd][p] = { odd: cur?.subject ? { subject: cur.subject, teacher: cur.teacher } : cur?.odd, even: cur?.even ?? (cur?.subject ? { subject: cur.subject, teacher: cur.teacher } : undefined) };
          else { const x = cur?.odd ?? cur?.even; if (x) cells[wd][p] = x; else delete cells[wd][p]; }
          s.timetableVersions = refreshResumes(s.timetableVersions.map((x) => (x.id === v.id ? { ...x, cells } : x)), app.data.semester, v.id);
        }); break;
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
      case 'sem': change((data) => { data.semester = { ...data.semester, [d.key]: t.value }; semesterDateEdited(data, d.key); fillVersionDates(data); }); break;
      case 'fx-new-deduct': if (app.ui.fxNew) { app.ui.fxNew = readFxNew(); render(); } break;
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
      case 'subj-credits': ttChange('學分', () => { c.subjectSettings = { ...c.subjectSettings, [d.subject]: creditsInput(c.subjectSettings[d.subject], t.value) }; }); break;
      case 'subj-credited': ttChange('是否計學分', () => { c.subjectSettings = { ...c.subjectSettings, [d.subject]: { ...(c.subjectSettings[d.subject] ?? {}), credited: t.checked } }; }); break;
      case 'final-wait': change((data) => { const w = { ...waitOf(data.settings) }; if (d.key === 'n') w.n = Math.min(366, Math.max(0, Math.round(Number(t.value) || 0))); else w.unit = t.value; data.settings.finalWait = w; }); break;
      case 'operator': change((data) => { data.operator = t.value.trim(); }); break;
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
        try { app.data = loadData(await readDataFile(f)); app.ui = resetUi(app.ui); app.mode = 'manual'; app.termKey = null; app.manualDirty = 0; app.manualDownloaded = false; app.rev++; location.hash = startHash(); render(); showMigration(app.data); }
        catch (err) { problem(err.message); } break;
      }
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
      case 'import-file': { const files = [...(t.files ?? [])]; t.value = ''; await readImport(d.kind, files); break; }
      case 'ics-accept': {
        const s = new Set(app.ui.impIcsAccept ?? []); if (t.checked) s.add(d.src); else s.delete(d.src); app.ui.impIcsAccept = [...s];
        // 重畫會更新移除筆數；先記住對話框裡改過的學期起訖
        syncIcsSemester();
        render(); break;
      }
      case 'tt-replace': app.ui.impTtReplace = d.value; render(); break;
      case 'import-folder': { const files = [...(t.files ?? [])]; t.value = ''; await readImportFolder(files.map((file) => ({ file, path: file.webkitRelativePath || file.name }))); break; }
      case 'orig-folder': { const files = [...(t.files ?? [])]; t.value = ''; await readOriginals(files); break; }
      case 'proof-originals': { const files = [...(t.files ?? [])]; t.value = ''; await addProofOriginals(files); break; }
      case 'proof-file': { const f = t.files?.[0]; t.value = ''; if (f) await openProofFile(f); break; }
      case 'folder-choose': { const s = new Set(app.ui.impFolder ?? []); if (t.checked) s.add(d.key); else s.delete(d.key); app.ui.impFolder = [...s]; render(); break; }
      case 'roster-choose': {
        const s = new Set(app.ui.impRoster ?? defaultRosterChoice(app.data, rosterFileCandidates(app.data, rosterNow()).groups));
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
      case 'tt-file-from': {
        const i = Number(d.i);
        t.addEventListener('blur', () => setTimeout(() => {
          if (!app.ui.imp?.tts || t.value === (app.ui.impTtFroms?.[i] ?? timetablePublishDate(app.ui.imp.tts[i], semesterOrNull()) ?? '')) return;
          app.ui.impTtFroms = { ...app.ui.impTtFroms, [i]: t.value };
          app.ui.impTtReplace = '';
          render();
        }, 250), { once: true });
        break;
      }

      case 'wipe-files': { app.ui.wipeFiles = t.checked; render(); break; }
      case 'wipe-manual': { if (app.ui.wipe) app.ui.wipe.manual = t.checked; render(); break; }
      case 'att-rule': { app.ui.impAttRules = toggleRule(app.ui.impAttRules, d.stamp, d.level, t.checked); later(reprepareAttendance); render(); break; }
      case 'att-class-as': { app.ui.impAttRules = pickClass(app.ui.impAttRules, d.key, t.value); later(reprepareAttendance); render(); break; }
      case 'roster-class-as': { app.ui.impRosterRules = pickClass(app.ui.impRosterRules ?? noChoices(), d.key, t.value); chooseRosterClass(t.value); render(); break; }
      case 'roster-class-keep': { app.ui.impRosterRules = keepPick(app.ui.impRosterRules, 'cls', d.key, t.checked); render(); break; }
      case 'att-code-as': { app.ui.impAttRules = pickCode(app.ui.impAttRules, d.key, t.value); later(reprepareAttendance); render(); break; }
      case 'att-code-keep': { app.ui.impAttRules = keepPick(app.ui.impAttRules, 'code', d.key, t.checked); render(); break; }
      case 'att-class-keep': { app.ui.impAttRules = keepPick(app.ui.impAttRules, 'cls', d.key, t.checked); render(); break; }
      case 'att-same-keep': { app.ui.impAttRules = keepPick(app.ui.impAttRules, 'same', d.key, t.checked); render(); break; }
      case 'att-clear': { app.ui.impAttClear = t.checked; later(reprepareAttendance); render(); break; }
      case 'col-pick': { app.ui.imp.columns.chosen[d.key] = t.value; render(); break; }
      case 'col-keep': { app.ui.imp.columns.keep[d.key] = t.checked; render(); break; }
      case 'read-keep': { app.ui.imp.readPicks[d.group][d.key].keep = t.checked; render(); break; }
      case 'att-no-keep': { app.ui.imp.noKeep = t.checked; render(); break; }
      case 'att-no-col': { if (t.value) changeReading((p) => ({ ...p, cols: { ...p.cols, [t.value]: { to: 'studentNo', keep: app.ui.imp.noKeep !== false } } })); break; }
      case 'foot-keep': { app.ui.imp.foot.keep = t.checked; render(); break; }
      case 'att-clean': { app.ui[d.key] = t.checked; later(reprepareAttendance); render(); break; }
      case 'att-name': { app.ui.impAttNames = { ...app.ui.impAttNames, [d.key]: t.value }; break; }
      case 'att-same': { const s = new Set(app.ui.impAttSame ?? []); if (t.checked) s.add(d.key); else s.delete(d.key); app.ui.impAttSame = [...s]; render(); break; }
      case 'att-diff-name': { app.ui.impAttDiffNames = { ...app.ui.impAttDiffNames, [d.key]: t.value }; break; }
      case 'att-roster': { const s = new Set(app.ui.impAttRoster ?? []); if (t.checked) s.add(d.key); else s.delete(d.key); app.ui.impAttRoster = [...s]; reprepareAttendance(); render(); break; }
      case 'leave-replace': { const set = new Set(app.ui.leaveReplace ?? []); if (t.checked) set.add(d.key); else set.delete(d.key); app.ui.leaveReplace = [...set]; later(refreshLeavePreview); render(); break; }
      case 'mv-confirm': { const s = new Set(app.ui.impMvConfirm ?? []); for (const k of d.id.split(',').flatMap((id) => sheetKeys(app.ui.imp.mv, id))) if (t.checked) s.add(k); else s.delete(k); app.ui.impMvConfirm = [...s]; render(); break; }
      case 'mv-restore': { const s = new Set(app.ui.impMvRestore ?? []); if (t.checked) s.add(d.id); else s.delete(d.id); app.ui.impMvRestore = [...s]; render(); break; }
      default: break;
    }
  } catch (err) {
    if (err instanceof ReadOnlyError) { problem(err.message); render(); return; }
    console.error(err);
    problem(`發生錯誤：${err.message}`);
  }
}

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

// ---------- 重現報表（#329） ----------
/** 匯入的原始檔封存到資料夾（只有資料夾模式）；失敗不擋匯入 */
async function keepOriginal(kind, file) {
  if (app.mode !== 'folder' || otherTabNow()) return;
  try { await saveOriginal(app.store.dir, { kind, name: file.name, bytes: await file.arrayBuffer() }); } catch (err) { console.error(err); }
}
/** 整批刪除勾了「連存證與原始檔一起刪」：資料刪完再清檔案（不能復原） */
async function wipeArchive() {
  const on = app.ui.wipeFiles;
  app.ui.wipeFiles = false;
  if (!on || app.mode !== 'folder' || otherTabNow() || readOnlyNow()) return;
  try {
    if (!(await app.store.ensurePermission(false))) throw new Error('沒有資料夾的存取權限');
    const n = await clearArchive(app.store.dir);
    app.proofs = null;
    toast(`已刪除報表存證與原始檔 ${n} 個`);
    render();
  } catch (err) { console.error(err); problem(`資料已刪除，但報表存證與原始檔沒有刪乾淨：${err.message}`); }
}
const pairsOf = (items) => items.map((x) => [x.studentId, x.subject]);
/** 下載正式報表時存一份當時的資料與數字（使用者裁示）。同步取下當下內容，寫檔在背景；失敗只提示，不擋下載 */
function keepProof(kindName, kind, scopes, { mode, school = false } = {}) {
  if (app.mode === 'demo' || !scopes.length) return;
  const fail = (err) => { console.error(err); problem(`報表已下載，但沒有存到報表存證：${err.message}`); };
  try {
    const spec = { kind, label: proofLabel(app.data, kindName, scopes, { school }), mode, variant: app.ui.variant, scopes, school, today: localDay() };
    const { record, dataText } = buildProof(app.data, spec, { version: ENGINE_VERSION, term: app.data.semester?.label ?? '', rev: app.rev });
    record.sources = sourcesOf(app.data);
    writeProof(record, dataText, app.mode === 'folder' ? app.store : null).catch(fail);
  } catch (err) { fail(err); }
}
async function writeProof(record, dataText, store) {
  record.dataHash = await hashText(dataText);
  if (!record.dataHash) return;
  if (store) {
    if (!(await store.ensurePermission(false))) throw new Error('沒有資料夾的存取權限');
    await saveProof(store.dir, record, dataText);
    app.proofs = null;
    if (parseRoute().name === 'settings') render();
    return;
  }
  const bytes = new TextEncoder().encode(JSON.stringify({ ...record, data: JSON.parse(dataText) }));
  // 晚一點下載：和報表同一瞬間觸發，瀏覽器可能只放行一個
  setTimeout(() => downloadFile({ bytes, mime: 'application/json', fileName: `報表存證_${fileNamePart(record.label)}_${record.day}.json` }), 1200);
}
function keepSchoolProof() {
  keepProof('全校總表', 'school', trackedClasses(app.data).map((k) => ({ classId: k.id })), { mode: officialOf(app.data), school: true });
}
/** 自訂下載：依學生的報表與班級總表記一筆，全校總表另記一筆（指紋不同） */
function keepPlanProof(m) {
  const scopes = new Map();
  const names = new Set();
  for (const u of m.plan.units) {
    if (u.kind === 'todo' || u.kind === 'school') continue;
    names.add(REPORT_KINDS.find(([k]) => k === u.kind)[1]);
    if (u.kind === 'class') { scopes.set(u.cls.id, { classId: u.cls.id }); continue; }
    for (const e of u.entries) {
      const had = scopes.get(e.cls.id) ?? { classId: e.cls.id, pairs: [] };
      for (const subject of e.subjects) if (had.pairs && !had.pairs.some(([a, b]) => a === e.entry.st.student.id && b === subject)) had.pairs.push([e.entry.st.student.id, subject]);
      scopes.set(e.cls.id, had);
    }
  }
  keepProof([...names].join('＋'), 'custom', [...scopes.values()], { mode: m.mode });
  if (m.plan.units.some((u) => u.kind === 'school')) keepSchoolProof();
}

let proofLoading = null;
/** 設定頁的清單：資料夾換了或剛存了新的就重讀 */
function loadProofList() {
  if (app.mode !== 'folder' || !app.store) return;
  const dir = app.store.dir;
  if (app.proofs?.dir === dir || proofLoading === dir) return;
  proofLoading = dir;
  app.proofs = { dir, list: null };
  listProofs(dir).then((list) => ({ dir, list }), (err) => ({ dir, list: null, error: err.message })).then((got) => {
    proofLoading = null;
    if (app.store?.dir !== dir) return;
    app.proofs = got;
    if (parseRoute().name === 'settings') render();
  });
}
/** load() → { snapshot }，丟錯就顯示「無法重現」 */
async function runProof(record, load) {
  const mine = { record, busy: true };
  app.ui.proof = mine;
  render();
  let next;
  try {
    const result = replayProof(record, await load());
    const originals = app.mode === 'folder' ? await checkOriginals(app.store.dir, record.sources ?? []) : null;
    next = { record, result, originals };
  } catch (err) { console.error(err); next = { record, error: err.message }; }
  if (app.ui.proof !== mine) return;
  app.ui.proof = next;
  render();
  document.getElementById('proof-title')?.focus();
}
/** 手動存檔模式：使用者選存證檔 */
async function openProofFile(file) {
  let saved;
  try { saved = JSON.parse(await file.text()); } catch { problem('這不是報表存證檔'); return; }
  if (!isProof(saved) || !saved.data) { problem('這不是報表存證檔'); return; }
  const { data, ...record } = saved;
  await runProof(record, async () => {
    if ((await hashText(JSON.stringify(data))) !== record.dataHash) throw new Error('存證檔裡的資料被改過');
    return data;
  });
}
/** 選放原始檔的資料夾：雜湊對得上的補進「原始檔」，再核對一次 */
async function addProofOriginals(files) {
  const o = app.ui.proof;
  if (!o?.record || !files.length) return;
  const want = new Map((o.record.sources ?? []).map((s) => [s.sha256, s]));
  const found = new Set();
  for (const file of files) {
    const bytes = await file.arrayBuffer();
    const source = want.get(await sha256Hex(bytes));
    if (!source) continue;
    found.add(source.sha256);
    if (app.mode === 'folder' && !otherTabNow()) await saveOriginal(app.store.dir, { kind: source.kind, name: file.name, bytes });
  }
  const originals = app.mode === 'folder' ? await checkOriginals(app.store.dir, [...want.values()])
    : { ok: [...want.values()].filter((s) => found.has(s.sha256)), missing: [...want.values()].filter((s) => !found.has(s.sha256)), changed: [] };
  if (app.ui.proof !== o) return;
  app.ui.proof = { ...o, originals };
  render();
}

// ---------- 原始檔核對（#310） ----------
/** 讀原始資料夾，用目前規則重讀後和存檔比；只讀不寫（全部一致時只記「核對過」） */
async function readOriginals(files) {
  if (!files.length || !app.ui.orig) return;
  const names = sourceNames(app.data);
  const mine = { step: 'reading', done: 0, total: files.length };
  app.ui.orig = mine;
  render();
  const step = async () => { render(); await new Promise((ok) => setTimeout(ok)); };
  const wanted = files.filter((f) => names.has(f.name) || isArchiveName(f.name));
  const folder = await scanFolder(wanted.map((file) => ({ file, path: file.webkitRelativePath || file.name })), { semester: semesterOrNull(), reading: storedReading(app.data, readOptions(app.data)) });
  if (app.ui.orig !== mine) return;
  const items = folder.items.filter((i) => names.has(i.file.name) && !i.reason?.startsWith('和「'));
  mine.total = items.length;
  const reads = { tt: [], mv: [], att: [] };
  const failed = [];
  for (const item of items) {
    mine.done++;
    await step();
    if (app.ui.orig !== mine) return;
    if (!['tt', 'mv', 'att'].includes(item.kind)) { failed.push({ name: item.path, reason: item.reason ?? '看不出是哪一種檔案' }); continue; }
    try {
      const read = await parseImport(item.kind, item.file, item.kind === 'att' ? storedReading(app.data, readOptions(app.data), item.file.name) : undefined);
      reads[item.kind].push(item.kind === 'tt' ? { tt: read } : read);
    } catch (err) { console.error(err); failed.push({ name: item.path, reason: importError(err).message }); }
  }
  const counts = { tt: reads.tt.length, mv: reads.mv.length, att: reads.att.length, unused: files.filter((f) => !names.has(f.name) && !isArchiveName(f.name)).length };
  if (!counts.tt && !counts.mv && !counts.att) {
    app.ui.orig = { step: 'pick', error: failed.length ? `讀不了：${failed.map((f) => `${f.name}（${f.reason}）`).join('、')}` : '這個資料夾裡沒有存檔用到的原始檔，請選放原始檔的資料夾。' };
    render();
    return;
  }
  const { diffs, same } = compareOriginals(app.data, reads);
  const missing = missingFiles(app.data, reads);
  app.ui.orig = { step: same ? 'same' : 'diff', reads, diffs, missing, failed, counts, choices: {} };
  if (same && !readOnlyNow()) change((data) => { markChecked(data, reads); });
  else render();
  document.getElementById('orig-title')?.focus();
}

function applyOriginals() {
  const o = app.ui.orig;
  if (!o?.reads) return;
  let n = 0;
  const undo = applyUndoable((data) => { n = applyChoices(data, o.diffs, o.choices, o.reads); });
  undo.label = `已套用原始檔核對：改用原始檔 ${n} 處`;
  app.ui.orig = null;
  render();
  toast(o.missing.length ? `已套用；有 ${o.missing.length} 份找不到的原始檔仍算舊規則讀的` : '已套用，原始檔核對完成');
}

// ---------- 匯入 ----------
/** 這次用哪一版規則、讀的是哪個原始檔（#310） */
const stampOf = async (kind, file) => parserStamp(kind, await sha256Hex(await file.arrayBuffer()));

/** 解析一個檔；檔案已通過 checkFile。reading＝欄名與略過列的讀法（缺曠檔、名單） */
async function parseImport(kind, file, reading = readOptions(app.data)) {
  if (kind !== 'backup') await keepOriginal(kind, file);
  if (kind === 'ics') {
    const names = [...new Set([...app.data.classes.map((c) => c.name), ...Object.values(app.data.school.classes).map((c) => c.className)])];
    const cal = importers.importCalendar(await file.text(), { classNames: names, fallbackSemester: semesterOrNull(), periodTimes: periodTimesOf(app.data) });
    cal.fileName = file.name;
    return cal;
  }
  if (kind === 'tt') {
    const tt = await readTimetable(file, { semester: semesterOrNull(), fileName: file.name });
    tt.fileName = file.name;
    tt.parser = await stampOf('timetable', file);
    return tt;
  }
  if (kind === 'mv') {
    const preview = await readMoves(file, { fileName: file.name, semester: semesterOrNull(), classNames: Object.values(app.data.school?.classes ?? {}).map((c) => c.className) });
    return { preview, fileName: file.name, modified: file.lastModified, digest: fileDigest(await file.arrayBuffer()), parser: await stampOf('moves', file) };
  }
  if (kind === 'att') {
    const read = await readAttendance(file, reading);
    return { ...read, imp: { ...read.imp, parser: await stampOf('attendance', file), modified: file.lastModified }, modified: file.lastModified };
  }
  if (kind === 'roster') {
    const roster = await readRoster(file, reading);
    if (!roster.classes.length && !roster.problems.length) {
      const err = new Error(roster.notes[0] ?? '檔案裡找不到學生名單');
      if (roster.unread.length) err.needColumns = roster.unread[0];
      throw err;
    }
    return { ...roster, fileName: file.name };
  }
  const obj = unwrap(await file.text());   // backup
  normalizeData(obj.data);   // 內容不對或版本太新：預覽前就說明
  return { fileName: file.name, savedAt: obj.savedAt, data: obj.data };
}

/** 缺曠預覽裡改了勾選（清舊紀錄、建名單、欄名與略過列）：重算。改到讀不出欄位就從檔案重讀、回到指定欄位 */
function reprepareAttendance() {
  const att = app.ui.imp.att;
  const reading = readOptions(app.data, app.ui.imp.readPicks);
  let items;
  try {
    items = att.items.map((x) => withFixes(x, { fillDown: !!app.ui.impAttFill, seatMatch: !!app.ui.impAttSeat, reading, ...ruleChoices(app.data, x.analysis, app.ui.impAttRules) }));
  } catch (err) {
    if (!err.needColumns) throw err;
    rereadImport().catch((e) => { console.error(e); problem(`發生錯誤：${importError(e).message}`); });
    return;
  }
  att.roster = rosterCandidates(app.data, items);   // 指定了班名或同一位之後，不用再建名單的人要從清單拿掉
  att.items = prepareAttendance(app.data, items, { clearStale: app.ui.impAttClear, roster: { groups: att.roster.groups, keys: app.ui.impAttRoster } });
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
  if (!changes.list.length) return changes.held ? { tone: 'warn', text: noChangeText(changes), href: '#/todo', link: '看待處理' } : { tone: 'info', text: noChangeText(changes) };
  app.ui.imp = { changes };
  return null;
}
/** 整批結束的結果放到復原列（設計稿第二份第 28、29 項） */
function addBatchNote(undo, next) {
  if (next) return;
  const note = finishImportBatch();
  if (note) undo.notes = [...(undo.notes ?? []), note];
}
/** 排在後面的檔案：接著開它的預覽 */
async function nextImport(next) {
  app.ui.imp = {};
  app.ui.impMvConfirm = []; app.ui.impMvRestore = [];
  await readImport(next.kind, next.files, next.next ?? null);
}
/** 套用完這一步：後面還有就接著讀，沒有就重畫 */
function continueImport(next) {
  if (next) nextImport(next).catch((err) => { console.error(err); problem(`發生錯誤：${importError(err).message}`); });
  render();
}

// ---------- 整個資料夾 ----------
/** 讀整個資料夾：逐檔分辨種類，列出來讓使用者勾 */
async function readImportFolder(list) {
  if (!list.length) return;
  if (!app.data) { problem('請先建立或開啟資料，再匯入資料夾'); return; }
  const mine = { busy: `正在分辨 ${list.length} 個檔案是哪一種…` };
  app.ui.imp = mine;
  render();
  const folder = await scanFolder(list, {
    semester: semesterOrNull(),
    reading: readOptions(app.data),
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
async function readImport(kind, files, next = null, zipNote = null, readPicks = noReadPicks(), keepUi = false) {
  if (!files.length) return;
  const mine = { error: null, next, kind, files, readPicks };   // 同時只開一個預覽對話框
  let need = null;   // 第一個欄名認不出來的檔（#319）
  app.ui.imp = mine;
  const read = [];
  const failed = [];
  // 調課單、課表可以直接選 .zip：解開取 Word／PDF，略過的檔與重複的檔在預覽裡說明
  if (ZIP_KINDS.has(kind) && files.some((f) => isArchiveName(f.name))) {
    const ex = await expandArchives(files.map((file) => ({ file, path: file.name })));
    files = ex.list.map((x) => x.file);
    zipNote = mergeZipNote(zipNote, ex);
    if (!files.length) { Object.assign(mine, { error: ex.skipped.find((s) => isArchiveName(s.path))?.reason ?? '壓縮檔裡沒有 Word 或 PDF', zip: zipNote }); render(); return; }
  }
  if (zipNote) mine.zip = zipNote;
  mine.files = files;
  if (files.length > 1 && !MULTI_KINDS.has(kind)) mine.error = `${KIND_NAME[kind]}一次只能匯入一個檔案，這次選了 ${files.length} 個。`;
  else for (const file of files) {
    try {
      const bad = await importers.checkFile(kind, file);   // 選錯檔、空檔、太大：給白話訊息，不往下解析
      if (bad) failed.push({ fileName: file.name, message: bad });
      else read.push(await parseImport(kind, file, readOptions(app.data, readPicks)));
    } catch (err) {
      if (err.needColumns) { need ??= { ...err.needColumns, fileName: file.name }; continue; }
      console.error(err);
      const why = importError(err);
      failed.push({ fileName: file.name, message: `無法讀取「${file.name}」：${why.message}`, detail: why.detail });
    }
  }
  if (app.ui.imp !== mine) return;   // 讀檔期間又選了別的檔，或已經換成別份資料
  if (need) {
    app.ui.imp = { columns: columnsState(kind, need.fileName, need), kind, files, next, zip: zipNote, readPicks };
    render();
    document.getElementById('imp-title')?.focus();
    return;
  }
  if (!read.length) { if (failed.length) Object.assign(mine, { error: failed[0].message, detail: failed[0].detail, failed }); }
  else try {
    if (kind === 'mv') { mine.reads = read; mine.failedReads = failed; app.ui.impMvPrev = []; mine.mv = previewMoves(app.data, read, failed, semesterOrNull()); app.ui.impMvConfirm = suggestedKeys(mine.mv); app.ui.impMvRestore = []; app.ui.impMvDropMissing = false; app.ui.mvFilter = ''; }
    else if (kind === 'att') {
      if (!keepUi) { app.ui.impAttRules = noChoices(); app.ui.impAttConflict = false; app.ui.impAttRows = false; app.ui.impAttClear = false; app.ui.impAttFill = false; app.ui.impAttSeat = false; app.ui.impAttRoster = []; app.ui.impAttNames = {}; app.ui.impAttSame = []; app.ui.impAttDiffNames = {}; }
      const items = prepareAttendance(app.data, read.map((x) => withFixes(x, ruleChoices(app.data, x.analysis, noChoices()))));
      mine.att = { items, failed, roster: rosterCandidates(app.data, items) };
      if (keepUi) reprepareAttendance();
    }
    else if (kind === 'tt' && read.length > 1) { mine.tts = read; app.ui.impTtClasses = null; app.ui.impTtReplace = ''; app.ui.impTtFroms = {}; app.ui.impDiffOpen = {}; }
    else mine[kind] = read[0];
    if (kind === 'roster' && !keepUi) { app.ui.impRoster = null; app.ui.impRosterRules = noChoices(); }
    if (kind === 'ics') { app.ui.impIcsAccept = rememberedAccepts(app.data, mine.ics); app.ui.impIcsDrop = []; app.ui.impIcsAllRemoved = false; app.ui.impIcsAllHeld = false; }
    if (kind === 'tt' && mine.tt) { app.ui.impTtClasses = null; app.ui.impTtReplace = ''; app.ui.impTtFrom = ''; app.ui.impDiffOpen = {}; if (!read[0].classes.length) mine.error = timetableSkipReason(read[0]) === '教師個人課表，不是班級課表' ? '這個檔案是教師個人課表，不是班級課表。請改選各班的班級課表。' : read[0].skipped?.some((x) => x.reason.startsWith('課表沒有')) ? `${read[0].skipped.filter((x) => x.reason.startsWith('課表沒有')).map((x) => `${x.className}：${x.reason}`).join('；')}。請用完整的課表。` : '這個檔案裡找不到高中部的課表。'; }
  } catch (err) {
    console.error(err);
    const why = importError(err);
    app.ui.imp = { error: `無法預覽：${why.message}`, detail: why.detail, next, kind };
  }
  render();
  document.getElementById('imp-title')?.focus();
}

/** 欄名或略過列的讀法改了：同一批檔案重讀一次，其他勾選留著 */
function rereadImport() {
  const { kind, files, next, zip, readPicks } = app.ui.imp;
  return readImport(kind, files, next, zip ?? null, readPicks, true);
}

/** 改這次的讀法，缺曠檔就地重算、名單重讀檔案 */
function changeReading(change) {
  const imp = app.ui.imp;
  imp.readPicks = change(imp.readPicks ?? noReadPicks());
  if (imp.att) { later(reprepareAttendance); render(); return; }
  rereadImport().catch((err) => { console.error(err); problem(`發生錯誤：${importError(err).message}`); });
}

/** 把檔案拖進視窗：分辨種類後走同一個預覽對話框 */
async function dropImport(files) {
  if (!app.data) { problem('請先建立或開啟資料，再把檔案拖進來匯入'); return; }
  if (modalDialog()) { problem('請先關閉目前的視窗，再把檔案拖進來'); return; }
  let zipNote = null;
  if (files.some((f) => isArchiveName(f.name))) {
    const ex = await expandArchives(files.map((file) => ({ file, path: file.name })));
    zipNote = mergeZipNote(null, ex);
    files = ex.list.map((x) => x.file);
    if (!files.length) { app.ui.imp = { error: ex.skipped[0]?.reason ?? '壓縮檔裡沒有 Word 或 PDF', zip: zipNote }; render(); return; }
  }
  const list = await kindsForDrop(files, readOptions(app.data));
  const plan = planDrop(list);
  if (plan.kind) {
    app.ui.weekBefore = null;
    const of = (k) => files.filter((_, i) => list[i].kind === k);
    await readImport(plan.kind, plan.next ? of(plan.kind) : files, plan.next ? { kind: plan.next, files: of(plan.next) } : null, zipNote);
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
/** 可以直接選 .zip 的種類 */
const ZIP_KINDS = new Set(['mv', 'tt']);
/** 預覽上方的說明：解開幾個壓縮檔、略過哪些檔、哪些內容重複只算一次 */
function mergeZipNote(prev, ex) {
  const n = prev ?? { archives: 0, skipped: [], duplicates: [] };
  return { archives: n.archives + ex.archives, skipped: [...n.skipped, ...ex.skipped], duplicates: [...n.duplicates, ...ex.duplicates] };
}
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
  applyUndoable((data) => { applyCalendarImport(data, cal, { acceptedSources, startDate, endDate, fileName: cal.fileName ?? '', dropMovedActual: app.ui.impIcsDrop ?? [] }); }).label = '已套用行事曆';
  app.ui.imp = {};
  toast(`已套用行事曆（全校一份，依年級、班級套到各班）${removed.length ? `；移除原有標記 ${removed.length} 筆` : ''}${timeNoteTail()}`);
  continueImport(next);
}

// ---------- 固定行事表：改日期、新增項目的表單 ----------
function openFxDate(id) {
  const row = fixedRows(app.data).find((r) => r.item.id === id);
  if (!row) return;
  const it = row.item;
  let entries;
  if (row.source === 'manual' && row.entries?.length) entries = row.entries.map((x) => ({ ...x }));
  else if (!row.dates.length) entries = [{}];
  else if (isRange(it)) entries = [{ date: row.dates[0], endDate: row.dates.length > 1 ? row.dates.at(-1) : '' }];
  else if (it.user || it.holiday || it.custom) entries = row.dates.map((date) => ({ date }));
  else entries = [{ date: row.dates[0] }];
  app.ui.fxDate = { id, entries, error: '' };
  render();
  document.getElementById('fx-date-title')?.focus();
}
function readFxDate() {
  const s = app.ui.fxDate;
  const all = (n) => [...document.querySelectorAll(`[name=${n}]`)].map((x) => x.value);
  const d = all('fx-d'); const e = all('fx-e'); const w = all('fx-w'); const n = all('fx-note');
  return { ...s, entries: d.map((date, i) => ({ date, endDate: e[i] || '', followWeekday: w[i] ? Number(w[i]) : null, note: n[i] ?? '' })) };
}
function saveFxDate() {
  const s = readFxDate();
  const list = s.entries.filter((x) => x.date);
  const { from, to } = termRange(termOf(app.data));
  const bad = list.find((x) => x.date < from || x.date > to || (x.endDate && (x.endDate < x.date || x.endDate > to)));
  let error = bad ? `日期要在這學期（${from}～${to}）之內，最後一天不能早於第一天` : '';
  if (!error && (s.id === 'start' || s.id === 'end')) {
    const other = s.id === 'start' ? app.data.semester.endDate : app.data.semester.startDate;
    const d0 = list[0]?.date;
    if (!d0) error = `請填${s.id === 'start' ? '開學日' : '休業式'}`;
    else if (other && (s.id === 'start' ? d0 > other : d0 < other)) error = '開學日要早於休業式';
  }
  if (error) { app.ui.fxDate = { ...s, error }; render(); return; }
  app.ui.fxDate = null;
  change((data) => { setFixedDates(data, s.id, list); if (s.id === 'start' || s.id === 'end') fillVersionDates(data); });
  toast(list.length ? '已儲存日期（手動填，重新匯入行事曆不會蓋掉）' : '已清掉日期');
}
function readFxNew() {
  const on = (n) => [...document.querySelectorAll(`[name=${n}]:checked`)].map((x) => Number(x.value));
  const deduct = document.querySelector('[name=fx-n-deduct]:checked')?.value ?? 'day';
  return { name: val('fx-n-name'), grades: on('fx-n-grade'), deduct, periods: on('fx-n-period'), term: on('fx-n-term'), keywords: val('fx-n-words') };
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

/** 課表的各節時間沒有全部採用時，接在匯入完成訊息後面 */
const timeNoteTail = () => { const note = periodTimeNote(app.data); return note ? `；注意：${note}` : ''; };

function applyTimetable() {
  // 填完日期直接按套用：先照新日期重畫預覽，讓使用者看過結果
  if (syncTtFrom()) { render(); return; }
  const { tt, next } = app.ui.imp;
  const chosen = app.ui.impTtClasses ?? defaultTimetableChoice(app.data, tt);
  const labelOf = (v) => v.label || (v.startsFromRemark ? `${fmtDate(v.startDate, false)} 起課表` : '課表');
  let out;
  const undo = applyUndoable((data) => { out = applyTimetableImport(data, tt, chosen, { semester: semesterOrNull(), labelOf, replaceSameDate: app.ui.impTtReplace === 'replace', from: validFrom(app.ui.impTtFrom) }); });
  undo.label = `已匯入課表：新增 ${out.versions} 個版本`;
  app.ui.imp = {}; app.ui.impTtFrom = '';
  toast(`課表已匯入：讀到 ${out.stored} 班、新增 ${out.versions} 個版本${out.unchanged ? `（${out.unchanged} 班已經匯入過，沒有重複新增）` : ''}${out.added ? `，新增檢核班級 ${out.added} 個` : ''}${out.replaced ? `；${out.replaced} 班的舊版本已取代` : ''}${out.moved ? `；${out.moved} 班原有版本的日期改到較晚` : ''}${out.freed ? `；解除待確認的調課 ${out.freed} 筆` : ''}${timeNoteTail()}`);
  continueImport(next);
}
/** 多份課表一次套用：生效日照清單上的值 */
function applyTimetableList() {
  const { tts, next } = app.ui.imp;
  const semester = semesterOrNull();
  const typed = app.ui.impTtFroms ?? {};
  const files = tts.map((tt, i) => ({ tt, from: validFrom(typed[i]) }));
  const chosen = app.ui.impTtClasses ?? tts.flatMap((tt) => defaultTimetableChoice(app.data, tt));
  const labelOf = (v) => v.label || (v.startsFromRemark ? `${fmtDate(v.startDate, false)} 起課表` : '課表');
  let out;
  const undo = applyUndoable((data) => { out = applyTimetableFiles(data, files, chosen, { semester, labelOf, replaceSameDate: app.ui.impTtReplace === 'replace' }); });
  const n = tts.filter((tt) => tt.classes.length).length;   // 教師個人課表、初中部的檔是略過，不算
  undo.label = `已匯入 ${n} 份課表`;
  app.ui.imp = {}; app.ui.impTtFroms = {};
  toast(`已匯入 ${n} 份課表：新增 ${out.versions ?? 0} 個版本${out.unchanged ? `（${out.unchanged} 班次已經匯入過，沒有重複新增）` : ''}${out.added ? `，新增檢核班級 ${out.added} 個` : ''}${out.replaced ? `；取代 ${out.replaced} 個舊版本` : ''}${out.freed ? `；解除待確認的調課 ${out.freed} 筆` : ''}${timeNoteTail()}`);
  continueImport(next);
}
/** 預覽中的名單：班名對應併完之後的樣子 */
const rosterNow = () => rosterAliases(app.data, app.ui.imp.roster, app.ui.impRosterRules ?? noChoices()).roster;
/** 指定或改回班名之後，那一班預設要勾 */
const chooseRosterClass = (key) => { if (key && app.ui.impRoster) app.ui.impRoster = [...new Set([...app.ui.impRoster, key])]; };

function applyRoster() {
  const { roster: file, next, readPicks } = app.ui.imp;
  const roster = rosterNow();
  const { groups } = rosterFileCandidates(app.data, roster);
  const keys = app.ui.impRoster ?? defaultRosterChoice(app.data, groups);
  let n = 0;
  const skipKeys = groups.map((g) => g.key).filter((k) => !keys.includes(k));
  const choices = app.ui.impRosterRules ?? noChoices();
  const undo = applyUndoable((data) => {
    rememberReadPicks(data, [{ fileName: file.fileName, headers: file.headers }], readPicks);
    rememberRosterPicks(data, file, choices);
    n = addRoster(data, groups, keys);
    applyVacantSeats(data, roster, skipKeys);
    logRosterUse(data, rosterRuleUse(data, file, choices, skipKeys));
  });
  undo.label = `名單加入 ${n} 位學生`;
  app.ui.imp = {};
  const { problems: bad, vacant } = rosterProblemsFor(roster, keys);
  (bad.length ? problem : toast)(`名單加入 ${n} 位學生${bad.length ? `；注意：有 ${bad.length} 列無法辨識、沒有匯入` : ''}${vacant.length ? `；${vacant.length} 個空號保留在名單上` : ''}`);
  continueImport(next);
}

function applyMoves() {
  const { mv, next } = app.ui.imp;
  markBeforeImport();
  let n;
  const undo = applyUndoable((data) => { n = applyMovesBatch(data, mv, app.ui.impMvConfirm ?? [], app.ui.impMvRestore ?? [], { dropMissing: !!app.ui.impMvDropMissing }); });
  undo.label = `已套用 ${n.applied} 筆調課${n.cleaned ? `，清掉先前記錯班或重複的 ${n.cleaned} 筆` : ''}${n.dropped ? `，刪除更正單上已沒有的 ${n.dropped} 筆` : ''}${n.skippedDeleted ? `，${n.skippedDeleted} 筆先前刪除過沒有加回` : ''}`;
  app.ui.imp = {};
  const leftover = [...new Set(mv.files.flatMap((f) => f.preview.sheets.map((s) => s.classKey)))].reduce((k, ck) => k + leftoverMovesOf(app.data, ck).length, 0);
  undo.notes = [
    ...(n.pending ? [{ tone: 'warn', text: `${n.pending} 筆待確認（確認前不套用）`, href: '#/moves', link: '看待確認' }] : []),
    ...(leftover ? [{ tone: 'warn', text: `${leftover} 節同節多課，可能是舊調課沒作廢`, href: '#/moves', link: '到調課單' }] : []),
  ];
  addBatchNote(undo, next);
  const skipped = [mv.failed.length ? `${mv.failed.length} 個檔案讀不了，沒有匯入。` : '', mv.unmatched.length ? `${mv.unmatched.length} 張調課單對不到課表，沒有套用。` : ''].join('');
  if (skipped) problem(skipped + `其他的已套用 ${n.applied} 筆調課。`);
  else toast(`已套用 ${n.applied} 筆調課`);
  continueImport(next);
}

function applyAttendance() {
  const { next, readPicks, att: { items, failed, roster } } = app.ui.imp;
  markBeforeImport();
  const live = items.filter((x) => !x.skip);
  const left = failed.length + items.length - live.length;
  let out;
  let joined = 0;
  // 勾了「同一人」或改過正確姓名的列
  const typedNames = app.ui.impAttDiffNames ?? {};
  const sameKeys = new Set(app.ui.impAttSame ?? []);
  const keep = live.flatMap((x) => x.summary.nameDiffers).filter((x) => sameKeys.has(x.fixKey) || (typedNames[x.fixKey]?.trim() && typedNames[x.fixKey].trim() !== x.roster));
  const undo = applyUndoable((data) => {
    joined = addRoster(data, roster?.groups, app.ui.impAttRoster ?? [], app.ui.impAttNames);
    rememberReadPicks(data, readFilesOf(live), readPicks);   // 先記，套用紀錄才算得到
    out = applyAttendanceBatch(data, rememberPicks(data, items, app.ui.impAttRules));
    for (const x of keep) confirmSameName(data, x, typedNames[x.fixKey]);
  });
  app.ui.imp = {}; app.ui.attSel = null;
  const kept = live.length === 1 ? live[0].summary.plan.reduce((n, p) => n + p.kept, 0) : 0;
  const cleared = live.reduce((n, x) => n + x.summary.plan.reduce((m, p) => m + p.cleared, 0), 0);
  const added = live.reduce((n, x) => n + x.summary.plan.reduce((m, p) => m + p.added, 0), 0);
  // 清掉的範圍外紀錄也算在取代、移除裡，訊息分開講才不會重複
  const inRange = out.replaced - cleared;
  const gone = out.removed - cleared;
  undo.label = `${live.length === 1 ? `已匯入缺曠，有紀錄 ${live[0].summary.matched} 人` : `已匯入 ${out.files} 個缺曠檔`}，新增 ${added} 筆${inRange ? `，同日期範圍的舊紀錄 ${inRange} 筆改用新檔${gone ? `（其中 ${gone} 筆新檔沒有、已移除）` : ''}` : ''}${kept ? `，之前的 ${kept} 筆保留` : ''}${cleared ? `，依勾選清掉範圍外舊紀錄 ${cleared} 筆` : ''}`;
  undo.notes = [
    ...(live.every((x) => x.analysis.verification.ok) ? [] : [{ tone: 'warn', text: '驗算不一致，相關學生標「待驗算」', href: '#/leave', link: '看是哪幾位' }]),
    ...(joined ? [{ tone: 'warn', text: `名單加入 ${joined} 人；全勤學生不在缺曠檔裡，要到第 1 步補齊`, href: '#/classes', link: '到第 1 步' }] : []),
  ];
  addBatchNote(undo, next);
  if (left) problem(`${left} 個檔案沒有匯入。其他的已匯入，新增 ${added} 筆。`);
  else toast(live.length === 1 ? '已匯入缺曠檔' : `已匯入 ${out.files} 個缺曠檔`);
  if (parseRoute().name !== 'leave') location.hash = '#/leave';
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
  window.zccBooted?.();
  watchForUpdate({ current: ENGINE_VERSION, box: document.getElementById('update-bar') });
})();

export { app, normalizeLeaveType };
