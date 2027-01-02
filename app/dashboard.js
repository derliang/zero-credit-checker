// 缺曠儀表板與「目前計算基準」的計算（DESIGN.md §5〈缺曠儀表板〉）。純函式，畫面與測試共用。
// 學生的缺課數字一律取自預警單的 buildWarningSlip，不另外算，所以和預警單一致。
import { leaveCounts } from './leavecounts.js';
import { buildActualSchedule } from '../src/schedule.js';
import { UNAPPLIED_MOVES } from '../src/move-notices.js';
import { buildWarningSlip } from '../src/report/warning.js';
import { knownRanges } from '../src/attendance/index.js';
import { officialModeOf } from '../src/constants.js';
import { monthDay as md } from '../src/date.js';
import { compute, canCompute, readableDates, trackedClasses, trackedStudents, schoolClassOf, timetableOf, marksOf, autoSupersededOf, isWaiting, pendingMovesOf, moveSummary, normGrade, addDays, weekdayOf, eachDay } from './model.js';
import { overlayOf, rollAbsences } from './roll.js';
import { homeroomOf } from './homeroom.js';
import { mergedAttendance } from './attendance.js';
import { listEntries, gradeOfName, isImported } from './calendar-list.js';
import { allRecords } from './records.js';

/** 缺曠區間中間缺幾個上課日以上才算「中斷」：匯入區間由每班最早、最晚的紀錄推得，1～2 天沒人缺曠很常見 */
export const ATT_BREAK_DAYS = 3;
/** 開學到第一筆、或比其他班少匯幾個上課日以上才提醒 */
export const ATT_EDGE_DAYS = 5;

export const GRADE_NAMES = Object.freeze({ 1: '高一', 2: '高二', 3: '高三', 0: '未分年級' });

export const mdRange = (a, b) => (a === b ? md(a) : `${md(a)}～${md(b)}`);
/** ISO 時間戳 → 本地日期 */
export const localDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const gradeOfClass = (data, c) => normGrade(c.grade ?? schoolClassOf(data, c)?.grade) ?? gradeOfName(data, c.name) ?? 0;

/** 班名排序：甲乙丙丁依天干順序（筆畫排序會把乙排在甲前面） */
const STEMS = '甲乙丙丁戊己庚辛壬癸';
const classOrder = (name) => String(name).replace(/[甲乙丙丁戊己庚辛壬癸]/g, (c) => String(STEMS.indexOf(c)));
/**
 * 學校自己的班序（班名不是甲乙丙丁時）：照匯入的全校課表裡的順序。
 * 課表檔是學校排的，順序就是學校的班序；字的筆畫或字碼排出來的順序不對。
 * 兩班都在課表裡才照這個順序，否則照班名（天干依甲乙丙丁）。
 */
let SCHOOL_ORDER = new Map();
const baseName = (name) => String(name).trim().replace(/班$/, '');
export function useSchoolClassOrder(data) {
  SCHOOL_ORDER = new Map(Object.values(data?.school?.classes ?? {}).map((c, i) => [baseName(c.className), i]));
}
export const compareClassName = (a, b) => {
  const x = SCHOOL_ORDER.get(baseName(a));
  const y = SCHOOL_ORDER.get(baseName(b));
  if (x != null && y != null && x !== y) return x - y;
  return classOrder(a).localeCompare(classOrder(b), 'zh-Hant', { numeric: true });
};

/** 學期裡這班的上課日（週一到週五，扣掉整天放假、天災停課） */
export function schoolDays(data, cls) {
  const { startDate, endDate } = data.semester ?? {};
  if (!startDate || !endDate || startDate > endDate) return [];
  const off = new Set();
  for (const m of marksOf(data, cls).dayMarks) {
    if (m.type === 'holiday' || m.type === 'typhoon') {
      const [from, to] = [m.date > startDate ? m.date : startDate, (m.endDate ?? m.date) < endDate ? m.endDate ?? m.date : endDate];
      if (from <= to) for (const d of eachDay(from, to)) off.add(d);
    }
  }
  return eachDay(startDate, endDate).filter((d) => weekdayOf(d) <= 5 && !off.has(d));
}

