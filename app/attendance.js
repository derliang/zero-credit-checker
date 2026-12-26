// 缺曠 .xls 接到網頁（DESIGN.md §5〈缺曠統計〉、docs/IMPORT.md §6）。純函式，畫面與測試共用。
// - 存檔只放工作表原始格子（data.attendance.imports[].rows），每次都重新解析與驗算，路徑 B 才有原始資料可核對。
// - 同一班再匯入一份：依日期範圍合併（使用者 2026-12-14 裁示）——新檔只取代該班在新檔最早日～最晚日（含端點）內的舊紀錄，
//   範圍外保留；範圍內沒出現在新檔的學生，舊紀錄一樣移除。合併結果每次從各份原始格子推導（src/attendance/merge.js）。
// - 驗算兩層：每份檔案自己的兩條路徑，以及合併後的兩條路徑（merge-verify.js）。任一層沒過：相關學生「待驗算」，
//   不把計入節數交給每科計算，也不出報告。
// - 同一節手動登記和匯入檔都有：以匯入檔為準，手動那筆不送進計算（畫面會列出筆數）。
import {
  parseAttendanceXls, parseAttendanceRows, analyzeAttendance, buildAttendance, toEngineAbsences, reconcileWithEngine, normalizeRules,
  mergeSources, coverRanges, inRange, cellKey, verifyMerged,
} from '../src/attendance/index.js';
import { eachDay } from '../src/date.js';
import { periodKey } from '../src/schedule.js';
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
    a = analyzeAttendance({ rows: imp.rows, preview, date1904: !!imp.date1904 });
    memo.set(imp, a);
  }
  return a;
}

const norm = (s) => String(s ?? '').replace(/\s+/g, '');
/**
 * 缺曠檔寫的班級 → 名單上的班。先找班名（或班級代號）完全相同的；沒有才用開頭比對，
 * 而且名單班名在檔案班名後面的那個字不能是數字（「高一1」不會對到「高一10」，與調課單 matchOfficialClass 同一規則）。
 */
export function classesOfFile(classes, st) {
  const names = [st.className, st.classCode].filter(Boolean).map(norm).filter(Boolean);
  const exact = classes.filter((c) => names.some((n) => n === norm(c.name) || n === norm(c.classKey)));
  if (exact.length) return exact;
  return classes.filter((c) => names.some((n) => {
    const full = norm(c.name);
    return n.length >= 3 && full.startsWith(n) && !/^\d/.test(full.slice(n.length));
  }));
}

/** 比對用的學號：去空白；純數字的去掉前導零（Excel 可能把學號存成數字） */
export const noOf = (v) => { const t = norm(v); return /^\d+$/.test(t) ? t.replace(/^0+(?=\d)/, '') : t; };

// ---------------------------------------------------------------- 姓名改正（#131）
// 缺曠檔的造字、擴充字可能解成別的字。使用者改過一次就記在 data.nameFixes：{ 鍵: { from: 檔案解出的姓名, to: 正確姓名 } }。
// 只記在那一個人身上（不做全域換字，避免把別人正確的字換掉）；檔案姓名和 from 不同時（例如學校系統改好了）就照檔案。

/** 記住改正用的鍵：有學號用學號，否則班級＋座號；都沒有回傳 null */
export function nameKey(st) {
  const no = noOf(st.studentNo);
  if (no) return `no:${no}`;
  const cls = norm(st.className || st.classCode);
  return cls && Number(st.seat) > 0 ? `seat:${cls}#${Number(st.seat)}` : null;
}

/** 缺曠檔的姓名 → 記住的正確姓名（沒改過就原樣） */
export function fixedName(data, st) {
  const fix = data.nameFixes?.[nameKey(st)];
  return fix && norm(fix.from) === norm(st.name) ? fix.to : st.name;
}

/** 記住一筆改正；to 和 from 相同就是取消。只換掉 data.nameFixes，不改原物件 */
export function rememberName(data, key, from, to) {
  if (!key || !from || !to) return;
  const fixes = { ...(data.nameFixes ?? {}) };
  if (from === to) delete fixes[key];
  else fixes[key] = { from, to };
  data.nameFixes = fixes;
}

