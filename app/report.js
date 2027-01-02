// 缺課明細表下載：單科 Word／Excel，或多科打包成 zip。產生前報表模組會自我核對，不一致就停止輸出。
import { drain } from './busy.js';
import { exportSubjectReport, exportSummary, formatDate, createZip, taiwanDate, fileNamePart, uniqueFileNames, dataFingerprint, MIME, buildSchoolSummary, renderSchoolDocx, schoolHtmlDocument } from '../src/report/index.js';
import { formatShortDate } from '../src/report/model.js';
import { officialModeOf } from '../src/constants.js';
import { engineInput, compute, formalResult, trackedClasses, trackedStudents, timetableOf, timetableGaps, pendingMovesOf, movesConfirmed } from './model.js';
import { dataDates, dataDatesText } from './datadates.js';
import { homeroomOf } from './homeroom.js';
import { basisFor } from './basis.js';
import { lockedFinal, finalsOf } from './final.js';
import { decisionRows, schoolDecision, overturnedSubjects, decisionText } from './decisionlist.js';
import { officialOf } from './ui.js';
import { gradeOfClass, GRADE_NAMES } from './dashboard.js';
import { hasAbsenceData } from './flow.js';
import { coverageThrough, dataAsOf } from './views/movenote.js';
import { leaveSlots } from './home.js';

/** 學期最終定案前的報表標「暫定」，定案後標「正式」，解除重定案標版次（#328） */
export function reportStatus(data) {
  if (lockedFinal(data)) { const n = finalsOf(data).length; return n > 1 ? `正式（第 ${n} 版）` : '正式'; }
  const through = dataAsOf(data, trackedClasses(data)).date;
  return through ? `暫定（資料截至 ${formatShortDate(through)}）` : '暫定';
}
/** 報表抬頭的「資料更新」一行，前面加暫定／正式 */
export const reportDatesText = (data, fmt) => `${reportStatus(data)}・${dataDatesText(dataDates(data), fmt)}`;

/** 報表共用選項 */
export function reportOptions(data, cls, studentId, subject, sections, input = engineInput(data, cls)) {
  const s = data.settings ?? {};
  const signers = String(s.signers ?? '').split(/[、,，\s]+/).map((x) => x.trim()).filter(Boolean);
  return {
    studentId, subject,
    input,
    schoolName: s.schoolName ?? '',
    termLabel: data.semester?.label ?? '',
    className: cls.name,
    actualCourses: cls.actualCourses,
    dateStyle: 'roc',
    dataDates: reportDatesText(data, (d) => formatDate(d, 'roc', false)),
    appendix: basisFor(data, cls),   // 最後一頁「判定依據」（#327）
    ...(signers.length ? { signers } : {}),
    ...(sections ? { sections } : {}),
  };
}

/**
 * 報表的「學校決定」與「人工決定清單」（#330）。result 要是 formalResult 的結果。
 * 清單只列和這幾位學生有關的，加上全校性的設定與行事曆；沒有任何決定就不帶，報表版面和原來一樣。
 */
export function decisionExtra(data, cls, result, studentIds, mode = officialOf(data)) {
  const decisions = [];
  for (const st of result.students ?? []) {
    if (!studentIds.includes(st.student.id)) continue;
    for (const sr of st.subjects) {
      const d = schoolDecision(data, cls, result, st.student.id, sr.subject, mode);
      if (d) decisions.push({ studentId: st.student.id, subject: sr.subject, text: decisionText(d), basis: d.basis.join('；') });
    }
  }
  const list = decisionRows(data, { classId: cls.id, classKey: cls.classKey, studentIds });
  const overturned = overturnedSubjects(data, cls.id);
  return { ...(decisions.length ? { schoolDecisions: decisions } : {}), ...(list.length ? { decisionList: list } : {}), ...(overturned.length ? { overturned } : {}) };
}

