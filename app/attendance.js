// 缺曠 .xls 接到網頁（DESIGN.md §5〈缺曠統計〉、docs/IMPORT.md §6）。純函式，畫面與測試共用。
// - 存檔只放工作表原始格子（data.attendance.imports[].rows），每次都重新解析與驗算，路徑 B 才有原始資料可核對。
// - 一份檔案的班級和之前匯入的重疊時，取代舊的那份（學校匯出通常是學期至今的累計），避免重複計算。
// - 驗算沒過：這份檔案的學生全部「待驗算」，不把任何計入節數交給每科計算，也不出報告。
// - 同一節手動登記和匯入檔都有：以匯入檔為準，手動那筆不送進計算（畫面會列出筆數）。
import { parseAttendanceXls, parseAttendanceRows, analyzeAttendance, toEngineAbsences, reconcileWithEngine } from '../src/attendance/index.js';
import { uid } from './model.js';

/** 讀 .xls → 預覽用的結果（還沒存） */
export function readAttendanceFile(buffer, fileName = '') {
  const parsed = parseAttendanceXls(buffer, { fileName });
  const imp = { id: null, fileName, rows: parsed.rows, date1904: !!parsed.workbook?.date1904, sheetName: parsed.preview.sheetName ?? null };
  return { imp, analysis: analyzeAttendance(parsed) };
}

const memo = new WeakMap();
/** 已存的一份匯入 → analyzeAttendance 的結果（同一份只算一次；重新開檔後再算一次） */
export function analysisOf(imp) {
  let a = memo.get(imp);
  if (!a) {
    const preview = parseAttendanceRows(imp.rows, { date1904: imp.date1904, fileName: imp.fileName, sheetName: imp.sheetName });
    a = analyzeAttendance({ rows: imp.rows, preview });
    memo.set(imp, a);
  }
  return a;
}

const norm = (s) => String(s ?? '').replace(/\s+/g, '');
const sameClass = (c, st) => [st.className, st.classCode].filter(Boolean).some((n) => norm(n) === norm(c.name) || norm(n) === norm(c.classKey) || norm(c.name).startsWith(norm(n)) && norm(n).length >= 3);

/**
 * 缺曠檔的學生 → 名單上的學生。先用學號（全校唯一才算），再用班級＋座號。
 * @returns {Map<string, { cls, student, nameDiffers: boolean }>} key＝缺曠檔的學生鍵
 */
export function matchStudents(data, analysis) {
  const out = new Map();
  const all = data.classes.flatMap((c) => (c.students ?? []).map((s) => ({ c, s })));
  for (const { student: st } of analysis.attendance.students) {
    let hit = null;
    if (st.studentNo) {
      const h = all.filter(({ s }) => String(s.studentNo ?? '') === String(st.studentNo));
      if (h.length === 1) hit = h[0];
    }
    if (!hit && st.seat) {
      const h = all.filter(({ c, s }) => sameClass(c, st) && Number(s.seat) === Number(st.seat));
      if (h.length === 1) hit = h[0];
    }
    if (hit) out.set(st.key, { cls: hit.c, student: hit.s, nameDiffers: !!st.name && !!hit.s.name && norm(st.name) !== norm(hit.s.name) });
  }
  return out;
}

/** 這份匯入涵蓋哪些班（名單上的班 id） */
function classIdsOf(data, analysis) {
  return new Set([...matchStudents(data, analysis).values()].map((m) => m.cls.id));
}