/** 在名單上改姓名時呼叫：舊姓名來自缺曠檔（或之前改正過）就一併記住 */
export function rememberNameEdit(data, student, newName) {
  const no = noOf(student.studentNo);
  if (!no || !newName || newName === student.name) return;
  const key = `no:${no}`;
  const old = data.nameFixes?.[key];
  if (old) { rememberName(data, key, old.from, newName); return; }
  const fromFile = (data.attendance?.imports ?? []).some((imp) => analysisOf(imp).attendance.students
    .some(({ student: st }) => noOf(st.studentNo) === no && norm(st.name) === norm(student.name)));
  if (fromFile) rememberName(data, key, student.name, newName);
}

/**
 * 名單上同一個學號有好幾筆時挑哪一筆：先看缺曠檔寫的班級，再看有統計的班（轉班後舊班名單還留著）。
 * 剩下的都在同一班＝名單重複輸入同一人：姓名相同優先，再看座號，仍相同就固定取第一筆。
 * 不同班或姓名不同而分不出來時回傳 null（列在「對不到」，不猜）。
 */
function pickSameNo(hits, inFile, st) {
  const narrow = (list, f) => { const x = list.filter(f); return x.length ? x : list; };
  let h = narrow(hits, ({ c }) => inFile.has(c));
  h = narrow(h, ({ c }) => c.scope !== 'none');
  if (h.length > 1 && st.name) h = narrow(h, ({ s }) => norm(s.name) === norm(st.name));
  if (h.length > 1 && st.seat) h = narrow(h, ({ s }) => Number(s.seat) === Number(st.seat));
  const one = h.every(({ c, s }) => c === h[0].c && norm(s.name) === norm(h[0].s.name));
  return one ? h[0] : null;
}

/**
 * 缺曠檔的學生 → 名單上的學生。先用學號；檔案或名單沒有學號時才用班級＋座號。
 * 兩邊都有學號而且不同＝不同人，座號相同也不配對（轉出後座號遞補）。
 * @returns {Map<string, { cls, student, nameDiffers: boolean }>} key＝缺曠檔的學生鍵
 */
export function matchStudents(data, analysis) {
  const out = new Map();
  const all = data.classes.flatMap((c) => (c.students ?? []).map((s) => ({ c, s })));
  for (const { student: st } of analysis.attendance.students) {
    const inFile = new Set(classesOfFile(data.classes, st));
    let hit = null;
    const no = noOf(st.studentNo);
    const same = no ? all.filter(({ s }) => noOf(s.studentNo) === no) : [];
    if (same.length) hit = pickSameNo(same, inFile, st);
    else if (st.seat) {
      const h = all.filter(({ c, s }) => inFile.has(c) && Number(s.seat) === Number(st.seat) && !(no && noOf(s.studentNo)));
      if (h.length === 1) hit = h[0];
    }
    if (hit) out.set(st.key, { cls: hit.c, student: hit.s, nameDiffers: !!st.name && !!hit.s.name && norm(fixedName(data, st)) !== norm(hit.s.name) });
  }
  return out;
}

/** 缺曠檔的學生 → 合併要用的歸屬（who，見 src/attendance/merge.js） */
function whoOf(data, analysis) {
  const matched = matchStudents(data, analysis);
  const who = new Map();
  for (const { student: st } of analysis.attendance.students) {
    const m = matched.get(st.key);
    const inFile = classesOfFile(data.classes, st);
    const fileClass = inFile.length === 1 ? inFile[0].id : null;
    who.set(st.key, {
      sid: m?.student.id ?? null,
      ownerClass: m?.cls.id ?? fileClass,
      // 蓋掉哪一班的範圍看檔案寫的班級：轉班生混在舊班的檔案裡，不能因此蓋掉新班的紀錄
      coverClass: fileClass ?? m?.cls.id ?? null,
    });
  }
  return who;
}

function sourceOf(data, imp, analysis) {
  return { imp, analysis, preview: analysis.preview, attendance: analysis.attendance, rows: imp?.rows, date1904: !!imp?.date1904, who: whoOf(data, analysis) };
}

// 合併結果快取（Issue #62）：全校合併＋驗算很重，計算、畫面、流程導覽每次都會呼叫。
// 以匯入清單陣列為鍵；另核對「每份匯入的物件」與「名單上影響對名單的欄位（班 id、班名、班級代號、是否統計、學生 id、座號、學號、姓名）」，
// 任何一項變了（換掉陣列、陣列內增刪、改名單）就重算。每份匯入的原始格子視為存入後不再改（analysisOf 同樣假設）。
// 結果是共用的：呼叫端只能讀，不能改。
const mergedMemo = new WeakMap();   // imports 陣列 → { sig, result }
const impSerial = new WeakMap();
let impSeq = 0;
const impId = (imp) => impSerial.get(imp) ?? (impSerial.set(imp, ++impSeq), impSeq);
function mergeSignature(data, imports) {
  const roster = (data.classes ?? []).map((c) => [c.id, c.name, c.classKey, c.scope === 'none' ? 'x' : '', ...(c.students ?? []).map((s) => `${s.id}:${s.seat ?? ''}:${s.studentNo ?? ''}:${s.name ?? ''}`)].join('\u0001'));
  return `${imports.map(impId).join(',')}\u0002${roster.join('\u0002')}`;
}