/** 單科報告 → { docx, xlsx, model } */
export function subjectReport(data, cls, shown, studentId, subject, sections, extra = {}) {
  const result = formalResult(data, cls, shown);
  const st = (result.students ?? []).find((x) => x.student.id === studentId);
  if (st?.pendingVerify) throw new Error(`${st.student.name ?? ''}的缺曠待驗算（${st.pendingVerify}），先不出報告`);
  if (result.blocked) throw new Error(`${result.blocked}，結果是暫定的，先不出報告`);
  const sr = st?.subjects.find((x) => x.subject === subject);
  if (sr?.hold?.length) throw new Error(`${st.student.name ?? ''} ${subject}暫停判定（${sr.hold[0].message}），先不出報告`);
  return exportSubjectReport(result, { ...reportOptions(data, cls, studentId, subject, sections, extra.input), ...decisionExtra(data, cls, result, [studentId], extra.mode), ...extra });
}

/** 缺課達 1/3 總表 → { docx, xlsx, model }。studentId 省略＝全班 */
export function summaryReport(data, cls, shown, studentId, extra = {}) {
  const result = formalResult(data, cls, shown);
  if (result.blocked) throw new Error(`${result.blocked}，結果是暫定的，先不出總表`);
  const { studentId: _s, subject: _j, sections: _x, ...opts } = reportOptions(data, cls, studentId, undefined, undefined, extra.input);
  const ids = studentId ? [studentId] : (result.students ?? []).map((x) => x.student.id);
  return exportSummary(result, { ...opts, ...(studentId ? { studentId } : {}), ...decisionExtra(data, cls, result, ids, extra.mode), ...extra });
}

/** 打包清單：flagged＝依所選算法已達 1/3 的科目；student＝本生各科。暫停判定與暫定（課表不完整）的科目不出報告 */
export function reportItems(result, { mode, variant = 'noExclusion', scope = 'flagged', studentId }) {
  const items = [];
  for (const st of result.students ?? []) {
    const one = scope === 'student' || scope === 'student-flagged';
    if (one ? st.student.id !== studentId : st.pendingVerify) continue;
    if (st.blocked) continue;
    for (const sr of st.subjects) {
      if (sr.hold?.length) continue;
      if (scope === 'student' || sr.modes[mode][variant].reached) items.push({ studentId: st.student.id, subject: sr.subject });
    }
  }
  return items;
}

/**
 * 多科報告打包。items: [{studentId, subject}]，kinds: ['docx','xlsx']，sections 省略＝完整版。
 * mode 省略＝正式算法；summaries=true 時，清單裡每位有達標科目的學生另附一份總表。
 * 回傳 { file: {bytes, fileName, mime}, count, summaryCount, failed: [{studentId, subject, message}] }
 */
/** 一班要打包的檔案：各科缺課明細表＋每位學生總表 */
function* collectFiles(data, cls, result, items, kinds, sections, now, { mode, summaries, done = 0, total = items.length }) {
  const files = [];
  const failed = [];
  // 同一批共用：輸入資料與資料指紋只算一次（每份都重算 SHA-256 在整班打包時很慢）、同一個產生時間
  const input = engineInput(data, cls);
  const shared = { input, fingerprint: dataFingerprint(input), generatedAt: now.toISOString(), ...(mode ? { mode } : {}) };
  for (const [i, it] of items.entries()) {
    yield { text: `正在產生 ${cls.name} 第 ${done + i + 1}／${total} 份缺課明細表`, done: done + i, total };
    try {
      const out = subjectReport(data, cls, result, it.studentId, it.subject, sections, shared);
      for (const k of kinds) files.push({ name: out[k].fileName, data: out[k].bytes });
    } catch (err) {
      failed.push({ ...it, className: cls.name, message: err.message });
    }
  }
  let summaryCount = 0;
  const students = summaries ? [...new Set(items.map((x) => x.studentId))] : [];
  for (const [i, studentId] of students.entries()) {
    yield { text: `正在產生 ${cls.name} 第 ${i + 1}／${students.length} 位學生的總表`, done: done + items.length, total };
    try {
      const out = summaryReport(data, cls, result, studentId, shared);
      if (!out.model.rows.length) continue;
      for (const k of kinds) files.push({ name: out[k].fileName, data: out[k].bytes });
      summaryCount++;
    } catch (err) {
      failed.push({ studentId, subject: '總表', className: cls.name, message: err.message });
    }
  }
  const names = uniqueFileNames(files.map((f) => f.name)); // 同名檔案（例如兩位同名同座號）不互相覆蓋
  files.forEach((f, i) => { f.name = names[i]; });
  return { files, failed, summaryCount, count: items.length - failed.filter((f) => f.subject !== '總表').length };
}

