// 「全部刪除」（使用者 2026-12-27）：要整批重新匯入正確資料前，把舊的清掉。
// 之前的刪除／停用記憶（deletedMoves、行事曆 removed、班級 calendarExcluded、已刪除清單）一併清掉，重新匯入才不會被擋。
// 手動輸入的資料預設保留，勾選才刪。
import { isImported } from './calendar-list.js';
import { analysisOf, matchStudents, classFinder, mergedAttendance } from './attendance.js';
import { overlayOf } from './roll.js';
import { dropStudentRecords } from './decisions.js';

export const WIPE_KINDS = Object.freeze({
  // 列序照步驟：班級與學生（名冊另列）、課表、行事曆、調課單、缺曠（使用者 2026-12-29）
  timetable: { name: '課表', manual: '' },
  calendar: { name: '行事曆', manual: '手動新增的行事曆項目' },
  moves: { name: '調課單', manual: '手動登記的調課' },
  attendance: { name: '缺曠紀錄', manual: '登記的請假與週課表補登' },
});

const isManualMove = (m) => m.sheetId === '人工' || m.source === '人工登記';
const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
const schoolClasses = (data) => Object.values(data.school?.classes ?? {});

/** 會刪掉幾筆匯入的、有幾筆手動的（手動的要勾選才刪） */
export function wipeCounts(data, kind) {
  const cal = data.school?.calendar ?? {};
  if (kind === 'calendar') {
    const all = [...(cal.dayMarks ?? []), ...(cal.periodMarks ?? []), ...(data.classes ?? []).flatMap((c) => [...(c.dayMarks ?? []), ...(c.periodMarks ?? [])])];
    const manual = all.filter((m) => !isImported(m)).length;
    return { imported: all.length - manual + (cal.pending ?? []).length, manual, unit: '筆' };
  }
  if (kind === 'moves') {
    const all = schoolClasses(data).flatMap((s) => s.moves ?? []);
    const manual = all.filter(isManualMove).length;
    return { imported: all.length - manual, manual, unit: '筆' };
  }
  if (kind === 'timetable') return { imported: sum(schoolClasses(data), (s) => (s.timetableVersions ?? []).filter((v) => !v.resumes).length), manual: 0, unit: '個課表版本' };
  return {
    imported: (data.attendance?.imports ?? []).length, unit: '個缺曠檔',
    manual: sum(data.classes ?? [], (c) => (c.absences ?? []).length + (c.rollEdits ?? []).length),
  };
}

const RECORD_UNIT = { timetable: '個課表版本', calendar: '筆項目', moves: '筆調課', attendance: '筆紀錄' };

/** 整批刪除表「目前」欄（#262）：匯入過幾個檔案、幾筆資料。
 *  檔案數照匯入紀錄的檔名去重；舊存檔沒有記檔名時 files 是 0。缺曠是合併去重後的紀錄筆數。 */
export function wipeSummary(data, kind) {
  const n = wipeCounts(data, kind);
  const imports = data.attendance?.imports ?? [];
  const files = kind === 'attendance' ? imports.length
    : new Set((data.school?.sources ?? []).filter((s) => s.kind === kind).map((s) => s.fileName)).size;
  const records = kind !== 'attendance' ? n.imported : imports.length ? mergedAttendance(data).merged.records.size : 0;
  return { files, records, unit: RECORD_UNIT[kind], imported: n.imported, manual: n.manual };
}

/** 刪除。includeManual＝連手動輸入的一起刪。直接修改 data */
export function wipe(data, kind, { includeManual = false } = {}) {
  const dropSources = () => { if (data.school?.sources) data.school.sources = data.school.sources.filter((s) => s.kind !== kind); };
  const dropLog = (hit) => { if (data.pendingDone) data.pendingDone = data.pendingDone.filter((x) => !hit(x)); };
  if (kind === 'calendar') {
    const keep = (m) => !includeManual && !isImported(m);
    const cal = data.school.calendar;
    cal.dayMarks = (cal.dayMarks ?? []).filter(keep);
    cal.periodMarks = (cal.periodMarks ?? []).filter(keep);
    cal.pending = [];
    cal.removed = [];
    for (const c of data.classes ?? []) {
      if (c.dayMarks) c.dayMarks = c.dayMarks.filter(keep);
      if (c.periodMarks) c.periodMarks = c.periodMarks.filter(keep);
      c.calendarExcluded = [];
    }
    dropSources();
  } else if (kind === 'moves') {
    for (const s of schoolClasses(data)) s.moves = (s.moves ?? []).filter((m) => !includeManual && isManualMove(m));
    data.school.deletedMoves = [];
    data.settings.movesConfirmed = null;
    dropLog((x) => x.kind === 'move' || x.key?.startsWith('movenote|'));
    dropSources();
  } else if (kind === 'timetable') {
    for (const s of schoolClasses(data)) { s.timetableVersions = []; delete s.periodTimes; }
    dropLog((x) => x.kind === 'tt-issues');
    dropSources();
  } else if (kind === 'attendance') {
    data.attendance = { ...data.attendance, imports: [] };
    data.settings.movesConfirmed = null;
    if (includeManual) {
      for (const c of data.classes ?? []) { c.absences = []; c.rollEdits = []; c.majorEventMarks = []; }
      dropLog((x) => x.kind === 'absence');
    }
  }
}

