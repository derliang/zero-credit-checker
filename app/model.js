// 資料模型：存檔的資料結構、預設值、組成計算引擎的輸入。
import { DEFAULT_MODE_RULES, MARK_TYPES, computeClass, dates } from '../src/index.js';

// 2：三種節數算法定案（2026-12-11）。新增始業式、休業式扣除類別；表定上課節數零星週算整週。
export const DATA_VERSION = 2;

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
      weekRule: 'whole',           // 'whole'（零星週算整週，預設）| 'count'（指定週數）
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

/**
 * 舊存檔遷移（第 1 版 → 第 2 版，2026-12-11 三種節數算法定案）：
 * - 扣除勾選：使用者原本的勾選保留；新類別「始業式」「休業式」補勾到應上課節數、實際上課節數（依定案預設）。
 * - 零星週：舊預設「零星週只算實際節數」（partialActual）已被推翻，改為整週；「指定週數」保留。
 */
export function migrateSettings(settings, fromVersion) {
  const s = { ...settings };
  if (fromVersion < 2) {
    if (s.modeRules) {
      const mr = { ...s.modeRules };
      for (const m of ['narrow', 'broad']) {
        const list = [...(mr[m] ?? [])];
        for (const t of ['opening', 'closing']) if (!list.includes(t)) list.push(t);
        mr[m] = list;
      }
      s.modeRules = mr;
    }
    if (s.weekRule !== 'count') s.weekRule = 'whole';
  }
  return s;
}

/** 舊資料補齊欄位，並依 dataVersion 遷移 */
export function normalizeData(d) {
  const base = emptyData();
  const from = Number.isInteger(d.dataVersion) ? d.dataVersion : 1;
  const settings = migrateSettings(d.settings ?? {}, from);
  const out = { ...base, ...d, dataVersion: DATA_VERSION, settings: { ...base.settings, ...settings }, semester: { ...base.semester, ...(d.semester ?? {}) } };
  out.settings.modeRules = { ...base.settings.modeRules, ...(settings.modeRules ?? {}) };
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
    weekRule: 'whole',   // 表定上課節數：零星週算整週（2026-12-11 定案）；指定週數時由 semester.weekCount 決定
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