export const bundleReports = (...args) => drain(bundleReportsSteps(...args));

export function* bundleReportsSteps(data, cls, result, items, kinds = ['docx', 'xlsx'], label = '缺課明細表', sections, now = new Date(), { mode, summaries = false } = {}) {
  const got = yield* collectFiles(data, cls, result, items, kinds, sections, now, { mode, summaries });
  const day = taiwanDate(now).replace(/-/g, ''); // 台灣日期（UTC+8），與報告內文一致
  return {
    file: { bytes: createZip(got.files, now), fileName: `${fileNamePart(label)}_${fileNamePart(cls.name)}_${day}.zip`, mime: 'application/zip' },
    count: got.count,
    summaryCount: got.summaryCount,
    failed: got.failed,
  };
}

/** 第 1 項：全校（或一個年級）一次打包，每班一個資料夾 */
export const bundleSchool = (...args) => drain(bundleSchoolSteps(...args));

export function* bundleSchoolSteps(data, parts, kinds = ['docx', 'xlsx'], label = '缺課明細表', scopeName = '全校', sections, now = new Date(), { mode, summaries = false } = {}) {
  const files = [];
  const failed = [];
  let count = 0;
  let summaryCount = 0;
  let classCount = 0;
  const folders = uniqueFileNames(parts.map((p) => fileNamePart(p.cls.name)));
  const total = parts.reduce((n, p) => n + p.items.length, 0);
  let done = 0;
  for (const [i, p] of parts.entries()) {
    if (!p.items.length) continue;
    const got = yield* collectFiles(data, p.cls, p.result, p.items, kinds, sections, now, { mode, summaries, done, total });
    done += p.items.length;
    for (const f of got.files) files.push({ name: `${folders[i]}/${f.name}`, data: f.data });
    failed.push(...got.failed);
    count += got.count;
    summaryCount += got.summaryCount;
    if (got.files.length) classCount++;
  }
  const day = taiwanDate(now).replace(/-/g, '');
  return {
    file: { bytes: createZip(files, now), fileName: `${fileNamePart(label)}_${fileNamePart(scopeName)}_${day}.zip`, mime: 'application/zip' },
    count, summaryCount, classCount, failed,
  };
}

export { MIME };

/** 「簽核欄」文字拆成一格一格 */
const splitSigners = (text) => String(text ?? '').split(/[、,，\s]+/).map((x) => x.trim()).filter(Boolean);

/**
 * 全校總表（DESIGN.md §27）：固定是全部 0 學分檢核對象的班級，不跟頁首「目前查看」。
 * 簽核欄只看「全校總表印簽核欄」的勾選；「簽核欄」空白時印定案稿的五格。
 */