const todayLocal = () => localDate(new Date().toISOString());

/** 缺曠匯入超過約一週（5 個上課日，不含今天）沒有新紀錄 → 之後幾個上課日；沒過期或沒匯入回傳 0 */
export function staleDays(data, cls, through, today = todayLocal()) {
  if (!through) return 0;
  const n = schoolDays(data, cls).filter((d) => d > through && d < today).length;
  return n >= ATT_EDGE_DAYS ? n : 0;
}

/** 上課日清單裡沒被涵蓋的連續段 → [{ from, to, days }] */
export function uncoveredRuns(days, isCovered) {
  const out = [];
  let run = null;
  for (const d of days) {
    if (isCovered(d)) { run = null; continue; }
    if (!run) { run = { from: d, to: d, days: 0 }; out.push(run); }
    run.to = d;
    run.days++;
  }
  return out;
}

/** 重疊或相鄰的區間併起來 */
export function mergeIntervals(list) {
  const out = [];
  for (const r of [...list].sort((a, b) => a.from.localeCompare(b.from))) {
    const last = out.at(-1);
    if (last && r.from <= addDays(last.to, 1)) { if (r.to > last.to) last.to = r.to; }
    else out.push({ from: r.from, to: r.to });
  }
  return out;
}

/** 缺曠匯入區間：Map<classId, { ranges: [{from,to}], lastImport: ISO }> */
export function attendanceCoverage(data) {
  const out = new Map();
  if (!(data.attendance?.imports ?? []).length) return out;
  for (const src of mergedAttendance(data).sources) {
    for (const [id, range] of knownRanges(src)) {
      const hit = out.get(id) ?? { ranges: [], lastImport: '' };
      hit.ranges.push({ from: range.from, to: range.to });
      for (const d of range.extra ?? []) hit.ranges.push({ from: d, to: d });   // 重匯時一併清掉的日期也算這次匯出涵蓋
      const at = String(src.imp.importedAt ?? '');
      if (at > hit.lastImport) hit.lastImport = at;
      out.set(id, hit);
    }
  }
  for (const v of out.values()) v.ranges = mergeIntervals(v.ranges);
  return out;
}

/**
 * 匯入過缺曠檔的班，資料的缺口。findGaps 與資料覆蓋時間軸（app/coverage.js）共用。
 * head＝開學後沒匯到；inner＝中間中斷；stale＝超過約一週沒更新；behind＝比其他班少匯。
 * @returns {{ kind: string, from: string, to: string, days: number }[]} from、to 是缺的第一個與最後一個上課日
 */
export function attendanceGapRuns(data, cls, ranges, { today, latest }) {
  const days = schoolDays(data, cls);
  const first = ranges[0].from;
  const last = ranges.at(-1).to;
  const out = [];
  const head = days.filter((d) => d < first);
  if (head.length >= ATT_EDGE_DAYS) out.push({ kind: 'head', from: head[0], to: head.at(-1), days: head.length });
  for (const r of uncoveredRuns(days.filter((d) => d > first && d < last), (d) => ranges.some((x) => x.from <= d && d <= x.to))) {
    if (r.days >= ATT_BREAK_DAYS) out.push({ kind: 'inner', ...r });
  }
  const stale = staleDays(data, cls, last, today);
  const after = days.filter((d) => d > last && d < (stale ? today : addDays(latest || last, 1)));
  if (stale) out.push({ kind: 'stale', from: after[0], to: after.at(-1), days: stale });
  else if (after.length >= ATT_EDGE_DAYS) out.push({ kind: 'behind', from: after[0], to: after.at(-1), days: after.length });
  return out;
}

const RANK = { reached: 0, near: 1, remind: 2, safe: 3, no_sessions: 4, none: 5 };

