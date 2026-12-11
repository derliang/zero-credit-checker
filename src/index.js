// 學生 0 學分檢核：計算引擎公開介面
export { computeClass, judge, isCredited, resolveCredits, weeklyBreakdown, combinedVerdict, VERDICT_LABELS, ENGINE_VERSION } from './engine.js';
export { buildActualSchedule, daySlots, abbreviationMatches, periodKey } from './schedule.js';
export * from './constants.js';
export * as dates from './date.js';
export {
  DEFAULT_ATTENDANCE_RULES, ATTENDANCE_CODES, ATTENDANCE_TYPE_LABELS, classifyCode, typeKeyOf, countReason,
  buildAttendance, attendanceDetails, toEngineStudents, toEngineAbsences, reconcileWithEngine,
} from './attendance.js';
export { verifyAttendance, recountFromRows } from './attendance-verify.js';
export * as importers from './import/index.js';