export function schoolSummaryModel(data, { rev, variant = 'noExclusion', now = new Date(), omit } = {}) {
  const s = data.settings ?? {};
  const classes = trackedClasses(data);
  const results = classes.map((cls) => formalResult(data, cls, compute(data, cls, rev)));
  const today = taiwanDate(now.toISOString());
  const parts = classes.map((cls, i) => {
    const result = results[i];
    // 本學期請假節數（圖表頁）：和首頁的「請假節數」同一種算法
    const leaves = result && !result.error ? leaveSlots(data, cls, result, { roster: new Set(trackedStudents(cls).map((x) => x.id)), today }) : [];
    const noTimetable = !timetableOf(data, cls).length;
    return {
      name: cls.name,
      grade: GRADE_NAMES[gradeOfClass(data, cls)],
      teacher: homeroomOf(data, cls),
      tracked: trackedStudents(cls).length,
      result,
      actualCourses: cls.actualCourses,
      overturned: overturnedSubjects(data, cls.id),
      leaves: { total: leaves.length, hard: leaves.filter((x) => x.hard).length },
      noTimetable,
      hasAbsence: hasAbsenceData(data, [cls]),
      gaps: noTimetable || !result || result.error ? '' : timetableGaps(result).join('、'),
      through: coverageThrough(data, [cls])[0]?.through ?? '',
      pendingMoves: pendingMovesOf(data, cls).length,
    };
  });
  const ok = results.find((r) => r && !r.error);
  const meta = ok?.meta ?? {};
  const inputs = classes.map((cls, i) => (results[i] ? engineInput(data, cls) : null)).filter(Boolean);
  const official = officialModeOf(s.officialMode);
  const stamps = results.map((r) => r?.attendance?.stamps).find(Boolean);
  return buildSchoolSummary(parts, {
    schoolName: s.schoolName ?? '',
    termLabel: data.semester?.label ?? '',
    allClassCount: Object.values(data.school?.classes ?? {}).filter((c) => c.timetableVersions?.length).length,
    officialMode: official,
    variant,
    near: s.near,
    modeRules: meta.modeRules,
    markTypes: meta.markTypes,
    countedPeriods: meta.countedPeriods,
    lastDate: dataAsOf(data, classes).date,
    dataDates: reportDatesText(data, formatShortDate),
    movesConfirmed: !!s.noMoves || movesConfirmed(data, stamps),
    generatedAt: now.toISOString(),
    fingerprint: inputs.length ? dataFingerprint({ classes: inputs, variant }) : '',
    signers: s.schoolSummarySign ? splitSigners(s.signers) : null,
    appendix: basisFor(data, classes),   // 最後一頁「判定依據」（#327）
    omit,
  });
}

const schoolFileBase = (data, model) => `全校總表${model.trial ? '(參考試算)' : ''}_${fileNamePart(data.semester?.label)}_${taiwanDate(model.generatedAt).replace(/-/g, '')}`;

export function schoolSummaryDocx(data, model) {
  return { bytes: renderSchoolDocx(model), fileName: `${schoolFileBase(data, model)}.docx`, mime: MIME.docx };
}

/**
 * PDF：列印版面放進看不見的框架後開列印視窗（另存為 PDF）。用框架是為了和網頁的樣式隔開。
 * jobs＝[{ name: 另存時的預設檔名, html }]；多筆依序開，前一個列印視窗關掉才開下一個。
 */
export function printPages(jobs, doc = document) {
  const [job, ...rest] = jobs;
  if (!job) return;
  doc.getElementById('school-print-frame')?.remove();
  const frame = doc.createElement('iframe');
  frame.id = 'school-print-frame';
  frame.title = '列印版面';
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
  const title = doc.title;
  frame.onload = () => {
    const win = frame.contentWindow;
    const done = () => { frame.remove(); doc.title = title; if (rest.length) setTimeout(() => printPages(rest, doc), 0); };
    win.addEventListener('afterprint', done, { once: true });
    doc.title = job.name;
    win.focus();
    win.print();
  };
  frame.srcdoc = job.html;
  doc.body.append(frame);
}

/** 全校總表的列印頁（沿用它自己的版面，§27） */
export function schoolPrintPage(data, model) {
  const name = schoolFileBase(data, model);
  return { name, html: schoolHtmlDocument({ ...model, title: name }) };
}

export function printSchoolSummary(data, model, doc = document) {
  printPages([schoolPrintPage(data, model)], doc);
}
