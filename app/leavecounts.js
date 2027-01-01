// 各假別節數（第四批回饋第 6 項）：病假、事假、公假各算各的，不把總和叫「缺曠」。
// 第 8 節不統計；第 9 節只在設定勾成計入時統計（isStatPeriod）。
import { ATTENDANCE_TYPE_LABELS, isStatPeriod, statRecords } from '../src/attendance/index.js';
import { LEAVE_TYPES } from '../src/index.js';
import { effectiveAttendance } from './roll.js';

const ORDER = Object.keys(ATTENDANCE_TYPE_LABELS);
const rank = (key) => { const i = ORDER.indexOf(key); return i < 0 ? ORDER.length : i; };

export const typeLabel = (key) => (String(key).startsWith('?') ? `未知「${String(key).slice(1)}」` : ATTENDANCE_TYPE_LABELS[key] ?? LEAVE_TYPES[key] ?? key);

/** 畫面說明用：不列入假別統計的節次 */
export const noStatPeriodsText = () => (isStatPeriod(9) ? '第 8 節（輔導課）' : '第 8、9 節（輔導課、課後營隊）');

export const sortTypes = (keys) => [...new Set(keys)].sort((a, b) => rank(a) - rank(b));

/** 一律列出（0 也列）的九種假別：曠事缺病公理喪身遲（使用者 2026-12-29）；其他有資料才列 */
export const FIXED_TYPES = ['absent', 'personal', 'missing', 'sick', 'official', 'menstrual', 'bereavement', 'wellbeing', 'late'];

/**
 * 一位學生各假別的節數。
 * @param {{ row, student, cls, manual? }} arg row＝缺曠檔裡這位學生；
 *   manual＝手動登記與貼上的請假（計算結果的 st.absences），不給就只算缺曠檔與週課表補登
 * @returns {Map<string, number>}
 */
export function leaveCounts({ row, student, cls, manual = [] }) {
  const att = effectiveAttendance(row, student, cls)?.att ?? row?.att;
  const out = new Map();
  const add = (key) => out.set(key, (out.get(key) ?? 0) + 1);
  for (const r of statRecords(att)) add(r.type ?? `?${r.code}`);
  for (const a of manual) {
    if (['缺曠匯入', '週課表補登'].includes(a.source) || ['duplicate', 'superseded', 'ignored'].includes(a.status) || !isStatPeriod(a.period)) continue;
    add(a.type ?? '?');
  }
  return out;
}

/** 「曠課 3・事假 29・缺 0…」：固定九種 0 也寫 */
export const countsText = (counts) => sortTypes([...FIXED_TYPES, ...counts.keys()]).map((k) => `${typeLabel(k)} ${counts.get(k) ?? 0}`).join('・');
