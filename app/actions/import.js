// 匯入（#324）：讀檔、開預覽、套用（名單、課表、調課單、缺曠、行事曆、備份、整個資料夾）
import { importError } from '../../src/import/common.js';
import { parserStamp, sha256Hex } from '../../src/import/rev.js';
import { importers } from '../../src/index.js';
import { unwrap } from '../storage.js';
import { normalizeData } from '../model.js';
import { applyTimetableImport, applyCalendarImport, calendarImportChanges, leftoverMovesOf, defaultTimetableChoice, timetablePublishDate, rememberedAccepts, calendarForSemester, applyTimetableFiles, loadData, fileDigest, periodTimesOf, periodTimeNote } from '../school.js';
import { fmtDate, resetUi } from '../ui.js';
import { suggestedKeys, cancelKeys } from '../views/mvreview.js';
import { expandArchives, isArchiveName } from '../../src/import/archive.js';
import { scanFolder, defaultFolderChoice, folderQueue } from '../folderimport.js';
import { timetableSkipReason, timetableMissList } from '../views/importview.js';
import { saveOriginal } from '../proofstore.js';
import { columnsState } from '../readcols.js';
import { confirmSameName, withFixes } from '../attendance.js';
import { noChoices, ruleChoices, rememberPicks, rosterAliases, rememberRosterPicks, noReadPicks, readOptions, rememberReadPicks, readFilesOf, rosterRuleUse } from '../rulepicks.js';
import { logRosterUse } from '../ruleuse.js';
import { MULTI_KINDS, KIND_NAME, readAttendance, prepareAttendance, applyAttendanceBatch, previewMoves, applyMovesBatch, kindsForDrop, readTimetable, readMoves, readRoster, planDrop, rosterCandidates, addRoster, applyVacantSeats, rosterFileCandidates, defaultRosterChoice, rosterProblemsFor, levelSnapshot, newlyFlagged, noChangeText } from '../importbatch.js';
import { render, otherTabNow, semesterOrNull, change, later, val, applyUndoable } from '../core.js';
import { toast, problem } from '../feedback.js';
import { modalDialog } from '../focus.js';
import { parseRoute } from '../route.js';
import { app } from '../state.js';
import { backupBeforeReplace, showMigration } from './workspace.js';

/** 匯入後可整批復原：按鈕寫清楚復原的是這次匯入（#488） */
const importUndoable = (fn) => Object.assign(applyUndoable(fn), { undoText: '復原這次匯入' });

/** 關閉匯入預覽對話框＝放棄（不改動資料） */
export function closeImport() {
  const next = app.ui.imp?.next;
  app.ui.imp = {}; app.ui.impTtClasses = null; app.ui.impTtFrom = ''; app.ui.impMvConfirm = []; app.ui.impMvCancel = []; app.ui.impMvRestore = []; app.ui.mvFilter = ''; app.ui.impIcsAccept = []; app.ui.impIcsDrop = [];
  // 前一種已套用、這一種取消：照樣列出新增的；結果放到前一種的復原列
  const note = finishImportBatch();
  if (note && app.ui.undo?.rev === app.rev) app.ui.undo.notes = [...(app.ui.undo.notes ?? []), note];
  if (next) { const names = []; for (let n = next; n; n = n.next) names.push(KIND_NAME[n.kind]); toast(`已取消；${names.join('、')}也沒有匯入`); }
  render();
}

/** 匯入的原始檔封存到資料夾（只有資料夾模式）；失敗不擋匯入 */
async function keepOriginal(kind, file) {
  if (app.mode !== 'folder' || otherTabNow()) return;
  try { await saveOriginal(app.store.dir, { kind, name: file.name, bytes: await file.arrayBuffer() }); } catch (err) { console.error(err); }
}

/** 這次用哪一版規則、讀的是哪個原始檔（#310） */
const stampOf = async (kind, file) => parserStamp(kind, await sha256Hex(await file.arrayBuffer()));