/** 暫停判定的原因代碼 → 到哪一頁處理 */
function holdAction(code = '') {
  if (code === 'grade') return ['classes', '到班級與學生'];
  if (code.startsWith('move')) return ['moves', '到調課單'];
  if (/^(calendar|ceremony|mark|makeup)/.test(code)) return ['calendar', '到行事曆'];
  if (code.startsWith('absence')) return ['leave', '到缺曠清單'];
  if (/^(timetable|no_timetable|credits)/.test(code)) return ['timetable', '到課表'];
  return ['overview', '到檢核結果'];
}

/** 一班的儀表板資料 */
function classData(data, c, rev, coverage, { mode, variant, generatedAt }) {
  const result = compute(data, c, rev);
  const roster = trackedStudents(c);
  const ids = new Set(roster.map((s) => s.id));
  // 手動登記、貼上與週課表補登的缺曠（沒匯入缺曠檔的班，靠這些判斷有沒有資料）
  const manual = [...(c.absences ?? []).filter((a) => ids.has(a.studentId)), ...rollAbsences(overlayOf(c), ids)];
  const cov = coverage.get(c.id) ?? null;
  const ok = !!result && !result.error;
  const imported = !!cov || (ok && (result.attendance?.students.length ?? 0) > 0);
  const hasData = imported || manual.length > 0;
  const through = ok ? result.students.flatMap((s) => s.absences.filter((a) => !a.planned).map((a) => a.date)).reduce((m, d) => (d > m ? d : m), '') : '';
  const lastCovered = cov?.ranges.at(-1)?.to ?? '';

  const students = roster.map((s) => {
    const row = { student: s, classId: c.id, className: c.name, pending: false, problem: '', held: [], model: null, level: 'none', top: null, counted: 0, leaves: new Map() };
    const st = ok ? result.students.find((x) => x.student.id === s.id) : null;
    if (!st) { row.problem = result?.error ? `計算發生錯誤：${result.error.message}` : '還不能計算'; return row; }
    const arow = result.attendance?.students.find((x) => x.student.id === s.id);
    // 各假別節數：缺曠檔、週課表補登與手動登記；不加總稱為缺曠
    row.leaves = leaveCounts({ row: arow, student: s, cls: c, manual: st.absences });
    if (st.pendingVerify) { row.pending = true; row.problem = st.pendingVerify; return row; }
    try {
      row.model = buildWarningSlip(result, {
        studentId: s.id, mode, variant, className: c.name, termLabel: data.semester.label ?? '',
        homeroom: homeroomOf(data, c),
        actualCourses: c.actualCourses,
        through, generatedAt, semester: data.semester, skipHeld: true,
      });
    } catch (e) { row.pending = true; row.problem = e.message; return row; }
    // 暫停判定的科目不判達標，其他科照常；計入節數兩邊都算，缺曠資料本身沒有問題（#81）
    row.held = row.model.held;
    // 最嚴重的那一科（科目列照共用順序排，第一列不一定最嚴重）
    row.top = [...row.model.subjects].sort((a, b) => RANK[a.level] - RANK[b.level] || (a.left ?? 0) - (b.left ?? 0))[0] ?? null;
    row.level = row.top?.level ?? (row.held.length ? 'held' : 'none');
    row.counted = [...row.model.subjects, ...row.held].reduce((n, x) => n + x.counted, 0);
    // 沒計入的紀錄各是什麼原因：讓「登記幾節」和「計入幾節」對得起來（第三批回饋第 23 項）
    const used = new Set(st.subjects.flatMap((sr) => sr.modes[mode][variant].absenceIds));
    row.excluded = allRecords(st).filter((a) => !used.has(a.id) && !['duplicate', 'superseded'].includes(a.status))
      .map((a) => ({ date: a.date, period: a.period, subject: a.subject ?? '', reason: a.status !== 'counted' ? a.status : a.counted?.[mode] ? 'major' : 'deducted' }));
    row.types = Object.fromEntries(['absent', 'personal', 'missing'].map((t) => [t, [...row.model.subjects, ...row.held].reduce((n, x) => n + (x[t] ?? 0), 0)]));
    return row;
  }).sort((a, b) => (a.student.seat ?? 999) - (b.student.seat ?? 999));

  return {
    cls: c, id: c.id, name: c.name, grade: gradeOfClass(data, c), students,
    error: result?.error?.message ?? '', blocked: result?.blocked ?? '', hasData, imported, manualCount: manual.length,
    ranges: cov?.ranges ?? [], lastImport: cov?.lastImport ?? '',
    through: [through, lastCovered].reduce((m, d) => (d > m ? d : m), ''),
  };
}