/** 缺曠匯入有沒有變（計算快取用）：匯入清單與全校名單上影響對名單的欄位 */
export function attendanceSignature(data) {
  const imports = data.attendance?.imports ?? [];
  return imports.length ? mergeSignature(data, imports) : '';
}

/** 全部匯入合併後的結果＋合併驗算（同一份資料只算一次，見上方快取說明） */
export function mergedAttendance(data) {
  const imports = data.attendance?.imports ?? [];
  const sig = mergeSignature(data, imports);
  const hit = mergedMemo.get(imports);
  if (hit && hit.sig === sig) return hit.result;
  const sources = imports.map((imp) => sourceOf(data, imp, analysisOf(imp)));
  const merged = mergeSources(sources);
  const result = { sources, merged, check: verifyMerged(sources, merged, normalizeRules()) };
  if (data.attendance?.imports) mergedMemo.set(imports, { sig, result });
  return result;
}

/**
 * 預覽：對到名單幾人、名單沒有幾人、依日期範圍會取代什麼、合併後驗算。
 * @param imp 預覽中還沒存的那份（合併驗算要原始格子）
 */
export function importSummary(data, analysis, imp) {
  const m = matchStudents(data, analysis);
  const unmatched = analysis.attendance.students.filter((s) => !m.has(s.student.key)).map((s) => s.student);
  const nameDiffers = [...m.entries()].filter(([, v]) => v.nameDiffers).map(([k, v]) => {
    const st = analysis.attendance.students.find((s) => s.student.key === k)?.student;
    return { key: k, roster: v.student.name, file: st?.name, fixKey: st ? nameKey(st) : null };
  });
  const ids = new Set([...m.values()].map((v) => v.cls.id));

  const before = mergedAttendance(data);
  const next = sourceOf(data, imp, analysis);
  const sources = [...before.sources, next];
  const after = mergeSources(sources);
  const ranges = coverRanges(next);
  const inNew = new Set([...next.who.values()].map((w) => w.sid).filter(Boolean));
  const roster = new Map(data.classes.flatMap((c) => (c.students ?? []).map((s) => [s.id, s])));

  // 依日期範圍取代的明細（只算對得到名單、目前生效的舊紀錄）
  const plan = data.classes.filter((c) => ranges.has(c.id)).map((c) => {
    const range = ranges.get(c.id);
    const old = [...before.merged.records.values()].filter((r) => r.coverClass === c.id);
    const inside = old.filter((r) => inRange(range, r.date));
    const cleared = inside.filter((r) => r.date < range.from || r.date > range.to).length;   // 使用者勾了「一併清掉」的範圍外舊紀錄
    const now = (r) => after.records.get(cellKey(r.sid, r.date, r.period));
    const absent = new Map();
    for (const r of inside) if (!inNew.has(r.sid)) absent.set(r.sid, (absent.get(r.sid) ?? 0) + 1);
    return {
      classId: c.id, name: c.name, from: range.from, to: range.to,
      kept: old.length - inside.length,
      cleared,
      replaced: inside.length,
      removed: inside.filter((r) => !now(r)).length,
      changed: inside.filter((r) => now(r) && now(r).code !== r.code).length,
      added: [...after.records.values()].filter((r) => r.coverClass === c.id && inRange(range, r.date) && !before.merged.records.has(cellKey(r.sid, r.date, r.period))).length,
      absent: [...absent].map(([sid, count]) => ({ student: roster.get(sid), count })),
    };
  });
  const replaces = before.sources.filter((src) => src.preview.rowDates.some((r) => inRange(ranges.get(src.who.get(r.studentKey)?.coverClass), r.date))).map((src) => src.imp);
  const mergedCheck = imp?.rows ? verifyMerged(sources, after, normalizeRules()) : null;
  return { matched: m.size, unmatched, nameDiffers, classes: data.classes.filter((c) => ids.has(c.id)), replaces, plan, mergedCheck };
}