/** 解析一個檔；檔案已通過 checkFile。reading＝欄名與略過列的讀法（缺曠檔、名單） */
export async function parseImport(kind, file, reading = readOptions(app.data)) {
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
    if (file.archive) tt.archive = file.archive;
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
export function reprepareAttendance() {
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
  app.ui.impMvConfirm = []; app.ui.impMvCancel = []; app.ui.impMvRestore = [];
  await readImport(next.kind, next.files, next.next ?? null);
}

/** 套用完這一步：後面還有就接著讀，沒有就重畫 */
function continueImport(next) {
  if (next) nextImport(next).catch((err) => { console.error(err); problem(`發生錯誤：${importError(err).message}`); });
  render();
}

/** 讓畫面先更新，大檔要讀好幾秒 */
const paint = () => new Promise((ok) => setTimeout(ok));

/** 在匯入對話框顯示處理中（#480）；期間使用者關掉了回傳 false */
async function showBusy(mine, busy) {
  if (app.ui.imp !== mine) return false;
  mine.busy = busy;
  render();
  await paint();
  return app.ui.imp === mine;
}

/** 讀整個資料夾：逐檔分辨種類，列出來讓使用者勾 */
export async function readImportFolder(list) {
  if (!list.length) return;
  if (!app.data) { problem('請先建立或開啟資料，再匯入資料夾'); return; }
  const mine = { busy: { text: `正在分辨 ${list.length} 個檔案是哪一種…`, total: list.length } };
  app.ui.imp = mine;
  render();
  const folder = await scanFolder(list, {
    semester: semesterOrNull(),
    reading: readOptions(app.data),
    onProgress: async (done, total, path) => {
      if (app.ui.imp !== mine) return;
      mine.busy = { text: `正在分辨第 ${done}／${total} 個檔案：${path}`, done: done - 1, total };
      render();
      await paint();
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
export async function readImport(kind, files, next = null, zipNote = null, readPicks = noReadPicks(), keepUi = false) {
  if (!files.length) return;
  const mine = { error: null, next, kind, files, readPicks };   // 同時只開一個預覽對話框
  let need = null;   // 第一個欄名認不出來的檔（#319）
  app.ui.imp = mine;
  if (kind === 'ics') app.ui.gcal = null;   // 兩步驟視窗做完了（#486）
  const progress = !keepUi;   // 改讀法的重讀很快，不閃進度
  const read = [];
  const failed = [];
  // 調課單、課表可以直接選 .zip：解開取 Word／PDF，略過的檔與重複的檔在預覽裡說明
  if (ZIP_KINDS.has(kind) && files.some((f) => isArchiveName(f.name))) {
    if (progress && !(await showBusy(mine, { text: '正在解開壓縮檔…' }))) return;
    const ex = await expandArchives(files.map((file) => ({ file, path: file.name })));
    files = ex.list.map((x) => x.file);
    zipNote = mergeZipNote(zipNote, ex);
    if (!files.length) { Object.assign(mine, { error: ex.skipped.find((s) => isArchiveName(s.path))?.reason ?? '壓縮檔裡沒有 Word 或 PDF', zip: zipNote }); render(); return; }
  }
  if (zipNote) mine.zip = zipNote;
  mine.files = files;
  if (files.length > 1 && !MULTI_KINDS.has(kind)) mine.error = `${KIND_NAME[kind]}一次只能匯入一個檔案，這次選了 ${files.length} 個。`;
  else for (const [i, file] of files.entries()) {
    if (progress && !(await showBusy(mine, { text: `正在讀取第 ${i + 1}／${files.length} 個檔案：${file.name}`, done: i, total: files.length }))) return;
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
  if (progress && read.length && !(await showBusy(mine, { text: '讀完了，正在整理預覽…', done: files.length, total: files.length }))) return;
  if (app.ui.imp !== mine) return;   // 讀檔期間又選了別的檔，或已經換成別份資料
  delete mine.busy;
  if (need) {
    app.ui.imp = { columns: columnsState(kind, need.fileName, need), kind, files, next, zip: zipNote, readPicks };
    render();
    document.getElementById('imp-title')?.focus();
    return;
  }
  if (!read.length) { if (failed.length) Object.assign(mine, { error: failed[0].message, detail: failed[0].detail, failed }); }
  else try {
    if (kind === 'mv') { mine.reads = read; mine.failedReads = failed; app.ui.impMvPrev = []; mine.mv = previewMoves(app.data, read, failed, semesterOrNull()); app.ui.impMvConfirm = suggestedKeys(mine.mv); app.ui.impMvCancel = cancelKeys(mine.mv); app.ui.impMvRestore = []; app.ui.impMvDropMissing = false; app.ui.mvFilter = ''; }
    else if (kind === 'att') {
      if (!keepUi) { app.ui.impAttRules = noChoices(); app.ui.impAttConflict = false; app.ui.impAttRows = false; app.ui.impAttClear = false; app.ui.impAttFill = false; app.ui.impAttSeat = false; app.ui.impAttRoster = []; app.ui.impAttNames = {}; app.ui.impAttSame = []; app.ui.impAttDiffNames = {}; }
      const items = prepareAttendance(app.data, read.map((x) => withFixes(x, ruleChoices(app.data, x.analysis, noChoices()))));
      mine.att = { items, failed, roster: rosterCandidates(app.data, items) };
      if (keepUi) reprepareAttendance();
    }
    else if (kind === 'tt' && read.length > 1) { mine.tts = read; mine.ttFailed = failed; app.ui.impTtMissOk = false; app.ui.impTtClasses = null; app.ui.impTtReplace = ''; app.ui.impTtFroms = {}; app.ui.impDiffOpen = {}; }
    else mine[kind] = read[0];
    if (kind === 'roster' && !keepUi) { app.ui.impRoster = null; app.ui.impRosterRules = noChoices(); }
    if (kind === 'ics') { app.ui.impIcsAccept = rememberedAccepts(app.data, mine.ics); app.ui.impIcsDrop = []; app.ui.impIcsAllRemoved = false; app.ui.impIcsAllHeld = false; }
    if (kind === 'tt' && mine.tt) { mine.ttFailed = failed; app.ui.impTtMissOk = false; app.ui.impTtClasses = null; app.ui.impTtReplace = ''; app.ui.impTtFrom = ''; app.ui.impDiffOpen = {}; if (!read[0].classes.length) mine.error = timetableSkipReason(read[0]) === '教師個人課表，不是班級課表' ? '這個檔案是教師個人課表，不是班級課表。請改選各班的班級課表。' : read[0].skipped?.some((x) => x.reason.startsWith('課表沒有')) ? `${read[0].skipped.filter((x) => x.reason.startsWith('課表沒有')).map((x) => `${x.className}：${x.reason}`).join('；')}。請用完整的課表。` : '這個檔案裡找不到高中部的課表。'; }
  } catch (err) {
    console.error(err);
    const why = importError(err);
    app.ui.imp = { error: `無法預覽：${why.message}`, detail: why.detail, next, kind };
  }
  render();
  document.getElementById('imp-title')?.focus();
}

/** 欄名或略過列的讀法改了：同一批檔案重讀一次，其他勾選留著 */
export function rereadImport() {
  const { kind, files, next, zip, readPicks } = app.ui.imp;
  return readImport(kind, files, next, zip ?? null, readPicks, true);
}

/** 改這次的讀法，缺曠檔就地重算、名單重讀檔案 */
export function changeReading(change) {
  const imp = app.ui.imp;
  imp.readPicks = change(imp.readPicks ?? noReadPicks());
  if (imp.att) { later(reprepareAttendance); render(); return; }
  rereadImport().catch((err) => { console.error(err); problem(`發生錯誤：${importError(err).message}`); });
}

/** 把檔案拖進視窗：分辨種類後走同一個預覽對話框 */
export async function dropImport(files) {
  if (!app.data) { problem('請先建立或開啟資料，再把檔案拖進來匯入'); return; }
  if (modalDialog() && !app.ui.gcal) { problem('請先關閉目前的視窗，再把檔案拖進來'); return; }
  app.ui.gcal = null;
  let zipNote = null;
  const mine = {};
  app.ui.imp = mine;
  if (!(await showBusy(mine, { text: `正在分辨 ${files.length} 個檔案是哪一種…` }))) return;
  if (files.some((f) => isArchiveName(f.name))) {
    const ex = await expandArchives(files.map((file) => ({ file, path: file.name })));
    zipNote = mergeZipNote(null, ex);
    files = ex.list.map((x) => x.file);
    if (!files.length) { app.ui.imp = { error: ex.skipped[0]?.reason ?? '壓縮檔裡沒有 Word 或 PDF', zip: zipNote }; render(); return; }
  }
  const list = await kindsForDrop(files, readOptions(app.data));
  if (app.ui.imp !== mine) return;   // 分辨期間關掉了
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

/** 可以直接選 .zip 的種類 */
const ZIP_KINDS = new Set(['mv', 'tt']);

/** 預覽上方的說明：解開幾個壓縮檔、略過哪些檔、哪些內容重複只算一次 */
function mergeZipNote(prev, ex) {
  const n = prev ?? { archives: 0, skipped: [], duplicates: [] };
  return { archives: n.archives + ex.archives, skipped: [...n.skipped, ...ex.skipped], duplicates: [...n.duplicates, ...ex.duplicates] };
}

/** 對話框裡改了學期起訖：用新的起訖重新判讀整份行事曆，標記才會是新學期的。有改變回傳 true */
export function syncIcsSemester() {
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
  importUndoable((data) => { applyCalendarImport(data, cal, { acceptedSources, startDate, endDate, fileName: cal.fileName ?? '', dropMovedActual: app.ui.impIcsDrop ?? [] }); }).label = '已套用行事曆';
  app.ui.imp = {};
  toast(`已套用行事曆（全校一份，依年級、班級套到各班）${removed.length ? `；移除原有標記 ${removed.length} 筆` : ''}${timeNoteTail()}`);
  continueImport(next);
}

/** 生效日要落在學期內（學期還沒設定時只擋明顯打錯的年份），否則當作沒填 */
export function validFrom(from) {
  if (!from) return '';
  const sem = semesterOrNull();
  return (sem ? from >= sem.startDate && from <= sem.endDate : from >= '2000-01-01') ? from : '';
}

/** 預覽裡填的生效日。換了日期，取代／保留要重新選。有改變回傳 true */
export function syncTtFrom() {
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
  const { tt, ttFailed, next } = app.ui.imp;
  // 有整張課表漏匯、還沒勾選確認就不套用（按鈕停用之外再擋一次：發布日欄位會把停用的按鈕打開）
  if (timetableMissList([tt], ttFailed).length && !app.ui.impTtMissOk) { render(); return; }
  const chosen = app.ui.impTtClasses ?? defaultTimetableChoice(app.data, tt);
  const labelOf = (v) => v.label || (v.startsFromRemark ? `${fmtDate(v.startDate, false)} 起課表` : '課表');
  let out;
  const undo = importUndoable((data) => { out = applyTimetableImport(data, tt, chosen, { semester: semesterOrNull(), labelOf, replaceSameDate: app.ui.impTtReplace === 'replace', from: validFrom(app.ui.impTtFrom) }); });
  undo.label = `已匯入課表：新增 ${out.versions} 個版本`;
  app.ui.imp = {}; app.ui.impTtFrom = '';
  toast(`課表已匯入：讀到 ${out.stored} 班、新增 ${out.versions} 個版本${out.unchanged ? `（${out.unchanged} 班已經匯入過，沒有重複新增）` : ''}${out.added ? `，新增檢核班級 ${out.added} 個` : ''}${out.replaced ? `；${out.replaced} 班的舊版本已取代` : ''}${out.moved ? `；${out.moved} 班原有版本的日期改到較晚` : ''}${out.freed ? `；解除待確認的調課 ${out.freed} 筆` : ''}${timeNoteTail()}`);
  continueImport(next);
}

/** 多份課表一次套用：生效日照清單上的值 */
function applyTimetableList() {
  const { tts, ttFailed, next } = app.ui.imp;
  if (timetableMissList(tts, ttFailed).length && !app.ui.impTtMissOk) { render(); return; }
  const semester = semesterOrNull();
  const typed = app.ui.impTtFroms ?? {};
  const files = tts.map((tt, i) => ({ tt, from: validFrom(typed[i]) }));
  const chosen = app.ui.impTtClasses ?? tts.flatMap((tt) => defaultTimetableChoice(app.data, tt));
  const labelOf = (v) => v.label || (v.startsFromRemark ? `${fmtDate(v.startDate, false)} 起課表` : '課表');
  let out;
  const undo = importUndoable((data) => { out = applyTimetableFiles(data, files, chosen, { semester, labelOf, replaceSameDate: app.ui.impTtReplace === 'replace' }); });
  const n = tts.filter((tt) => tt.classes.length).length;   // 教師個人課表、初中部的檔是略過，不算
  undo.label = `已匯入 ${n} 份課表`;
  app.ui.imp = {}; app.ui.impTtFroms = {};
  toast(`已匯入 ${n} 份課表：新增 ${out.versions ?? 0} 個版本${out.unchanged ? `（${out.unchanged} 班次已經匯入過，沒有重複新增）` : ''}${out.added ? `，新增檢核班級 ${out.added} 個` : ''}${out.replaced ? `；取代 ${out.replaced} 個舊版本` : ''}${out.freed ? `；解除待確認的調課 ${out.freed} 筆` : ''}${timeNoteTail()}`);
  continueImport(next);
}

/** 預覽中的名單：班名對應併完之後的樣子 */
export const rosterNow = () => rosterAliases(app.data, app.ui.imp.roster, app.ui.impRosterRules ?? noChoices()).roster;

/** 指定或改回班名之後，那一班預設要勾 */
export const chooseRosterClass = (key) => { if (key && app.ui.impRoster) app.ui.impRoster = [...new Set([...app.ui.impRoster, key])]; };

function applyRoster() {
  const { roster: file, next, readPicks } = app.ui.imp;
  const roster = rosterNow();
  const { groups } = rosterFileCandidates(app.data, roster);
  const keys = app.ui.impRoster ?? defaultRosterChoice(app.data, groups);
  let n = 0;
  const skipKeys = groups.map((g) => g.key).filter((k) => !keys.includes(k));
  const choices = app.ui.impRosterRules ?? noChoices();
  const undo = importUndoable((data) => {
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
  const undo = importUndoable((data) => { n = applyMovesBatch(data, mv, app.ui.impMvConfirm ?? [], app.ui.impMvRestore ?? [], { dropMissing: !!app.ui.impMvDropMissing, cancelledKeys: app.ui.impMvCancel ?? cancelKeys(mv) }); });
  const done = [`照單調課 ${n.applied} 筆`, n.cancelled ? `取消 ${n.cancelled} 筆` : '', n.pending ? `待確認 ${n.pending} 筆` : ''].filter(Boolean).join('、');
  undo.label = `調課單已匯入：${done}${n.cleaned ? `，清掉先前記錯班或重複的 ${n.cleaned} 筆` : ''}${n.dropped ? `，刪除更正單上已沒有的 ${n.dropped} 筆` : ''}${n.skippedDeleted ? `，${n.skippedDeleted} 筆先前刪除過沒有加回` : ''}${n.freed ? `，先前待確認的 ${n.freed} 筆這次核對相符，已照單調課` : ''}`;
  app.ui.imp = {};
  const leftover = [...new Set(mv.files.flatMap((f) => f.preview.sheets.map((s) => s.classKey)))].reduce((k, ck) => k + leftoverMovesOf(app.data, ck).length, 0);
  undo.notes = [
    ...(n.pending ? [{ tone: 'warn', text: `${n.pending} 筆待確認（決定前先照原課表算）`, href: '#/moves', link: '看待確認' }] : []),
    ...(leftover ? [{ tone: 'warn', text: `${leftover} 節同節多課，可能是舊調課沒作廢`, href: '#/moves', link: '到調課單' }] : []),
  ];
  addBatchNote(undo, next);
  const skipped = [mv.failed.length ? `${mv.failed.length} 個檔案讀不了，沒有匯入。` : '', mv.unmatched.length ? `${mv.unmatched.length} 張調課單對不到課表，沒有套用。` : ''].join('');
  if (skipped) problem(skipped + `其他的已匯入：${done}。`);
  else toast(`調課單已匯入：${done}`);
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
  const undo = importUndoable((data) => {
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

export const importClick = {
  'att-apply': () => { applyAttendance(); },
  // 匯入
  'import-clear': () => { closeImport(); },
  'import-backdrop': ({ t, e }) => { if (e.target === t) closeImport(); },
  'ics-apply': () => { applyIcs(); },
  'tt-apply': () => { applyTimetable(); },
  'tt-apply-many': () => { applyTimetableList(); },
  'mv-apply': () => { applyMoves(); },
  'roster-apply': () => { applyRoster(); },
  'folder-start': async () => { await startFolder(); },
  'changes-overview': () => { closeImport(); app.ui.cross = true; app.ui.range = null; location.hash = '#/overview'; render(); },
  'import-next': async () => { if (app.ui.imp.next) await nextImport(app.ui.imp.next); },
  'backup-apply': async () => {
    const b = app.ui.imp.backup;
    const restored = loadData(b.data);   // 先確認讀得進來，再備份、清畫面
    if (!(await backupBeforeReplace())) return;
    app.ui = resetUi(app.ui);   // 換整份資料：清掉舊資料的預覽、表單、草稿與日期
    change(() => { app.data = restored; }, { rerender: location.hash === '#/overview' });
    location.hash = '#/overview'; toast('已還原備份'); showMigration(restored);
  },
};

export const importChange = {
  'import-file': async ({ t, d }) => { const files = [...(t.files ?? [])]; t.value = ''; await readImport(d.kind, files); },
  'import-folder': async ({ t }) => {
    const files = [...(t.files ?? [])]; t.value = ''; await readImportFolder(files.map((file) => ({ file, path: file.webkitRelativePath || file.name })));
  },
};