/** 全部檢核班級。學期未設定或沒有 0 學分檢核對象時 ready=false */
export function dashboardData(data, rev, { mode = officialModeOf(data.settings.officialMode), variant = 'noExclusion', generatedAt } = {}) {
  const list = trackedClasses(data);
  if (!list.length || !canCompute(data, list[0])) return { ready: false, classes: [] };
  const coverage = attendanceCoverage(data);
  const classes = list.map((c) => classData(data, c, rev, coverage, { mode, variant, generatedAt }))
    .sort((a, b) => (a.grade || 9) - (b.grade || 9) || compareClassName(a.name, b.name));
  return { ready: true, classes };
}

/** 摘要格：沒有缺曠資料的班不算人數在已達／預警裡 */
export function tally(classes) {
  const x = { n: 0, reached: 0, near: 0, remind: 0, any: 0, sum: 0, pending: 0, held: 0, noData: 0 };
  for (const c of classes) for (const s of c.students) {
    x.n++;
    if (!c.hasData) { x.noData++; continue; }
    if (s.pending) { x.pending++; continue; }
    if (s.held.length) x.held++;
    if (s.counted) { x.any++; x.sum += s.counted; }
    if (s.level === 'reached') x.reached++; else if (s.level === 'near') x.near++; else if (s.level === 'remind') x.remind++;
  }
  return x;
}

/** 已達、預警、提醒的學生：已達在前，再依還差幾節由少到多 */
export function attentionList(classes) {
  return classes.filter((c) => c.hasData).flatMap((c) => c.students)
    .filter((s) => !s.pending && ['reached', 'near', 'remind'].includes(s.level))
    .sort((a, b) => RANK[a.level] - RANK[b.level] || (a.top.left ?? 0) - (b.top.left ?? 0) || compareClassName(a.className, b.className) || (a.student.seat ?? 999) - (b.student.seat ?? 999));
}

/** 找學生：姓名、學號或座號 */
export function searchStudents(classes, query) {
  const q = String(query ?? '').trim();
  if (!q) return [];
  return classes.flatMap((c) => c.students).filter((s) => String(s.student.name ?? '').includes(q)
    || (q.length >= 3 && String(s.student.studentNo ?? '').includes(q)) || String(s.student.seat ?? '') === q);
}

// ---------- 目前計算基準 ----------

/** 同一個檔名以最後一次匯入為準 */
function latestSources(data, kind) {
  const out = new Map();
  for (const s of data.school?.sources ?? []) {
    if (s.kind !== kind) continue;
    const hit = out.get(s.fileName);
    if (!hit || String(s.importedAt) >= String(hit.importedAt)) out.set(s.fileName, s);
  }
  return [...out.values()].sort((a, b) => String(a.importedAt).localeCompare(String(b.importedAt)));
}

export function calendarBasis(data) {
  const entries = listEntries(data);
  const source = latestSources(data, 'calendar').at(-1) ?? null;
  return {
    fileName: source?.fileName ?? '', importedAt: localDate(source?.importedAt),
    // null＝舊存檔或沒匯入過：不知道檔案涵蓋到哪天
    covers: source?.covers ?? null,
    imported: !!source || entries.some((e) => isImported(e)),
    adopted: entries.filter((e) => !e.pending && isImported(e)).length,
    manual: entries.filter((e) => !e.pending && (!isImported(e) || e.edited)).length,
    pending: entries.filter((e) => e.pending).length,
  };
}