/** 預覽：對到名單幾人、名單沒有幾人、會取代哪些舊的匯入 */
export function importSummary(data, analysis) {
  const m = matchStudents(data, analysis);
  const unmatched = analysis.attendance.students.filter((s) => !m.has(s.student.key)).map((s) => s.student);
  const nameDiffers = [...m.entries()].filter(([, v]) => v.nameDiffers).map(([k, v]) => ({ key: k, roster: v.student.name, file: analysis.attendance.students.find((s) => s.student.key === k)?.student.name }));
  const ids = new Set([...m.values()].map((v) => v.cls.id));
  const replaces = (data.attendance?.imports ?? []).filter((imp) => [...classIdsOf(data, analysisOf(imp))].some((id) => ids.has(id)));
  return { matched: m.size, unmatched, nameDiffers, classes: data.classes.filter((c) => ids.has(c.id)), replaces };
}

/** 存入一份缺曠匯入；和舊的匯入班級重疊時取代舊的 */
export function applyAttendanceImport(data, imp, analysis, { now = new Date().toISOString(), id = uid('att') } = {}) {
  const { replaces } = importSummary(data, analysis);
  const drop = new Set(replaces.map((x) => x.id));
  const saved = { ...imp, id, importedAt: now };
  memo.set(saved, analysis);   // 預覽已解析過，不用再算
  data.attendance = { ...(data.attendance ?? {}), imports: [...(data.attendance?.imports ?? []).filter((x) => !drop.has(x.id)), saved] };
  return { replaced: replaces.length };
}

/**
 * 某班的缺曠匯入結果。
 * @returns {{
 *   students: Array<{ student, att, verified, importId }>,  // 名單上、缺曠檔有資料的學生（不分是否被統計）
 *   absences: Array,          // 要交給每科計算的計入缺席（只含被統計、驗算通過的學生）
 *   pending: Map<string,string>, // 學生 id → 待驗算原因
 *   covered: Set<string>,     // 學生|日期|節次：匯入檔有記錄的格（手動登記的同一節不再送）
 *   imports: Array<{ imp, analysis }>,
 * }}
 */
export function attendanceFor(data, cls, trackedIds) {
  const res = { students: [], absences: [], pending: new Map(), covered: new Set(), imports: [] };
  for (const imp of data.attendance?.imports ?? []) {
    const analysis = analysisOf(imp);
    const m = matchStudents(data, analysis);
    const mine = [...m.entries()].filter(([, v]) => v.cls.id === cls.id);
    if (!mine.length) continue;
    res.imports.push({ imp, analysis });
    const byKey = new Map(analysis.attendance.students.map((s) => [s.student.key, s]));
    let sendable = null, blockReason = null;
    if (!analysis.verification.ok) blockReason = '缺曠驗算兩條路徑不一致';
    else {
      try { sendable = toEngineAbsences(analysis, { studentIdOf: (st) => m.get(st.key)?.student.id ?? null }); } catch (e) { blockReason = e.message; }
    }
    for (const [key, { student }] of mine) {
      const att = byKey.get(key);
      res.students.push({ student, att, verified: !!att?.verified && !blockReason, importId: imp.id });
      for (const r of att?.records ?? []) res.covered.add(`${student.id}|${r.date}|${r.period}`);
      if (!trackedIds.has(student.id)) continue;
      if (blockReason || !att?.verified) res.pending.set(student.id, blockReason ?? '這位學生的缺曠驗算不一致');
    }
    if (sendable) {
      const ok = new Set(mine.map(([, v]) => v.student.id).filter((id) => trackedIds.has(id) && !res.pending.has(id)));
      res.absences.push(...sendable.filter((a) => ok.has(a.studentId)));
    }
  }
  return res;
}

/** 計算後核對：交出去的計入缺席，每科計算都收到了（reconcileWithEngine）；沒收到的學生改成待驗算 */
export function reconcileAttendance(att, result) {
  if (!att.absences.length) return { ok: true, issues: [] };
  const r = reconcileWithEngine(att.absences, result);
  if (!r.ok) {
    const bad = new Set(r.issues.map((i) => att.absences.find((a) => a.id === i.id)?.studentId).filter(Boolean));
    for (const id of bad) att.pending.set(id, '每科計算沒有收到全部的計入缺席');
  }
  return r;
}