/** 這個檔對每班涵蓋的日期範圍（不含 clears） */
export function fileRanges(data, analysis, imp) {
  return coverRanges(sourceOf(data, { ...imp, clears: undefined }, analysis));
}

/**
 * 重新匯入「更正後」的檔時，最早或最晚那天的紀錄若已銷掉，新檔的範圍會變窄，那幾天的舊紀錄會留下。
 * 找出這種可能：和新檔範圍重疊的舊匯入，有超出新檔範圍、目前仍生效的紀錄。只回報，清不清由使用者決定。
 * 之後匯入、和新檔不重疊的其他檔涵蓋的日期不算（那是另一段資料）。
 * @param others 同一批其他檔的 fileRanges：它們涵蓋的日期也不算
 * @returns {Array<{ classId, name, from, to, dates: string[], recordDates: string[], records: number, files: string[] }>}
 */
export function staleOutside(data, analysis, imp, others = []) {
  if (!(data.attendance?.imports ?? []).length) return [];
  const { sources, merged } = mergedAttendance(data);
  const out = [];
  for (const [cls, range] of fileRanges(data, analysis, imp)) {
    const ranges = sources.map((s) => coverRanges(s).get(cls));
    const overlaps = ranges.map((r) => !!r && r.from <= range.to && r.to >= range.from);
    const mine = ranges.filter((r, i) => overlaps[i]);
    if (!mine.length) continue;
    const from = mine.map((r) => r.from).sort()[0];
    const to = mine.map((r) => r.to).sort().at(-1);
    const keep = (d) => inRange(range, d) || others.some((o) => inRange(o.get(cls), d)) || ranges.some((r, i) => !overlaps[i] && inRange(r, d));
    const dates = eachDay(from, to).filter((d) => !keep(d));
    const set = new Set(dates);
    const hit = [...merged.records.values()].filter((r) => r.coverClass === cls && set.has(r.date));
    if (!hit.length) continue;
    out.push({
      classId: cls, name: data.classes.find((c) => c.id === cls)?.name ?? '', from: range.from, to: range.to, dates,
      recordDates: [...new Set(hit.map((r) => r.date))].sort(), records: hit.length,
      files: [...new Set(hit.map((r) => sources[r.sourceIndex].imp.fileName))],
    });
  }
  return out;
}

/** 舊的那份是否整份都被新的範圍蓋掉（蓋掉了就不用再存） */
function fullyCovered(old, ranges) {
  const rows = old.preview.rowDates;
  if (!rows.length) return false;
  if (!rows.every((r) => inRange(ranges.get(old.who.get(r.studentKey)?.coverClass), r.date))) return false;
  // 舊檔自己蓋掉更舊紀錄的範圍也要在新範圍內，否則拿掉它會讓更舊的紀錄跑回來
  return [...coverRanges(old)].every(([cls, r]) => [...eachDay(r.from, r.to), ...(r.extra ?? [])].every((d) => inRange(ranges.get(cls), d)));
}

/**
 * 存入一份缺曠匯入；整份被新範圍蓋掉的舊匯入移除，其餘保留（合併時只略過範圍內的紀錄）。
 * 新檔驗算沒過（自己的兩條路徑或合併後驗算）時不移除任何舊匯入：舊資料仍被新檔範圍遮住、相關學生待驗算，
 * 但刪掉新檔就能復原。
 */
export function applyAttendanceImport(data, imp, analysis, { now = new Date().toISOString(), id = uid('att') } = {}) {
  const { plan, mergedCheck } = importSummary(data, analysis, imp);
  const { sources } = mergedAttendance(data);
  const ranges = coverRanges(sourceOf(data, imp, analysis));
  const trusted = analysis.verification?.ok === true && mergedCheck?.ok !== false;
  const drop = new Set(trusted ? sources.filter((src) => fullyCovered(src, ranges)).map((src) => src.imp.id) : []);
  const saved = { ...imp, id, importedAt: now };
  memo.set(saved, analysis);   // 預覽已解析過，不用再算
  data.attendance = { ...(data.attendance ?? {}), imports: [...(data.attendance?.imports ?? []).filter((x) => !drop.has(x.id)), saved] };
  const sum = (k) => plan.reduce((n, p) => n + p[k], 0);
  return { replaced: drop.size, records: { replaced: sum('replaced'), removed: sum('removed'), kept: sum('kept') } };
}