export function unappliedMoveIds(data) {
  const out = new Set();
  for (const sc of Object.values(data.school?.classes ?? {})) {
    if (!sc.moves?.length) continue;
    try {
      const s = buildActualSchedule({ semester: data.semester, timetableVersions: sc.timetableVersions, moves: autoSupersededOf(data, sc).moves.filter((m) => !m.pending), dayMarks: data.school.calendar?.dayMarks ?? [] });
      for (const x of s.moveLog) if (UNAPPLIED_MOVES.has(x.status)) out.add(x.id);
    } catch { /* 沒有學期起訖：分不出套不套得上 */ }
  }
  return out;
}

export function movesBasis(data) {
  const sources = latestSources(data, 'moves');
  const files = new Map();
  const fileOf = (name) => {
    if (!files.has(name)) files.set(name, { fileName: name, importedAt: '', sheets: new Set(), from: '', to: '', count: 0, pending: 0, unapplied: null, unreadable: 0, items: [] });
    return files.get(name);
  };
  for (const s of sources) {
    const f = fileOf(s.fileName);
    f.importedAt = localDate(s.importedAt);
    // 舊存檔沒有這一項：保持 null（畫面寫「重新匯入後才有」），不可當成 0
    if (Array.isArray(s.unapplied)) { f.unapplied = s.unapplied.length; f.items = s.unapplied; f.unreadable = s.unreadable ?? 0; }
  }
  const dates = new Map();   // 有調課的日期 → 是否有待確認
  const unapplied = unappliedMoveIds(data);   // 套不上去的調課不進時間軸（第三批回饋規則 17）
  for (const sc of Object.values(data.school?.classes ?? {})) {
    for (const m of autoSupersededOf(data, sc).moves) {
      const f = fileOf(m.source ?? '人工登記');
      f.sheets.add(`${sc.className}|${m.sheetId ?? ''}`);
      f.count++;
      if (isWaiting(m)) f.pending++;
      for (const d of [m.from?.date, m.to?.date]) {
        if (!d) continue;
        if (!f.from || d < f.from) f.from = d;
        if (d > f.to) f.to = d;
        if (!m.cancelled && (m.slip !== 'cancel' || m.slipOff) && !unapplied.has(m.id)) dates.set(d, dates.get(d) || !!m.pending);
      }
    }
  }
  const list = [...files.values()].map((f) => ({ ...f, sheets: f.sheets.size }));
  const known = list.filter((f) => f.unapplied != null);
  return {
    files: list,
    dates: [...dates].sort(([a], [b]) => a.localeCompare(b)).map(([date, pending]) => ({ date, pending })),
    unapplied: known.reduce((n, f) => n + f.unapplied, 0),
    unknownFiles: sources.filter((s) => files.get(s.fileName).unapplied == null).length,
  };
}

/**
 * 缺口與待處理。
 * 回傳 [{ kind: 'danger'|'warn', text, action: 'att'|'timetable'|'moves'|'moves-list'|'calendar'|'leave'|'classes'|'overview', actionLabel, classId?, grade? }]
 */
