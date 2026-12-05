// 資料模型：存檔的資料結構、預設值、組成計算引擎的輸入。
import { DEFAULT_MODE_RULES, MARK_TYPES, computeClass, dates } from '../src/index.js';

export const DATA_VERSION = 1;

let seq = 0;
export function uid(prefix = 'id') {
  seq = (seq + 1) % 1e6;
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}${seq.toString(36)}`;
}

/** 空白資料 */
export function emptyData() {
  return {
    dataVersion: DATA_VERSION,
    semester: { startDate: '', endDate: '', label: '' },
    settings: {
      modeRules: { narrow: [...DEFAULT_MODE_RULES.narrow], broad: [...DEFAULT_MODE_RULES.broad], loose: [...DEFAULT_MODE_RULES.loose] },
      markTypes: {},               // 自訂扣除類別 { key: 名稱 }
      weekRule: 'partialActual',   // 'partialActual' | 'whole' | 'count'
      weekCount: null,
      near: { numerator: 1, denominator: 4 },
      absentAlert: 42,
      autoSeat: true,
      schoolName: '',
      signers: '',
      reportSections: null,        // 證據報告「自選」勾選的項目；null＝尚未自選
    },
    classes: [],
    currentClassId: null,
  };
}

export function newClass(name = '新班級') {
  return {
    id: uid('c'), name, grade: null, homeroomTeacher: '',
    timetableVersions: [], moves: [], dayMarks: [], periodMarks: [],
    subjectSettings: {}, students: [], absences: [],
  };
}

/** 舊資料補齊欄位 */
export function normalizeData(d) {
  const base = emptyData();
  const out = { ...base, ...d, settings: { ...base.settings, ...(d.settings ?? {}) }, semester: { ...base.semester, ...(d.semester ?? {}) } };
  out.classes = (d.classes ?? []).map((c) => ({ ...newClass(c.name), ...c }));
  if (!out.classes.some((c) => c.id === out.currentClassId)) out.currentClassId = out.classes[0]?.id ?? null;
  return out;
}

export function allMarkTypes(data) {
  return { ...MARK_TYPES, ...(data.settings.markTypes ?? {}) };
}

/** 某班的計算引擎輸入 */
export function engineInput(data, cls) {
  const s = data.settings;
  const semester = { startDate: data.semester.startDate, endDate: data.semester.endDate };
  if (s.weekRule === 'count' && Number.isInteger(s.weekCount) && s.weekCount > 0) semester.weekCount = s.weekCount;
  return {
    semester,
    weekRule: s.weekRule === 'whole' ? 'whole' : 'partialActual',
    timetableVersions: cls.timetableVersions,
    moves: cls.moves,
    dayMarks: cls.dayMarks,
    periodMarks: cls.periodMarks,
    markTypes: s.markTypes,
    modeRules: s.modeRules,
    subjectSettings: cls.subjectSettings,
    near: s.near,
    students: cls.students,
    absences: cls.absences,
  };
}

export function canCompute(data, cls) {
  return !!(cls && data.semester.startDate && data.semester.endDate && data.semester.startDate <= data.semester.endDate);
}

/** 計算（同一班、同一資料版本只算一次） */
const cache = new Map();
export function compute(data, cls, rev) {
  if (!canCompute(data, cls)) return null;
  const hit = cache.get(cls.id);
  if (hit && hit.rev === rev) return hit.result;
  let result;
  try { result = computeClass(engineInput(data, cls)); } catch (e) { result = { error: e }; }
  cache.set(cls.id, { rev, result });
  return result;
}

/** 依課表出現順序排科目（國英數…） */
export function subjectOrder(cls) {
  const order = new Map();
  let k = 0;
  for (const v of cls.timetableVersions) {
    for (const wd of [1, 2, 3, 4, 5]) {
      const row = v.cells?.[wd] ?? {};
      for (const p of Object.keys(row).sort((a, b) => Number(a) - Number(b))) {
        const cell = row[p];
        for (const e of [cell, cell?.odd, cell?.even]) if (e?.subject && !order.has(e.subject)) order.set(e.subject, k++);
      }
    }
  }
  return (name) => order.get(name) ?? 999;
}

export const { addDays, weekdayOf, mondayOf, compareDate, eachDay } = dates;
