// 匯入解析層：課表 docx、調課單 docx、行事曆 ics → 待確認預覽 → 計算引擎輸入。
// 所有結果都是「預覽」：附 warnings（error 紅／warning 黃／info），不會自動寫入計算。
import { assembleVersions } from './timetable.js';
import { checkMovesAgainstTimetable, toEngineMoves } from './moves.js';
import { marksForClass } from './calendar.js';
import { classKey } from './common.js';

export { parseTimetableDocx, parseTimetableBlocks, assembleVersions, splitCellEntries, parseVersionRemark, SPECIAL_PERIOD_ROWS } from './timetable.js';
export { parseMovesDocx, parseMovesBlocks, checkMovesAgainstTimetable, toEngineMoves } from './moves.js';
export { parseIcs, parseIcsDateTime } from './ics.js';
export { importCalendar, classifyCalendar, reclassifyCalendar, classifyEvent, marksForClass, sourceIdOf, scopeOf, classesOf, periodsFromTitle, periodsFromTime, DEFAULT_PERIOD_TIMES } from './calendar.js';
export { readDocx, parseDocumentXml, tableGrid } from './docx.js';
export { docxKindOf } from './docxkind.js';
export { parseRosterFile, rosterFromSheets, parseDelimited } from './roster.js';
export { openZip } from './zip.js';
export { checkImportFile, checkFile, MAX_IMPORT_BYTES } from './filecheck.js';
export { classKey, gradeOfClass } from './common.js';

/**
 * 把三種預覽組成某一班的計算引擎輸入（不含學生與缺席）。
 * @param {object} p
 * @param {object[]} p.timetables  parseTimetableDocx 的結果（可多份，例如調整前後兩份課表）
 * @param {object[]} [p.moves]     parseMovesDocx 的結果（可多份）
 * @param {object} [p.calendar]    importCalendar 的結果
 * @param {{startDate,endDate}} [p.semester] 未給則用行事曆判讀的學期
 * @param {string} p.className
 * @param {string[]} [p.confirmedMoveIds]  使用者確認過的紅色調課
 * @param {string[]} [p.acceptedMarkSources] 使用者確認過的黃色行事曆項目
 */
export function buildClassInput({ timetables = [], moves = [], calendar = null, semester = null, className, confirmedMoveIds = [], acceptedMarkSources = [] }) {
  const sem = semester ?? (calendar?.semester ? { startDate: calendar.semester.startDate, endDate: calendar.semester.endDate } : null);
  if (!sem) throw new Error('需要學期起訖（semester 或行事曆）');
  const ck = classKey(className);
  const raw = timetables.flatMap((t) => t.classes.filter((c) => c.classKey === ck));
  const grade = raw[0]?.grade ?? null;
  const { versions, warnings } = assembleVersions(raw.map((c) => ({ ...c.version, startDate: c.version.startsFromRemark ? c.version.startDate : null })), sem);
  const versionsByClass = { [ck]: versions };
  const engineMoves = [];
  const moveChecks = [];
  for (const mp of moves) {
    const check = checkMovesAgainstTimetable(mp, versionsByClass, sem);
    moveChecks.push(...check.results.filter((r) => classKey(r.className ?? '') === ck));
    engineMoves.push(...toEngineMoves(mp, check, { classKey: ck, confirmedIds: confirmedMoveIds }));
  }
  const marks = calendar ? marksForClass(calendar, { className, grade, acceptedSources: acceptedMarkSources }) : { dayMarks: [], periodMarks: [] };
  return {
    input: {
      semester: { startDate: sem.startDate, endDate: sem.endDate },
      timetableVersions: versions.map(({ id, label, startDate, endDate, cells }) => ({ id, label, startDate, endDate, cells })),
      moves: engineMoves,
      dayMarks: marks.dayMarks,
      periodMarks: marks.periodMarks,
    },
    moveChecks,
    warnings,
  };
}
