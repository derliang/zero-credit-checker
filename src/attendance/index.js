// 學生缺曠模組公開介面：學校系統匯出的缺曠 .xls → 學生×假別×節次檢核、明細、驗算、轉交每科計算。
// 獨立目錄，不改既有引擎與匯入（2026-12-11 調度員協調：既有判定由施工A 修改中）。
export { openCfb, isCfb } from './cfb.js';
export { readXls, excelSerialToIso } from './xls.js';
export { parseAttendanceXls, parseAttendanceFile, parseAttendanceWorkbook, readAttendanceWorkbook, parseAttendanceRows, analyzeAttendance, parseAttendanceDate, periodFromHeader, findHeader, headerCandidate, relevantRead, weekdayOf } from './import.js';
export {
  DEFAULT_ATTENDANCE_RULES, ATTENDANCE_CODES, ATTENDANCE_TYPE_LABELS, classifyCode, configureAttendance, typeKeyOf, countReason, normalizeRules,
  buildAttendance, attendanceDetails, toEngineStudents, toEngineAbsences, engineSupport, reconcileWithEngine,
  NO_STAT_PERIODS, isStatPeriod, statRecords, statTotal,
} from './engine.js';
export { verifyAttendance, recountFromRows } from './verify.js';
export { mergeSources, coverRanges, knownRanges, inRange, rawCellKey } from './merge.js';
export { verifyMerged } from './merge-verify.js';