/**
 * 某班的缺曠匯入結果（多份合併後）。
 * @returns {{
 *   students: Array<{ student, att, verified, countedB, mismatches }>,  // 名單上、缺曠檔有這個人的學生（不分是否被統計）
 *   absences: Array,          // 要交給每科計算的計入缺席（只含被統計、驗算通過的學生）
 *   others: Array,            // 不交給計算的其他紀錄（病假、公假、遲到等），只供報告列出（#130）
 *   pending: Map<string,string>, // 學生 id → 待驗算原因
 *   covered: Set<string>,     // 學生|日期|節次：合併後有記錄的格（手動登記的同一節不再送）
 *   imports: Array<{ imp, analysis }>,
 * }}
 */
/** 缺曠匯入的時間戳（「調課單都已匯入」的確認用：有新的匯入就要重新確認） */
export const importStamps = (imports) => (imports ?? []).map((i) => i.importedAt ?? i.id);

export function attendanceFor(data, cls, trackedIds) {
  const all = data.attendance?.imports ?? [];
  const res = { students: [], absences: [], others: [], pending: new Map(), covered: new Set(), imports: [], coverOf: new Map(), stamps: importStamps(all) };
  if (!all.length) return res;
  const { sources, merged, check } = mergedAttendance(data);
  const rules = normalizeRules();
  const roster = new Map((cls.students ?? []).map((s) => [s.id, s]));

  // 每份檔案自己能不能用
  const blockOf = sources.map(({ analysis }) => {
    if (!analysis.verification.ok) return '缺曠驗算兩條路徑不一致';
    try { toEngineAbsences(analysis); return null; } catch (e) { return e.message; }
  });

  const bySid = new Map();   // sid → { info, live: Set<匯入序> }
  sources.forEach((src, i) => {
    let mine = false;
    const datesOf = new Map();
    for (const r of src.preview.rowDates) (datesOf.get(r.studentKey) ?? datesOf.set(r.studentKey, []).get(r.studentKey)).push(r.date);
    for (const { student: st } of src.attendance.students) {
      const sid = src.who.get(st.key)?.sid;
      if (!roster.has(sid)) continue;
      mine = true;
      if (!bySid.has(sid)) bySid.set(sid, { info: st, live: new Set() });
      const e = bySid.get(sid);
      e.info = st;
      // 這份對這位學生還有效：有任何一列沒被更新的匯入蓋掉（看這份檔案所屬的班，見 merge.js）
      const fileClass = src.who.get(st.key).coverClass;
      if ((datesOf.get(st.key) ?? []).some((date) => !merged.ranges.slice(i + 1).some((m) => inRange(m.get(fileClass), date)))) e.live.add(i);
    }
    if (mine) res.imports.push({ imp: src.imp, analysis: src.analysis });
  });
  const recordsOf = new Map();
  for (const r of merged.records.values()) {
    if (!bySid.has(r.sid)) continue;
    if (!recordsOf.has(r.sid)) recordsOf.set(r.sid, []);
    recordsOf.get(r.sid).push({ ...r, studentKey: r.sid, duplicate: false, file: sources[r.sourceIndex].imp.fileName });
    bySid.get(r.sid).live.add(r.sourceIndex);
  }
  // 舊紀錄只被驗算沒過的檔案蓋掉：移除本身不可信
  for (const r of merged.removed) if (bySid.has(r.sid) && r.coveredBy.every((j) => blockOf[j])) bySid.get(r.sid).live.add(r.coveredBy.at(-1));

  // 每位學生被缺曠檔涵蓋的日期範圍（手動登記落在範圍內就以缺曠檔為準）：
  // - 本班的檔涵蓋全班，沒出現在檔案裡的學生也算（那幾天沒有缺曠；使用者 2026-12-25 裁示）。驗算沒過的檔不能這樣推論
  // - 出現在別班檔案裡的學生（轉班生）另加那一班的範圍
  sources.forEach((src, i) => {
    const add = (sid, r) => (res.coverOf.get(sid) ?? res.coverOf.set(sid, []).get(sid)).push(r);
    const own = blockOf[i] ? null : merged.ranges[i].get(cls.id);
    if (own) for (const sid of roster.keys()) add(sid, own);
    for (const w of src.who.values()) {
      const r = w.sid && roster.has(w.sid) ? merged.ranges[i].get(w.coverClass) : null;
      if (r && r !== own) add(w.sid, r);
    }
  });
  for (const [sid, { info, live }] of bySid) {
    const student = roster.get(sid);
    const [att] = buildAttendance({ students: [{ ...info, key: sid }], records: recordsOf.get(sid) ?? [] }, rules).students;
    const bad = [...live].filter((i) => blockOf[i]);
    let reason = bad.length ? blockOf[bad[0]] : null;
    const mismatches = [
      ...check.mismatches.filter((x) => x.sid === sid || x.sid == null),
      ...[...live].flatMap((i) => sources[i].analysis.verification.mismatches.filter((x) => sources[i].who.get(x.studentKey)?.sid === sid)),
    ];
    if (!reason && (check.studentOk.get(sid) === false || check.mismatches.some((x) => x.sid == null))) reason = '缺曠合併後兩條路徑不一致';
    let sendable = [];
    if (!reason) {
      try { sendable = toEngineAbsences({ verification: { ok: true }, attendance: { rules, students: [att] } }, { studentIdOf: () => sid }); } catch (e) { reason = e.message; }
    }
    att.verified = !reason;
    res.students.push({ student, att, verified: !reason, countedB: check.countedB.get(sid) ?? 0, mismatches });
    for (const r of att.records) res.covered.add(`${sid}|${r.date}|${r.period}`);
    if (!trackedIds.has(sid)) continue;
    if (reason) res.pending.set(sid, reason);
    else {
      res.absences.push(...sendable);
      const sent = new Set(sendable.map((a) => cellKey(sid, a.date, a.period)));
      res.others.push(...att.records.filter((r) => !sent.has(cellKey(sid, r.date, r.period)))
        .map((r) => ({ id: `att-${sid}-${r.date}-${r.period}`, studentId: sid, date: r.date, period: r.period, type: r.type, typeLabel: r.typeLabel, code: r.code })));
    }
  }
  return res;
}
/**
 * 病假、公假、遲到等不交給每科計算的紀錄：照實際課表標上科目，放在 st.otherRecords，只供證據報告與預警單列出（#130）。
 * 不動 st.absences，所以節數、判定、曠課累計、統計與核對都不受影響。學期外的不列。
 */
