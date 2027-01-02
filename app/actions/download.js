// 下載報表的動作（#324）：預警單、缺課明細表、總表、自訂下載視窗
import { MODE_LABELS } from '../../src/constants.js';
import { homeroomOf } from '../homeroom.js';
import { compute, computeAll, canCompute, classView, formalResult, subjectOrder, timetableOf } from '../model.js';
import { todayIso, officialOf, reportModeOf, saveFocus, findFocus } from '../ui.js';
import { issuesFor, issueState, GROUPS } from '../issues.js';
import { rangeClasses, rangeName } from '../views/rangecard.js';
import { hasAbsenceData } from '../flow.js';
import { staleNote } from '../views/originals.js';
import { staleReason } from '../originals.js';
import { subjectReport, bundleReportsSteps, bundleSchoolSteps, summaryReport, reportItems, schoolSummaryModel, schoolSummaryDocx, schoolPrintPage, printPages, printSchoolSummary, reportDatesText } from '../report.js';
import { formatShortDate } from '../../src/report/model.js';
import { customSections, pickedSections, pickedSubjects } from '../views/reportpick.js';
import { overturnedSubjects } from '../decisionlist.js';
import { REPORT_SECTIONS, downloadFile, buildWarningSlip, renderWarningDocx, renderWarningXlsx, MIME, fileNamePart, createZip, renderTodoXlsx, renderTodoDocx } from '../../src/report/index.js';
import { renderReviewXlsx, reviewRows } from '../reminders.js';
import { fullDiff } from '../views/roll.js';
import { seatName } from '../views/overview.js';
import { diffCsv } from '../roll.js';
import { decisionCsv, decisionRows } from '../decisionlist.js';
import { reviewForExport } from '../views/reminders.js';
import { itemKeys } from '../../src/report/items.js';
import { downloadDialog } from '../views/downloaddlg.js';
import { REPORT_KINDS, FORMATS, mergedPrint, splitPrints, downloadPrefs, savePrefs, dialogRoster, onlyStudent, subjectStats, planDownload, planSummary, buildDownloadSteps, quickKeys, zipNameOf, studentKey } from '../download.js';
import { render, cls, readOnlyNow, change, debounce } from '../core.js';
import { toast, problem } from '../feedback.js';
import { captureFocus, restoreFocus } from '../focus.js';
import { syncPickAll } from '../pickboxes.js';
import { runBusy } from '../busy.js';
import { gradeOfClass } from '../dashboard.js';
import { app, root, painting } from '../state.js';
import { keepProof, pairsOf, keepSchoolProof, keepPlanProof } from './evidence.js';
import { confirmMoves } from './moves.js';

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
function* slipSteps(cls, studentIds, mode) {
  const files = [];
  for (const [i, id] of studentIds.entries()) {
    yield { text: `正在產生第 ${i + 1}／${studentIds.length} 份預警單`, done: i, total: studentIds.length };
    const f = slipFile(cls, id, 'docx', mode);
    if (f) files.push(f);
  }
  return files;
}

async function downloadSlips(cls, studentIds, mode) {
  const files = await runBusy(root, slipSteps(cls, studentIds, mode));
  if (!files) return;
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
    generatedAt: todayIso(), semester: app.data.semester, overturned: overturnedSubjects(app.data, cls.id),
    dataDates: reportDatesText(app.data, formatShortDate), schoolNote: app.data.settings.warningNote,
  });
  const bytes = kind === 'docx' ? renderWarningDocx(model) : renderWarningXlsx(model);
  const clean = fileNamePart;
  return { bytes, mime: MIME[kind], fileName: `缺曠預警單_${clean(cls.name)}_${clean(model.student.seat)}_${clean(model.student.name)}_${todayIso().replace(/-/g, '')}.${kind}` };
}

/** 正式文件：有舊版規則讀的資料時不能下載（#310） */
export const FORMAL_DOCS = new Set(['slip-dl', 'slip-all', 'slip-school', 'report', 'report-bundle', 'report-summary', 'summary-school', 'school-summary', 'pick-download', 'dl-go']);