// 第 1 步「刪除目前名單」（使用者 2026-12-29）：範圍內各班的學生、請假與缺曠紀錄一起刪；
// 班級本身、課表、行事曆、調課單不動。範圍跟著頁首「目前查看」。

const studentsIn = (data, ids) => (data.classes ?? []).filter((c) => ids.has(c.id));

/** 會刪掉幾班、幾人、幾筆請假與缺曠紀錄（缺曠檔裡重複涵蓋的同一節只算一筆） */
export function rosterWipeCounts(data, classIds) {
  const ids = new Set(classIds);
  const classes = studentsIn(data, ids).filter((c) => c.students.length);
  const sids = new Set(classes.flatMap((c) => c.students.map((s) => s.id)));
  const imported = (data.attendance?.imports ?? []).length
    ? [...mergedAttendance(data).merged.records.values()].filter((r) => sids.has(r.sid)).length : 0;
  return {
    classes: classes.length,
    students: sids.size,
    records: imported + sum(classes, (c) => (c.absences ?? []).length + (c.rollEdits ?? []).length),
  };
}

/** 缺曠匯入裡屬於這些班的列拿掉；整份都是這些班的檔就移除。要在名單刪掉之前做（靠名單對人） */
function dropAttendance(data, ids) {
  const imports = data.attendance?.imports ?? [];
  if (!imports.length) return;
  if ((data.classes ?? []).every((c) => ids.has(c.id))) {
    data.attendance = { ...data.attendance, imports: [] };
    data.settings.movesConfirmed = null;
    return;
  }
  let changed = false;
  const next = imports.flatMap((imp) => {
    const analysis = analysisOf(imp);
    const matched = matchStudents(data, analysis);
    const keys = new Set();
    for (const { student: st } of analysis.attendance.students) {
      const inFile = classFinder(data, analysis)(st);
      const owner = matched.get(st.key)?.cls.id ?? (inFile.length === 1 ? inFile[0].id : null);
      if (ids.has(owner)) keys.add(st.key);
    }
    if (!keys.size) return [imp];
    changed = true;
    if (analysis.attendance.students.every(({ student }) => keys.has(student.key))) return [];
    const drop = new Set(analysis.preview.rowDates.filter((r) => keys.has(r.studentKey)).map((r) => r.row - 1));
    return [{ ...imp, rows: imp.rows.filter((_, i) => !drop.has(i)) }];
  });
  if (!changed) return;
  data.attendance = { ...data.attendance, imports: next };
  data.settings.movesConfirmed = null;
}

/** 刪除這些班的名單與請假、缺曠紀錄。直接修改 data */
export function wipeRoster(data, classIds) {
  const ids = new Set(classIds);
  dropAttendance(data, ids);
  for (const c of studentsIn(data, ids)) {
    dropStudentRecords(data, { classId: c.id });
    c.students = [];
    c.absences = [];
    c.rollEdits = [];
    c.majorEventMarks = [];
    c.trackedStudentIds = [];
    delete c.vacantSeats;
  }
}

// 第 5 步「刪除所有缺曠」（使用者 2026-12-29）：全校的缺曠檔、貼上、手動登記、週課表補登全部刪掉，
// 做法就是 wipe(data, 'attendance', { includeManual: true })。這裡只算確認窗要分開寫的四種筆數。
export function attendanceWipeCounts(data) {
  const imported = (data.attendance?.imports ?? []).length ? mergedAttendance(data).merged.records.size : 0;
  const entries = (data.classes ?? []).flatMap((c) => c.absences ?? []);
  const pasted = entries.filter((a) => a.source === '批次貼上').length;
  const manual = entries.length - pasted;
  const roll = sum(data.classes ?? [], (c) => overlayOf(c).size);
  const files = (data.attendance?.imports ?? []).length;
  return { imported, pasted, manual, roll, total: imported + pasted + manual + roll, files };
}

/** 有沒有東西可刪（畫面要不要放按鈕） */
export const hasAttendanceToWipe = (data) => (data.attendance?.imports ?? []).length > 0
  || (data.classes ?? []).some((c) => (c.absences ?? []).length || (c.rollEdits ?? []).length);