export function attachOtherRecords(att, result) {
  const { startDate, endDate } = result.meta.semester;
  const countedPeriods = new Set(result.meta.countedPeriods);
  const credited = new Set(result.subjects.map((s) => s.subject));
  for (const st of result.students ?? []) {
    const taken = new Set((st.absences ?? []).map((a) => `${a.date}#${a.period}`));
    st.otherRecords = att.others.filter((r) => r.studentId === st.student.id && r.date >= startDate && r.date <= endDate).map((r) => {
      const period = periodKey(r.period);
      const slot = result.schedule.days.get(r.date)?.get(period);
      const status = !countedPeriods.has(period) ? 'non_counted_period' : !slot ? 'no_class' : !credited.has(slot.subject) ? 'non_credit' : 'not_counted_type';
      return {
        id: r.id, date: r.date, period, type: r.type, typeLabel: r.typeLabel, status,
        subject: slot?.subject ?? null, teacher: slot?.teacher ?? null, slotOrigin: slot?.origin ?? null, move: slot?.move ?? null,
        majorEvent: false, note: '', source: '缺曠匯入', deductions: [], counted: { narrow: false, broad: false, loose: false },
      };
    }).filter((r) => !taken.has(`${r.date}#${r.period}`));
  }
}

/** 計算後核對：交出去的計入缺席，每科計算都收到了（reconcileWithEngine）；沒收到的學生改成待驗算 */
export function reconcileAttendance(att, result) {
  if (!att.absences.length) return { ok: true, issues: [], notices: [] };
  const r = reconcileWithEngine(att.absences, result);
  const sidOf = (i) => att.absences.find((a) => a.id === i.id)?.studentId;
  if (!r.ok) {
    for (const id of new Set(r.issues.map(sidOf).filter(Boolean))) att.pending.set(id, '每科計算沒有收到全部的計入缺席');
  }
  // 學期外的計入缺曠：不擋（整學年匯出檔會有其他學期的紀錄），記下日期供畫面提示；每科計算另有「absence_outside_semester」異常
  att.outsideSemester = new Map();
  for (const i of r.notices ?? []) {
    const a = att.absences.find((x) => x.id === i.id);
    if (a) (att.outsideSemester.get(a.studentId) ?? att.outsideSemester.set(a.studentId, new Set()).get(a.studentId)).add(a.date);
  }
  return r;
}