export function findGaps(data, classes, today = todayLocal()) {
  const out = [];
  const add = (kind, text, action, actionLabel, c) => out.push({ kind, text, action, actionLabel, ...(c ? { classId: c.id, grade: c.grade } : {}) });
  const latest = classes.reduce((m, c) => (c.ranges.at(-1)?.to > m ? c.ranges.at(-1).to : m), '');

  for (const c of classes) {
    const days = schoolDays(data, c.cls);
    if (c.error) add('danger', `${c.name}：計算發生錯誤（${c.error}）`, 'timetable', '到課表', c);

    const versions = timetableOf(data, c.cls);
    if (!versions.length) add('danger', `${c.name}：沒有課表`, 'timetable', '到課表', c);
    else {
      for (const r of uncoveredRuns(days, (d) => versions.some((v) => v.startDate <= d && d <= v.endDate))) {
        add('danger', `${c.name}：${mdRange(r.from, r.to)} 沒有課表版本（${r.days} 個上課日）`, 'timetable', '到課表', c);
      }
    }

    if (!c.hasData) add('danger', `${c.name}：沒有任何缺曠資料`, 'att', '匯入缺曠檔…', c);
    else if (!c.imported) add('warn', `${c.name}：沒有匯入缺曠檔，只有手動登記或貼上的 ${c.manualCount} 節`, 'att', '匯入缺曠檔…', c);
    else if (c.ranges.length) {
      const first = c.ranges[0].from;
      const last = c.ranges.at(-1).to;
      for (const r of attendanceGapRuns(data, c.cls, c.ranges, { today, latest })) {
        if (r.kind === 'head') add('warn', `${c.name}：缺曠匯入從 ${md(first)} 起，${mdRange(r.from, r.to)} 沒有匯入紀錄`, 'att', '補匯這段', c);
        else if (r.kind === 'inner') add('danger', `${c.name}：缺曠 ${mdRange(r.from, r.to)} 中斷（${r.days} 個上課日）`, 'att', '補匯這段', c);
        else if (r.kind === 'stale') add('warn', `${c.name}：缺曠只到 ${md(last)}，之後 ${r.days} 個上課日沒有匯入紀錄`, 'att', '匯入缺曠檔…', c);
        else add('warn', `${c.name}：缺曠只到 ${md(last)}，其他班到 ${md(latest)}`, 'att', '匯入缺曠檔…', c);
      }
    }
    const bad = c.students.filter((s) => s.pending).length;
    if (bad) add('danger', `${c.name}：${bad} 位學生缺曠驗算不一致`, 'leave', '到缺曠清單', c);
    // 暫停判定：依「去哪裡處理」合併成一項，寫出科目、人數與第一個原因
    const holds = new Map();
    for (const s of c.students) for (const h of s.held) for (const r of h.reasons) {
      const [action, label] = holdAction(r.code);
      const g = holds.get(action) ?? { label, subjects: new Set(), students: new Set(), messages: new Set() };
      g.subjects.add(h.subject); g.students.add(s.student.id); g.messages.add(readableDates(r.message, data.semester));
      holds.set(action, g);
    }
    for (const [action, g] of holds) {
      const names = [...g.subjects];
      const more = g.messages.size > 1 ? `（共 ${g.messages.size} 個原因）` : '';
      add('danger', `${c.name}：${names.length > 4 ? `${names.slice(0, 4).join('、')}等 ${names.length} 科` : names.join('、')}暫停判定，影響 ${g.students.size} 位學生。${[...g.messages][0]}${more}`, action, g.label, c);
      out.at(-1).subjects = names;   // 畫面用來連到待處理的那一項
    }
  }

  // 調課單、行事曆是全校一份
  const pendingMoves = classes.reduce((n, c) => n + pendingMovesOf(data, c.cls).length, 0);
  if (pendingMoves) add('warn', `調課單：${pendingMoves} 筆待確認，確認前不計入`, 'moves', '去確認');
  const mv = movesBasis(data);
  if (mv.unapplied) add('warn', `調課單：${mv.unapplied} 筆未能套用`, 'moves-list', '看清單');

  const cal = calendarBasis(data);
  if (!cal.imported) add('warn', '行事曆：沒有匯入行事曆檔', 'calendar', '到行事曆');
  if (cal.pending) add('warn', `行事曆：${cal.pending} 項待確認，尚未採用`, 'calendar', '到行事曆清單');
  const { startDate, endDate } = data.semester;
  if (cal.covers && (cal.covers.from > startDate || cal.covers.to < endDate)) {
    add('warn', `行事曆：檔案只涵蓋 ${mdRange(cal.covers.from, cal.covers.to)}，學期是 ${mdRange(startDate, endDate)}`, 'calendar', '到行事曆');
  }
  return out.sort((a, b) => (a.kind === 'danger' ? 0 : 1) - (b.kind === 'danger' ? 0 : 1));
}

/** 只留和這個範圍有關的缺口（全校性的一律保留） */
export function gapsInScope(gaps, { classId = '', grade = null } = {}) {
  return gaps.filter((g) => !g.classId || (classId ? g.classId === classId : grade == null || g.grade === grade));
}

/** 調課反映到哪一天（檢核班級） */
export const movesReach = (data, rev) => moveSummary(data, trackedClasses(data), rev);