export function blockedByStale(action) {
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
export function pickChoices() {
  const p = app.ui.pick;
  if (!p || p.scope === 'subject' || !app.data) return [];
  const result = compute(app.data, cls(), app.rev);
  if (!result || result.error) return [];
  return reportItems(result, { mode: reportModeOf(app), variant: app.ui.variant, scope: p.scope, studentId: p.student }).map((x) => x.subject);
}

async function downloadBundle(c, result, scope, studentId, kinds, sections, subjects) {
  const mode = reportModeOf(app);
  const all = reportItems(result, { mode, variant: app.ui.variant, scope, studentId });
  const items = subjects ? all.filter((x) => subjects.includes(x.subject)) : all;
  const partial = items.length < all.length;
  if (!items.length) { problem('沒有需要產生報告的科目'); return false; }
  const name = scope === 'student' || scope === 'student-flagged' ? `缺課明細表_${result.students.find((s) => s.student.id === studentId)?.student.name ?? ''}` : '缺課明細表_已達';
  const label = `${name}${mode === officialOf(app.data) ? '' : '_參考試算'}${sections ? '_選擇版' : ''}`;
  const out = await runBusy(root, bundleReportsSteps(app.data, c, result, items, kinds, label, sections, new Date(), { mode, summaries: !partial }));   // 只挑幾科時不附總表（總表會列出全部科目）
  if (!out) return false;
  if (out.count) { downloadFile(out.file); keepProof('缺課明細表', 'evidence', [{ classId: c.id, pairs: pairsOf(items) }], { mode }); }
  const what = kinds.map((k) => (k === 'docx' ? 'Word' : 'Excel')).join('＋');
  const extra = out.summaryCount ? `，另附總表 ${out.summaryCount} 人` : '';
  (out.failed.length ? problem : toast)(out.failed.length ? `已打包 ${out.count} 份${extra}；${out.failed.length} 份自我核對不一致未輸出：${out.failed.map((f) => f.subject).join('、')}` : `已打包 ${out.count} 份${extra}（${what}${sections ? '，選擇版' : ''}，依「${MODE_LABELS[mode]}」）`);
  return out.count > 0;
}

/** 第 1 項：全校（或年級）整批缺課明細表，每班一個資料夾 */
/** 全校預警單（設計稿 P02）：預警單以班為單位，依班分開，每班一個資料夾 */
function* schoolSlipSteps(members, keys, mode) {
  const folders = new Map();
  const scopes = new Map();
  for (const [i, key] of keys.entries()) {
    yield { text: `正在產生第 ${i + 1}／${keys.length} 份預警單`, done: i, total: keys.length };
    const [classId, studentId] = key.split(':');
    const k = members.find((x) => x.id === classId);
    if (!k) continue;
    const f = slipFile(k, studentId, 'docx', mode);
    if (!f) continue;
    scopes.set(classId, [...(scopes.get(classId) ?? []), studentId]);
    if (!folders.has(k.name)) folders.set(k.name, []);
    folders.get(k.name).push(f);
  }
  return { folders, scopes };
}

async function downloadSchoolSlips(keys, mode) {
  const members = rangeClasses(app.data, app.ui.range);
  const got = await runBusy(root, schoolSlipSteps(members, keys, mode));
  if (!got) return;
  const { folders, scopes } = got;
  const files = [...folders].flatMap(([name, list]) => list.map((f) => ({ name: `${fileNamePart(name)}/${f.fileName}`, data: f.bytes })));
  if (!files.length) { problem('沒有要預警的學生'); return; }
  downloadFile({ bytes: createZip(files), mime: 'application/zip', fileName: `缺曠預警單_${fileNamePart(rangeName(app.data, app.ui))}_${todayIso().replace(/-/g, '')}.zip` });
  keepProof('預警單', 'slip', [...scopes].map(([classId, students]) => ({ classId, students })), { mode: mode || reportModeOf(app) });
  toast(`已打包 ${folders.size} 班 ${files.length} 份預警單，每班一個資料夾`);
}

/** 全校的班級總表（設計稿 P02）：每班一份 Word＋Excel，依班分開 */
function* schoolSummarySteps(members, mode) {
  const files = [];
  const failed = [];
  const done = [];
  for (const [i, k] of members.entries()) {
    yield { text: `正在產生第 ${i + 1}／${members.length} 班的班級總表`, done: i, total: members.length };
    if (!hasAbsenceData(app.data, [k])) continue;   // 沒有缺曠紀錄的班不出總表（按鈕旁已寫明）
    const result = compute(app.data, k, app.rev);
    if (!result || result.error) { failed.push(k.name); continue; }
    try {
      const out = summaryReport(app.data, k, result, undefined, { mode });
      for (const kind of ['docx', 'xlsx']) files.push({ name: `${fileNamePart(k.name)}/${out[kind].fileName}`, data: out[kind].bytes });
      done.push({ classId: k.id });
    } catch (err) { failed.push(`${k.name}（${err.message}）`); }
  }
  return { files, failed, done };
}

async function downloadSchoolSummaries() {
  const mode = reportModeOf(app);
  const members = rangeClasses(app.data, app.ui.range).filter((x) => canCompute(app.data, x));
  const got = await runBusy(root, schoolSummarySteps(members, mode));
  if (!got) return;
  const { files, failed, done } = got;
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

const REPORT_ORDER = REPORT_KINDS.map(([k]) => k);

const FORMAT_ORDER = FORMATS.map(([k]) => k);

/** 視窗的範圍：全校（或年級）、這一班、這位學生（只列這位學生的班） */
function dlParts(dl) {
  const classes = dl.scope === 'school' ? rangeClasses(app.data, app.ui.range) : [app.data.classes.find((x) => x.id === dl.cls) ?? cls()].filter(Boolean);
  return classes.filter((k) => canCompute(app.data, k)).map((k) => ({ cls: k, result: formalResult(app.data, k, compute(app.data, k, app.rev)) }));
}

let dlCache = null;

/** 下載視窗勾的其他清單（#524）：和各自頁面下載的同一份內容；沒有內容的不產生，回傳 [{ name, data, format }] */
function extraFiles(m) {
  const day = todayIso().replace(/-/g, '');
  const text = (s) => new TextEncoder().encode(s);
  const make = {
    review: () => {
      const students = m.roster.flatMap((g) => g.result.students.map((s) => ({ ...s, className: g.cls.name })));
      const rows = reviewRows(students, { variant: m.variant, mode: m.mode }).map((r) => ({ ...r, className: r.st.className, name: seatName(r.st.student) }));
      return rows.length ? { name: `複核清單_${fileNamePart(m.scopeName)}_${day}.xlsx`, data: renderReviewXlsx({ title: '複核清單（差幾節就翻盤）', sub: `${m.scopeName}　｜　製表 ${todayIso()}　｜　共 ${rows.length} 筆`, rows }), format: 'xlsx' } : null;
    },
    decisions: () => {
      const rows = decisionRows(app.data);
      return rows.length ? { name: `人工決定清單_${day}.csv`, data: text(decisionCsv(rows)), format: 'csv' } : null;
    },
    rolldiff: () => {
      const rows = m.roster.flatMap((g) => fullDiff(app, g.cls, g.result));
      return rows.length ? { name: `補登差異清單_${fileNamePart(m.scopeName)}_${day}.csv`, data: text(diffCsv(rows)), format: 'csv' } : null;
    },
  };
  const out = [];
  const empty = [];
  for (const [k, name] of m.plan.extras) { const f = make[k](); if (f) out.push(f); else empty.push(name); }
  if (empty.length) toast(`${empty.join('、')}目前沒有內容，沒有產生`);
  return out;
}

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
    const roster = dialogRoster(dlParts(dl), mode, variant).map((g) => ({ ...g, grade: gradeOfClass(app.data, g.cls) }));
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

export function dlView() {
  if (!app.ui.dl) return '';
  return downloadDialog(app.ui.dl, dlModel());
}

/** 只重畫下載視窗：全校名單很長，整頁重畫一次要一兩秒，勾一個學生不該等那麼久 */
export function renderDl() {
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
  }
  if (m.trial && !dl.prefs.reports.some((k) => k !== 'evidence')) dl.prefs.reports = ['slip'];
  renderDl();
  document.getElementById('dl-title')?.focus();
}

export function closeDl() { app.ui.dl = null; dlCache = null; renderDl(); }

/** 快速複選（#502）：按一顆就照兩排目前按下的重新勾選；「全部」與各年級互斥 */
function dlQuick(row, value) {
  const dl = app.ui.dl;
  const on = new Set(dl.quick?.[row] ?? []);
  if (on.has(value)) on.delete(value);
  else {
    if (row === 'range') { if (value === 'all') on.clear(); else on.delete('all'); }
    on.add(value);
  }
  dl.quick = { range: [], status: [], ...dl.quick, [row]: [...on] };
  dl.selected = quickKeys(dlModel().roster, dl.quick.range, dl.quick.status);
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
async function dlDownload(t) {
  const m = dlModel();
  if (!m?.plan.files.length && !m?.plan.extras.length) return;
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
  let extras;
  try { extras = extraFiles(m); } catch (err) { console.error(err); problem(`其他清單沒有產生：${err.message}`); return; }
  const out = await runBusy(root, buildDownloadSteps(app.data, m.plan, { mode: m.mode, variant: m.variant, today: todayIso(), zipName, school, todo, extras }));
  if (!out || !app.ui.dl) return;
  const jobs = [];
  try { jobs.push(...(app.ui.dl.prefs.pdfSplit === false ? [mergedPrint(out.prints, zipName)].filter(Boolean) : splitPrints(out.prints, zipName))); } catch (err) { out.failed.push({ name: 'PDF', message: err.message }); }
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

function downloadReviewList() {
  const list = reviewForExport();
  if (!list?.rows.length) { toast('目前沒有需要複核的學生'); return; }
  const title = '複核清單（差幾節就翻盤）';
  downloadFile({ bytes: renderReviewXlsx({ title, sub: `${list.scopeName}　｜　製表 ${todayIso()}　｜　共 ${list.rows.length} 筆`, rows: list.rows }), mime: MIME.xlsx, fileName: `複核清單_${fileNamePart(list.scopeName)}_${todayIso().replace(/-/g, '')}.xlsx` });
  toast(`已產生複核清單（${list.rows.length} 筆）`);
}

async function downloadSchoolBundle() {
  const mode = reportModeOf(app);
  const members = rangeClasses(app.data, app.ui.range).filter((x) => canCompute(app.data, x));
  const parts = members.map((cls) => { const result = formalResult(app.data, cls, compute(app.data, cls, app.rev)); return { cls, result, items: result.error ? [] : reportItems(result, { mode, variant: app.ui.variant, scope: 'flagged' }) }; });
  if (!parts.some((p) => p.items.length)) { problem('沒有需要產生報告的科目'); return; }
  const label = `缺課明細表_已達${mode === officialOf(app.data) ? '' : '_參考試算'}`;
  const out = await runBusy(root, bundleSchoolSteps(app.data, parts, ['docx', 'xlsx'], label, rangeName(app.data, app.ui), undefined, new Date(), { mode, summaries: true }));
  if (!out) return;
  if (out.count) { downloadFile(out.file); keepProof('缺課明細表', 'evidence', parts.filter((p) => p.items.length).map((p) => ({ classId: p.cls.id, pairs: pairsOf(p.items) })), { mode }); }
  const extra = out.summaryCount ? `，另附總表 ${out.summaryCount} 人` : '';
  (out.failed.length ? problem : toast)(out.failed.length ? `已打包 ${out.classCount} 班 ${out.count} 份${extra}；${out.failed.length} 份自我核對不一致未輸出` : `已打包 ${out.classCount} 班 ${out.count} 份${extra}，每班一個資料夾`);
}

export const downloadClick = {
  'open-ask-yes': ({ e }) => { answerOpen(e); },
  'open-ask-no': () => { app.ui.openAsk = null; render(); },
  'open-ask-list': () => { app.ui.openAsk = null; app.ui.todoSide = true; render(); document.getElementById('todo-side-title')?.focus(); },
  'export-jump': () => {
    document.querySelector('.export-card')?.scrollIntoView({ block: 'start' }); window.scrollBy(0, -90); document.querySelector('.export-card button:not([disabled])')?.focus({ preventScroll: true });
  },
  // 學生缺曠預警單
  'slip-dl': ({ d, c }) => { downloadSlip(app.data.classes.find((x) => x.id === d.cls) ?? c, d.student, d.kind, d.mode); },
  // 缺課明細表
  'report': ({ t, d, c }) => {
    if (!officialOnly() || !confirmMoves(t) || !confirmOpen(t)) return;
    const result = compute(app.data, c, app.rev);
    try {
      const out = subjectReport(app.data, c, result, d.student, d.subject, undefined, { mode: reportModeOf(app) });
      downloadFile(out[d.kind]);
      keepProof('缺課明細表', 'evidence', [{ classId: c.id, pairs: [[d.student, d.subject]] }], { mode: reportModeOf(app) });
      toast(`已產生 ${out[d.kind].fileName}（自我核對 ${out.model.checks.length} 項皆一致）`);
    } catch (err) { problem(err.message); }
  },
  'report-bundle': ({ t, d, c }) => {
    if (!officialOnly() || !confirmMoves(t) || !confirmOpen(t)) return;
    if (d.scope === 'school') { downloadSchoolBundle(); return; }
    const result = compute(app.data, c, app.rev);
    downloadBundle(c, result, d.scope, d.student, ['docx', 'xlsx'], undefined);
  },
  // 缺課達 1/3 總表（每生或全班）
  'report-summary': ({ t, d, c }) => {
    if (!confirmMoves(t) || !confirmOpen(t)) return;
    const result = compute(app.data, c, app.rev);
    try {
      const out = summaryReport(app.data, c, result, d.scope === 'student' ? d.student : undefined, { mode: reportModeOf(app) });
      downloadFile(out[d.kind]);
      keepProof('各科總表', 'summary', [{ classId: c.id, ...(d.scope === 'student' ? { students: [d.student] } : {}) }], { mode: reportModeOf(app) });
      toast(`已產生 ${out[d.kind].fileName}（${out.model.rows.length} 人次）`);
    } catch (err) { problem(err.message); }
  },
  // 自訂下載（清單第 22 項）
  'dl-open-dialog': ({ d }) => {
    openDl(d.scope, d.cls, d.student); if (d.report) { app.ui.dl.prefs = { ...app.ui.dl.prefs, reports: [d.report] }; renderDl(); } return;   // 首頁常用下載：只這次預選，不改記住的勾選
  },
  'dl-backdrop': ({ t, e }) => { if (e.target === t) closeDl(); },
  'dl-close': () => { closeDl(); },
  'dl-quick': ({ d }) => { dlQuick(d.row, d.key); },
  'dl-clear': () => { app.ui.dl.quick = null; app.ui.dl.selected = []; renderDl(); },
  'dl-open': ({ d }) => { const open = new Set(app.ui.dl.open ?? []); if (open.has(d.cls)) open.delete(d.cls); else open.add(d.cls); app.ui.dl.open = [...open]; renderDl(); },
  'dl-others': () => { app.ui.dl.others = true; renderDl(); },
  'dl-moresubj': () => { app.ui.dl.moreSubj = true; renderDl(); },
  'dl-sall': ({ d }) => { dlPrefs((p, m) => { p.subjects = d.value ? m.stats.map((x) => x.subject) : []; }); },
  'dl-go': ({ t }) => { dlDownload(t); },
  'dl-itembox': ({ d, e }) => {
    e.preventDefault();   // 開合自己記，重畫後才照舊
    const open = new Set(app.ui.dl.openItems ?? [REPORT_ORDER.find((k) => dlModel().prefs.reports.includes(k))]);
    if (open.has(d.kind)) open.delete(d.kind); else open.add(d.kind);
    app.ui.dl.openItems = [...open]; renderDl();
  },
  'dl-items': ({ d }) => { dlPrefs((p) => { p.omit = { ...p.omit, [d.kind]: d.value ? [] : itemKeys(d.kind) }; }); },
  // 缺課明細表：選擇項目面板
  'pick-open': ({ d }) => {
    app.ui.pick = { scope: d.scope, student: d.student ?? '', subject: d.subject ?? '' };
    if (!app.ui.pickModeSet) { app.ui.pickMode = Array.isArray(app.data.settings.reportSections) ? 'custom' : 'full'; }
    render(); document.getElementById('pick-title')?.focus();
  },
  'pick-close': () => { app.ui.pick = null; render(); },
  'pick-subj-all': ({ d }) => { if (app.ui.pick) { app.ui.pick.off = d.value ? [] : pickChoices(); render(); } },
  'pick-mode': ({ d }) => { app.ui.pickMode = d.value; app.ui.pickModeSet = true; render(); },
  'pick-all': ({ d }) => { change((data) => { data.settings.reportSections = d.value === '1' ? REPORT_SECTIONS.map((x) => x.key) : []; }); },
  'pick-download': async ({ t, c }) => {
    if (!officialOnly() || !confirmMoves(t) || !confirmOpen(t)) return;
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
      } catch (err) { problem(err.message); return; }
    } else if (!(await downloadBundle(c, result, p.scope, p.student, kinds, sections, pickedSubjects(p, pickChoices())))) return;
    app.ui.pick = null; render();
  },
  'slip-all': ({ d, c }) => { downloadSlips(c, d.students.split(','), d.mode); },
  'slip-school': ({ d }) => { downloadSchoolSlips(d.students.split(',').filter(Boolean), d.mode); },
  'summary-school': ({ t }) => { if (confirmMoves(t) && confirmOpen(t)) downloadSchoolSummaries(); },
  'school-summary': ({ t, d }) => { if (confirmMoves(t) && confirmOpen(t)) downloadSchoolSummary(d.kind); },
  'todo-export': () => { downloadTodoList(); },
  'review-export': () => { downloadReviewList(); },
};

const dlStChange = ({ t, d, a }) => {
  const m = dlModel();
  const keys = a === 'dl-st' ? [d.key] : (m.roster.find((g) => g.cls.id === d.cls)?.students ?? []).map((x) => x.key);
  const sel = new Set(app.ui.dl.selected);
  for (const k of keys) { if (t.checked) sel.add(k); else sel.delete(k); }
  app.ui.dl.selected = [...sel]; app.ui.dl.quick = null; renderDl();   // 手動改過，快速鈕不再代表目前的勾選
};

const dlRepChange = ({ t, d, a }) => {
  dlPrefs((p) => {
    const field = { 'dl-rep': 'reports', 'dl-fmt': 'formats', 'dl-subj': 'subjects' }[a];
    const set = new Set(p[field]); const k = a === 'dl-subj' ? d.subj : d.key;
    if (t.checked) set.add(k); else set.delete(k);
    p[field] = a === 'dl-subj' ? [...set] : ({ reports: REPORT_ORDER, formats: FORMAT_ORDER })[field].filter((x) => set.has(x));
  });
};

export const downloadChange = {
  'dl-st': dlStChange,
  'dl-cls': dlStChange,
  'dl-rep': dlRepChange,
  'dl-fmt': dlRepChange,
  'dl-subj': dlRepChange,
  // 改「指定科目」又還沒勾過：先勾已選學生超標的科目（沒有就勾全部有人超標的）
  'dl-smode': ({ t }) => {
    dlPrefs((p, m) => {
      p.subjectMode = t.value;
      if (t.value !== 'pick' || p.subjects.length) return;
      const sel = new Set(app.ui.dl.selected);
      const mine = m.roster.flatMap((g) => g.students.filter((x) => sel.has(x.key)).flatMap((x) => x.over));
      p.subjects = mine.length ? mine : m.stats.filter((x) => x.over).map((x) => x.subject);
    });
  },
  'dl-split': ({ t }) => { dlPrefs((p) => { p.split = t.value; }); },
  'dl-version': ({ t }) => { dlPrefs((p) => { p.version = t.value; }); },
  'dl-pdfsplit': ({ t }) => { dlPrefs((p) => { p.pdfSplit = t.value === '1'; }); },
  'dl-sign': ({ t }) => { dlPrefs((p) => { p.sign = t.checked; }); },
  'dl-level': ({ t, d }) => { dlPrefs((p) => { p.levels = t.checked ? [...new Set([...(p.levels ?? []), d.key])] : (p.levels ?? []).filter((k) => k !== d.key); }); },
  'dl-extra': ({ t, d }) => { dlPrefs((p) => { p.extra = t.checked ? [...new Set([...(p.extra ?? []), d.key])] : (p.extra ?? []).filter((k) => k !== d.key); }); },
  'dl-byclass': ({ t }) => { dlPrefs((p) => { p.byClass = t.value === '1'; }); },
  'dl-item': ({ t, d }) => {
    dlPrefs((p) => {
      const off = new Set(p.omit?.[d.kind]);
      if (t.checked) off.delete(d.key); else off.add(d.key);
      p.omit = { ...p.omit, [d.kind]: [...off] };
    });
  },
  'pick-format': ({ t, d }) => { app.ui[d.key] = t.checked; render(); },
  'pick-subj': ({ t, d }) => {
    if (app.ui.pick) { const off = new Set(app.ui.pick.off ?? []); if (t.checked) off.delete(d.key); else off.add(d.key); app.ui.pick.off = [...off]; render(); }
  },
  'pick-sec': ({ t, d }) => {
    change((data) => {
      const on = new Set(customSections(data));
      if (t.checked) on.add(d.key); else on.delete(d.key);
      data.settings.reportSections = REPORT_SECTIONS.map((x) => x.key).filter((k) => on.has(k));
    });
  },
};

export const downloadInput = {
  'dl-q': ({ t }) => {
    if (app.ui.dl) app.ui.dl.q = t.value;
    debounce(renderDl, 150);
  },
};
