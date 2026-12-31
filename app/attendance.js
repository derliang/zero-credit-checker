// 缺曠檔（.xls、.xlsx、.xlsm）接到網頁（DESIGN.md §5〈缺曠檢核〉、docs/IMPORT.md §6）。純函式，畫面與測試共用。
// - 存檔只放工作表原始格子（data.attendance.imports[].rows），每次都重新解析與驗算，路徑 B 才有原始資料可核對。
// - 同一班再匯入一份：依日期範圍合併（使用者 2026-12-14 裁示）——新檔只取代該班在新檔最早日～最晚日（含端點）內的舊紀錄，
//   範圍外保留；範圍內沒出現在新檔的學生，舊紀錄一樣移除。合併結果每次從各份原始格子推導（src/attendance/merge.js）。
// - 驗算兩層：每份檔案自己的兩條路徑，以及合併後的兩條路徑（merge-verify.js）。任一層沒過：相關學生「待驗算」，
//   不把計入節數交給每科計算，也不出報告。
// - 同一節手動登記和匯入檔都有：以匯入檔為準，手動那筆不送進計算（畫面會列出筆數）。
import {
  parseAttendanceXls, parseAttendanceFile, parseAttendanceWorkbook, parseAttendanceRows, analyzeAttendance, buildAttendance, toEngineAbsences, reconcileWithEngine, normalizeRules, configureAttendance,
  mergeSources, coverRanges, knownRanges, inRange, rawCellKey, verifyMerged, relevantRead,
} from '../src/attendance/index.js';
import { eachDay, localDay } from '../src/date.js';
import { periodKey } from '../src/schedule.js';
import { cleanStudentNo } from '../src/import/clean.js';
import { withClassCodes, classCodeHits, holidaysOf } from './classcodes.js';
import { classCodeRulesOf, classRulesOf, classWriting, codesOf, nameRuleOf, removeRule, ruleStamp, saveRule, studentRulesOf } from './rules.js';
import { uid } from './model.js';

/** 解析結果 → 預覽用的結果（還沒存） */
function previewOf(parsed, fileName) {
  const imp = { id: null, fileName, rows: parsed.rows, date1904: !!parsed.workbook?.date1904, sheetName: parsed.preview.sheetName ?? null, ...readOf(parsed) };
  // file＝只有讀活頁簿時才知道的事（隱藏列、刪除線、多張工作表…）：改清洗勾選重新解析時要帶著
  const file = { sheetCells: parsed.sheetCells, notes: parsed.preview.anomalies.filter((a) => FILE_NOTES.has(a.code)) };
  return { imp, analysis: { ...analyzeAttendance(parsed), file } };
}
const FILE_NOTES = new Set(['hidden_sheet', 'hidden_row', 'struck_cell', 'multiple_sheets', 'name_extended_chars']);
/** 有用到欄名、略過列規則才存在那一份匯入裡 */
const readOf = ({ headers = {}, skips = [] }) => ({ ...(Object.keys(headers).length ? { headers } : {}), ...(skips.length ? { skips } : {}) });

/**
 * 預覽改了勾選：用同一批原始格子重新解析。fillDown＝空白列沿用上一列；seatMatch＝學號對不到改用班級＋座號（#318）；
 * ruleOk＝這份檔案確認過的對應規則（ruleStamp）；picks＝只用在這份檔案的指定（#319）：
 *   { kind: 'class', match: 班級寫法, to: classKey } 或 { kind: 'student', classKey, match: 檔案學號, to: 名單學號 }
 * reading＝{ headers, skips }：欄名與略過列的讀法（沒給就照原本的）。改到讀不出欄位時會丟錯（err.needColumns）。
 */
export function withFixes(read, { fillDown = false, seatMatch = false, ruleOk = read.imp.ruleOk ?? [], picks = read.imp.picks ?? [], reading = null } = {}) {
  const now = readOf(read.imp);
  const next = reading ? readOf(relevantRead(read.imp.rows, reading)) : now;
  if (!!read.imp.fillDown === fillDown && !!read.imp.seatMatch === seatMatch && String(read.imp.ruleOk ?? []) === String(ruleOk)
    && JSON.stringify(read.imp.picks ?? []) === JSON.stringify(picks) && JSON.stringify(now) === JSON.stringify(next)) return read;
  const { fillDown: _f, seatMatch: _s, ruleOk: _r, picks: _p, headers: _h, skips: _k, ...base } = read.imp;
  const imp = { ...base, ...next, ...(fillDown ? { fillDown: true } : {}), ...(seatMatch ? { seatMatch: true } : {}), ...(ruleOk.length ? { ruleOk } : {}), ...(picks.length ? { picks } : {}) };
  return { ...read, imp, analysis: parseStored(imp, read.analysis.file) };
}

function parseStored(imp, file) {
  const preview = parseAttendanceRows(imp.rows, { date1904: imp.date1904, fileName: imp.fileName, sheetName: imp.sheetName, fillDown: !!imp.fillDown, headers: imp.headers, skips: imp.skips });
  if (file) preview.anomalies.unshift(...file.notes);
  const analysis = analyzeAttendance({ rows: imp.rows, preview, date1904: !!imp.date1904, fillDown: !!imp.fillDown, sheetCells: file?.sheetCells, headers: imp.headers, skips: imp.skips });
  return { ...analysis, seatMatch: !!imp.seatMatch, ruleOk: imp.ruleOk ?? [], picks: imp.picks ?? [], ...(file ? { file } : {}) };
}

/** 讀 .xls（同步）；reading＝{ headers, skips }（欄名與略過列規則） */
export const readAttendanceFile = (buffer, fileName = '', reading = {}) => previewOf(parseAttendanceXls(buffer, { fileName, ...reading }), fileName);

/** 讀缺曠檔：.xls、.xlsx、.xlsm 都可以（選檔、拖放、資料夾匯入走這裡） */
export const loadAttendanceFile = async (buffer, fileName = '', reading = {}) => previewOf(await parseAttendanceFile(buffer, { fileName, ...reading }), fileName);

/** 已經讀好的活頁簿（分辨檔案種類時讀過）→ 預覽 */
export const previewWorkbook = (wb, fileName = '', reading = {}) => previewOf(parseAttendanceWorkbook(wb, { fileName, ...reading }), fileName);

let memo = new WeakMap();
/**
 * 設定頁的「缺曠代碼對照」「計入節次範圍」（第 15 項）：設定變了就重新解析已存的缺曠檔（原始格子都留著）。
 * 計算快取（attendanceSignature）會先呼叫這裡。
 */
let configSig = '';
export function applyAttendanceConfig(settings = {}) {
  const sig = JSON.stringify([settings.attendanceCodes ?? {}, settings.countedPeriods ?? null]);
  if (sig === configSig) return sig;
  configSig = sig;
  configureAttendance({ codes: settings.attendanceCodes, countedPeriods: settings.countedPeriods });
  memo = new WeakMap();
  mergedMemo = new WeakMap();
  return sig;
}
/** 已存的一份匯入 → analyzeAttendance 的結果（同一份只算一次；重新開檔後再算一次） */
export function analysisOf(imp) {
  let a = memo.get(imp);
  if (!a) {
    a = parseStored(imp);
    memo.set(imp, a);
  }
  return a;
}

const norm = (s) => String(s ?? '').replace(/\s+/g, '');
/**
 * 缺曠檔寫的班級 → 名單上的班。先找班名（或班級代號）完全相同的；沒有才用開頭比對，
 * 而且名單班名在檔案班名後面的那個字不能是數字（「高一1」不會對到「高一10」，與調課單 matchOfficialClass 同一規則）。
 */
export const writingsOf = (st) => [st.className, st.classCode].filter(Boolean).map(classWriting).filter(Boolean);
/** @param {Map<string, object>} [aliases] 確認過的班名對應（寫法 → 班）；名單本身認得的寫法優先 */
export function classesOfFile(classes, st, aliases) {
  const names = writingsOf(st);
  const exact = classes.filter((c) => names.some((n) => n === classWriting(c.name) || n === norm(c.classKey)));
  if (exact.length) return exact;
  const prefix = classes.filter((c) => names.some((n) => {
    const full = classWriting(c.name);
    return n.length >= 3 && full.startsWith(n) && !/^\d/.test(full.slice(n.length));
  }));
  if (prefix.length || !aliases) return prefix;
  return [...new Set(names.map((n) => aliases.get(n)).filter(Boolean))];
}

/** 這份檔案適用的規則：本次指定（視為已確認）蓋過清單裡同一個寫法的規則 */
export function rulesFor(data, analysis, kind) {
  const once = (analysis.picks ?? []).filter((p) => p.kind === kind)
    .map((p) => ({ id: '本次指定', kind, scope: { file: 'attendance', ...(p.classKey ? { classKey: p.classKey } : {}) }, match: p.match, to: p.to, once: true }));
  const taken = new Set(once.map((r) => `${r.scope.classKey ?? ''}|${r.match}`));
  const saved = kind === 'class' ? classRulesOf(data) : kind === 'code' ? classCodeRulesOf(data) : studentRulesOf(data);
  return [...once, ...saved.filter((r) => !taken.has(`${r.scope.classKey ?? ''}|${r.match}`))];
}

/**
 * 班名對應規則（#319，改「哪一班」）套到這份檔案。why 為 null＝可以套用；否則不套用。
 * why：unconfirmed＝這份檔案還沒確認；seatover＝檔案的座號超過那班人數；known＝這個寫法名單本身就認得別班；
 *   target＝規則指的班不在名單上。
 * @returns {Map<string, { rule, cls, why: string|null }>} key＝classWriting 後的寫法
 */
export function classRuleHits(data, analysis) {
  const out = new Map();
  const rules = rulesFor(data, analysis, 'class');
  if (!rules.length) return out;
  const ok = new Set(analysis.ruleOk);
  for (const rule of rules) {
    const students = analysis.attendance.students.map((x) => x.student).filter((st) => writingsOf(st).includes(rule.match));
    if (!students.length) continue;
    const cls = data.classes.find((c) => c.classKey === rule.to) ?? null;
    const size = Math.max(cls?.students?.length ?? 0, ...(cls?.students ?? []).map((s) => Number(s.seat) || 0));
    const why = !cls ? 'target'
      : classesOfFile(data.classes, { className: rule.match }).some((c) => c !== cls) ? 'known'
        : size && students.some((st) => Number(st.seat) > size) ? 'seatover'
          : rule.once || ok.has(ruleStamp(rule)) ? null : 'unconfirmed';
    out.set(rule.match, { rule, cls, why });
  }
  return out;
}

/** 這份檔案的「學生 → 名單上的班」：含確認過的班名對應 */
export function classFinder(data, analysis) {
  const aliases = new Map([...classRuleHits(data, analysis)].filter(([, x]) => !x.why).map(([k, x]) => [k, x.cls]));
  return (st) => classesOfFile(data.classes, st, aliases);
}

/** 比對用的學號：去空白；純數字的去掉前導零（Excel 可能把學號存成數字） */
export const noOf = (v) => { const t = cleanStudentNo(v); return /^\d+$/.test(t) ? t.replace(/^0+(?=\d)/, '') : t; };

// ---------------------------------------------------------------- 姓名改正（#131）
// 缺曠檔的造字、擴充字可能解成別的字。使用者改過一次就記成一條 kind: 'name' 規則（app/rules.js）。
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
  const fix = nameRuleOf(data, nameKey(st));
  return fix && norm(fix.match) === norm(st.name) ? fix.to : st.name;
}

/** 記住一筆改正；to 和 from 相同就是取消 */
export function rememberName(data, key, from, to) {
  if (!key || !from || !to) return;
  if (from === to) removeRule(data, nameRuleOf(data, key)?.id);
  else saveRule(data, { kind: 'name', scope: { file: 'attendance', studentKey: key }, match: from, to });
}

/**
 * 匯入缺曠時確認「是同一人」：記住缺曠檔的寫法；導師輸入了別的正確姓名時，名單一併改名。
 * @param {{ fixKey, file, roster, classId, studentId }} diff importSummary().nameDiffers 的一列
 * @param {string} [typed] 導師輸入的正確姓名
 */
export function confirmSameName(data, diff, typed = '') {
  const name = typed.trim() || diff.roster;
  rememberName(data, diff.fixKey, diff.file, name);
  if (name === diff.roster) return;
  const student = data.classes.find((c) => c.id === diff.classId)?.students.find((s) => s.id === diff.studentId);
  if (student) student.name = name;
}

/** 在名單上改姓名時呼叫：舊姓名來自缺曠檔（或之前改正過）就一併記住 */
export function rememberNameEdit(data, student, newName) {
  const no = noOf(student.studentNo);
  if (!no || !newName || newName === student.name) return;
  const key = `no:${no}`;
  const old = nameRuleOf(data, key);
  if (old) { rememberName(data, key, old.match, newName); return; }
  const fromFile = (data.attendance?.imports ?? []).some((imp) => analysisOf(imp).attendance.students
    .some(({ student: st }) => noOf(st.studentNo) === no && norm(st.name) === norm(student.name)));
  if (fromFile) rememberName(data, key, student.name, newName);
}

/**
 * 名單上同一個學號有好幾筆時挑哪一筆：先看缺曠檔寫的班級，再看有檢核的班（轉班後舊班名單還留著）。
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
  // 名單先建索引（#175）：逐一掃全校名單的話，工作量是「檔案學生數 × 全校人數 × 匯入份數」
  const byNo = new Map();      // 學號 → [{ c, s, no }]
  const byClass = new Map();   // 班級 → [{ c, s, no }]
  for (const c of data.classes) {
    const list = (c.students ?? []).map((s) => ({ c, s, no: noOf(s.studentNo) }));
    byClass.set(c, list);
    for (const e of list) if (e.no) { if (byNo.has(e.no)) byNo.get(e.no).push(e); else byNo.set(e.no, [e]); }
  }
  const ruled = studentRuleHits(data, analysis);
  const classesFor = classFinder(data, analysis);
  for (const { student: st } of analysis.attendance.students) {
    const inFile = new Set(classesFor(st));
    let hit = null;
    const no = noOf(st.studentNo);
    const same = no ? byNo.get(no) ?? [] : [];
    const rule = ruled.get(st.key);
    if (same.length) hit = pickSameNo(same, inFile, st);
    // 有學生對應規則的號碼不再用座號猜：沒確認、被擋下就照看不懂處理
    else if (rule) hit = rule.why ? null : { c: rule.cls, s: rule.student };
    else if (no && st.seat && analysis.seatMatch) hit = seatCandidate(byClass, inFile, st);
    else if (st.seat) {
      const h = [...inFile].flatMap((c) => byClass.get(c) ?? []).filter((e) => Number(e.s.seat) === Number(st.seat) && !(no && e.no));
      if (h.length === 1) hit = h[0];
    }
    if (hit) out.set(st.key, { cls: hit.c, student: hit.s, nameDiffers: !!st.name && !!hit.s.name && norm(fixedName(data, st)) !== norm(hit.s.name) });
  }
  return out;
}

/**
 * 學生對應規則（#319，改「是誰」）套到這份檔案。why 為 null＝可以套用；否則不套用，cls／student 那一位暫停判定。
 * why：unconfirmed＝這份檔案還沒確認；name、class＝檔案的姓名、班級和名單不同；owned＝這個學號現在是名單上某位的；
 *   many＝一條以上的規則或寫法指到同一位；target＝規則指的那位不在名單上（沒有人可以暫停）。
 * @returns {Map<string, { rule, st, cls, student, why: string|null }>} key＝缺曠檔的學生鍵
 */
export function studentRuleHits(data, analysis) {
  const out = new Map();
  const rules = rulesFor(data, analysis, 'student');
  if (!rules.length) return out;
  const inFileNos = new Set(analysis.attendance.students.map((x) => noOf(x.student.studentNo)).filter(Boolean));
  const known = new Set(data.classes.flatMap((c) => (c.students ?? []).map((s) => noOf(s.studentNo))).filter(Boolean));
  const ok = new Set(analysis.ruleOk);
  const classesFor = classFinder(data, analysis);
  for (const { student: st } of analysis.attendance.students) {
    const no = noOf(st.studentNo);
    const mine = no ? rules.filter((r) => noOf(r.match) === no) : [];
    if (!mine.length) continue;
    const inFile = classesFor(st);
    // 同一個號碼在好幾班都有規則：用檔案寫的班挑
    const here = mine.filter((r) => inFile.some((c) => c.classKey === r.scope.classKey));
    const rule = (here.length ? here : mine)[0];
    const cls = data.classes.find((c) => c.classKey === rule.scope.classKey) ?? null;
    const targets = (cls?.students ?? []).filter((s) => noOf(s.studentNo) === noOf(rule.to));
    const student = targets[0] ?? null;
    const name = norm(fixedName(data, st));
    const why = targets.length !== 1 ? 'target'
      : known.has(no) ? 'owned'
        : here.length > 1 || inFileNos.has(noOf(rule.to)) ? 'many'
          : !inFile.includes(cls) ? 'class'
            : !name || name !== norm(student.name) ? 'name'
              : rule.once || ok.has(ruleStamp(rule)) ? null : 'unconfirmed';
    out.set(st.key, { rule, st, cls, student, why });
  }
  // 兩個不同的寫法指到同一位：都不套用
  const count = new Map();
  for (const x of out.values()) if (x.student) count.set(x.student.id, (count.get(x.student.id) ?? 0) + 1);
  for (const x of out.values()) if (x.student && count.get(x.student.id) > 1) x.why = 'many';
  return out;
}

/**
 * 學號對不到、班級＋座號對得到的那一位（#318，要使用者勾了才採用）。姓名不同的當成別人（轉出後座號遞補），不列。
 */
function seatCandidate(byClass, inFile, st) {
  const h = [...inFile].flatMap((c) => byClass.get(c) ?? []).filter((e) => Number(e.s.seat) === Number(st.seat));
  if (h.length !== 1) return null;
  const name = norm(h[0].s.name);
  return !st.name || !name || norm(st.name) === name ? h[0] : null;
}

/** 檔案裡「學號對不到、但班級＋座號對得到」的人：[{ st, cls, student }] */
export function seatCandidates(data, analysis) {
  const all = data.classes;
  const byClass = new Map(all.map((c) => [c, (c.students ?? []).map((s) => ({ c, s, no: noOf(s.studentNo) }))]));
  const known = new Set(all.flatMap((c) => (c.students ?? []).map((s) => noOf(s.studentNo))).filter(Boolean));
  const inFileNo = new Set(analysis.attendance.students.map((x) => noOf(x.student.studentNo)).filter(Boolean));
  const ruled = studentRuleHits(data, analysis);
  const classesFor = classFinder(data, analysis);
  return analysis.attendance.students.flatMap(({ student: st }) => {
    const no = noOf(st.studentNo);
    if (!no || !st.seat || known.has(no) || ruled.has(st.key)) return [];
    const hit = seatCandidate(byClass, new Set(classesFor(st)), st);
    // 那一位自己的學號也在檔案裡：這一列是別人
    return hit && !(hit.no && inFileNo.has(hit.no)) ? [{ st, cls: hit.c, student: hit.s }] : [];
  });
}

/** 缺曠檔的學生 → 合併要用的歸屬（who，見 src/attendance/merge.js） */
function whoOf(data, analysis) {
  const matched = matchStudents(data, analysis);
  const who = new Map();
  const classesFor = classFinder(data, analysis);
  for (const { student: st } of analysis.attendance.students) {
    const m = matched.get(st.key);
    const inFile = classesFor(st);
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

/** 匯入那天（預覽中還沒存的當成今天） */
const importDayOf = (imp) => localDay(imp?.importedAt ?? Date.now());

function sourceOf(data, imp, read) {
  const analysis = imp?.rows ? withClassCodes(data, imp, read) : read;
  return { imp, analysis, importDay: importDayOf(imp), preview: analysis.preview, attendance: analysis.attendance, rows: imp?.rows, date1904: !!imp?.date1904, who: whoOf(data, analysis), lost: lostOf(data, analysis) };
}

/**
 * 沒能採用、但會影響判定的列（日期看不懂、看不出是誰）→ 屬於名單上哪位學生、哪一班。
 * @returns {Array<{ row, date: string|null, cells, sid: string|null, coverClass: string|null, classIds: string[] }>}
 *   sid＝null：看不出是誰，或名單上沒有這個人（known＝檔案有寫是誰）；classIds＝可能的班
 */
function lostOf(data, analysis) {
  const held = heldRows(data, analysis);
  const lost = analysis.preview.lostRows ?? [];
  if (!lost.length) return held;
  const people = new Map(lost.filter((x) => x.student).map((x) => [x.student.key, { student: x.student }]));
  const matched = matchStudents(data, { attendance: { students: [...people.values()] } });
  const classesFor = classFinder(data, analysis);
  return [...held, ...lost.map((x) => {
    const inFile = classesFor(x.student ?? { className: x.className });
    const m = x.student && matched.get(x.student.key);
    return { row: x.row, date: x.date, cells: x.cells, why: x.why, known: !!x.student && x.why !== 'merged', sid: m?.student.id ?? null, coverClass: inFile.length === 1 ? inFile[0].id : m?.cls.id ?? null, classIds: m ? [m.cls.id] : inFile.map((c) => c.id) };
  })];
}

/** 班名對應沒套用時：照規則那一班、座號對得到（姓名沒有不同）的那一位，可能就是他 */
function classRuleHeld(data, analysis) {
  const out = new Map();
  const off = [...classRuleHits(data, analysis).values()].filter((x) => x.why && x.cls);
  if (!off.length) return out;
  const matched = matchStudents(data, analysis);
  for (const { rule, cls, why } of off) {
    const byClass = new Map([[cls, (cls.students ?? []).map((s) => ({ c: cls, s }))]]);
    for (const { student: st } of analysis.attendance.students) {
      if (matched.has(st.key) || !st.seat || !writingsOf(st).includes(rule.match)) continue;
      const hit = seatCandidate(byClass, new Set([cls]), st);
      if (hit) out.set(st.key, { cls, student: hit.s, why: 'rule', rule, blocked: why });
    }
  }
  return out;
}

/**
 * 對得到可能是誰、但還不能算他的列：不能當他全勤。
 * 學號對不到又沒勾「改用班級＋座號」（why: seat）；學生對應規則沒確認或被自動檢查擋下（why: rule）。
 */
function heldRows(data, analysis) {
  const found = new Map((analysis.seatMatch ? [] : seatCandidates(data, analysis)).map((x) => [x.st.key, { ...x, why: 'seat' }]));
  for (const [key, x] of studentRuleHits(data, analysis)) if (x.why && x.student) found.set(key, { ...x, why: 'rule', blocked: x.why });
  for (const [key, x] of classRuleHeld(data, analysis)) if (!found.has(key)) found.set(key, x);
  const codeRows = heldCodeRows(data, analysis);
  if (!found.size) return codeRows;
  const counted = new Set(analysis.rules.countedPeriods);
  const countedTypes = new Set(analysis.rules.countedTypes);
  const rows = new Map();
  for (const r of analysis.preview.records) {
    if (!found.has(r.studentKey) || r.duplicate || !counted.has(r.period) || (r.type && !countedTypes.has(r.type))) continue;
    (rows.get(r.row) ?? rows.set(r.row, { studentKey: r.studentKey, date: r.date, cells: [] }).get(r.row)).cells.push({ period: r.period, code: r.code });
  }
  return [...codeRows, ...[...rows].map(([row, x]) => {
    const { cls, student, why, rule, blocked } = found.get(x.studentKey);
    return { row, date: x.date, cells: x.cells, why, known: true, sid: student.id, coverClass: cls.id, classIds: [cls.id], ...(rule ? { rule: rule.id, blocked } : {}) };
  })];
}

/** 限班代碼規則沒確認或被擋下：那些格子不知道要不要算，那位學生暫停判定 */
function heldCodeRows(data, analysis) {
  const off = [...classCodeHits(data, analysis).values()].filter((x) => x.why && analysis.rules.countedTypes.includes(x.rule.to));
  if (!off.length) return [];
  const matched = matchStudents(data, analysis.base ?? analysis);
  const counted = new Set(analysis.rules.countedPeriods);
  return off.flatMap(({ rule, cls, why, records }) => records.filter((r) => counted.has(r.period)).map((r) => ({
    row: r.row, date: r.date, cells: [{ period: r.period, code: r.code }], why: 'code', known: true,
    sid: matched.get(r.studentKey).student.id, coverClass: cls.id, classIds: [cls.id], rule: rule.id, blocked: why,
  })));
}

const RULE_BLOCKED = {
  unconfirmed: '這份檔案還沒有確認', name: '但檔案的姓名和名單不同', class: '但檔案的班級和規則不同',
  owned: '但這個學號現在是名單上另一位的', many: '但有一個以上的學號指到同一位',
  seatover: '但檔案的座號超過那班人數', known: '但這個班級寫法名單上是別班', offday: '但這個代碼出現在假日',
};

// 合併結果快取（Issue #62）：全校合併＋驗算很重，計算、畫面、流程導覽每次都會呼叫。
// 以匯入清單陣列為鍵；另核對「每份匯入的物件」與「名單上影響對名單的欄位（班 id、班名、班級代號、是否檢核、學生 id、座號、學號、姓名）」，
// 任何一項變了（換掉陣列、陣列內增刪、改名單）就重算。每份匯入的原始格子視為存入後不再改（analysisOf 同樣假設）。
// 結果是共用的：呼叫端只能讀，不能改。
let mergedMemo = new WeakMap();   // imports 陣列 → { sig, result }
const impSerial = new WeakMap();
let impSeq = 0;
const impId = (imp) => impSerial.get(imp) ?? (impSerial.set(imp, ++impSeq), impSeq);
function mergeSignature(data, imports) {
  const roster = (data.classes ?? []).map((c) => [c.id, c.name, c.classKey, c.scope === 'none' ? 'x' : '', ...(c.students ?? []).map((s) => `${s.id}:${s.seat ?? ''}:${s.studentNo ?? ''}:${s.name ?? ''}`)].join('\u0001'));
  const codes = classCodeRulesOf(data);
  const off = codes.length ? [...holidaysOf(data)].join(',') : '';   // 限班代碼遇假日不套用
  return `${imports.map(impId).join(',')}\u0002${roster.join('\u0002')}\u0002${[...studentRulesOf(data), ...classRulesOf(data), ...codes].map(ruleStamp).join('\u0002')}\u0002${off}`;
}

/** 缺曠匯入有沒有變（計算快取用）：匯入清單與全校名單上影響對名單的欄位 */
export function attendanceSignature(data) {
  applyAttendanceConfig({ ...data.settings, attendanceCodes: codesOf(data) });
  const imports = data.attendance?.imports ?? [];
  return imports.length ? mergeSignature(data, imports) : '';
}

/** 全部匯入合併後的結果＋合併驗算（同一份資料只算一次，見上方快取說明） */
export function mergedAttendance(data) {
  applyAttendanceConfig({ ...data.settings, attendanceCodes: codesOf(data) });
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

// 最近一次預覽的合併結果（#176）：匯入同一份時直接沿用，不必再合併、驗算一次。只留一份，不佔記憶體。
let lastPreview = null;
function reusablePreview(data, analysis, imp) {
  const p = lastPreview;
  return p && imp && p.imp === imp && p.analysis === analysis && p.imports === data.attendance?.imports && p.sig === mergeSignature(data, p.imports ?? []) ? p : null;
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
    return { key: k, roster: v.student.name, file: st?.name, fixKey: st ? nameKey(st) : null, seat: v.student.seat ?? st?.seat ?? null, classId: v.cls.id, studentId: v.student.id, className: v.cls.name };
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
    const inside = old.filter((r) => inRange(range, r.date, r.period));
    const cleared = inside.filter((r) => r.date < range.from || r.date > range.to).length;   // 使用者勾了「一併清掉」的範圍外舊紀錄
    const now = (r) => after.records.get(rawCellKey(r.sid, r.date, r.period));
    const absent = new Map();
    for (const r of inside) if (!inNew.has(r.sid)) absent.set(r.sid, (absent.get(r.sid) ?? 0) + 1);
    return {
      classId: c.id, name: c.name, from: range.from, to: range.to,
      kept: old.length - inside.length,
      cleared,
      replaced: inside.length,
      removed: inside.filter((r) => !now(r)).length,
      changed: inside.filter((r) => now(r) && now(r).code !== r.code).length,
      added: [...after.records.values()].filter((r) => r.coverClass === c.id && inRange(range, r.date) && !before.merged.records.has(rawCellKey(r.sid, r.date, r.period))).length,
      absent: [...absent].map(([sid, count]) => ({ student: roster.get(sid), count })),
    };
  });
  const replaces = before.sources.filter((src) => src.preview.rowDates.some((r) => inRange(ranges.get(src.who.get(r.studentKey)?.coverClass), r.date))).map((src) => src.imp);
  const mergedCheck = imp?.rows ? verifyMerged(sources, after, normalizeRules()) : null;
  const imports = data.attendance?.imports;
  lastPreview = mergedCheck ? { imp, analysis, imports, sig: mergeSignature(data, imports ?? []), sources, merged: after, plan, mergedCheck } : null;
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
  // 沒能採用的列也有寫日期時，新檔要涵蓋到那一天；看不出是哪一班就要每一班都涵蓋到
  if (!old.lost.every((x) => !x.date || (x.coverClass ? [ranges.get(x.coverClass)] : [...ranges.values()]).every((r) => inRange(r, x.date)))) return false;
  // 新檔缺了舊檔有的節次欄：那幾節的紀錄仍要用舊檔的
  if (Object.keys(old.preview.periodColumns).some((p) => [...ranges.values()].some((r) => !r.periods?.has(Number(p))))) return false;
  // 舊檔自己蓋掉更舊紀錄的範圍也要在新範圍內，否則拿掉它會讓更舊的紀錄跑回來
  return [...coverRanges(old)].every(([cls, r]) => [...eachDay(r.from, r.to), ...(r.extra ?? [])].every((d) => inRange(ranges.get(cls), d)));
}

/**
 * 存入一份缺曠匯入；整份被新範圍蓋掉的舊匯入移除，其餘保留（合併時只略過範圍內的紀錄）。
 * 新檔驗算沒過（自己的兩條路徑或合併後驗算），或有影響判定的列沒能採用時，不移除任何舊匯入：
 * 舊資料仍被新檔範圍遮住、相關學生暫停判定，但刪掉新檔就能復原。
 */
export function applyAttendanceImport(data, imp, analysis, { now = new Date().toISOString(), id = uid('att') } = {}) {
  let preview = reusablePreview(data, analysis, imp);
  const { plan, mergedCheck } = preview ?? importSummary(data, analysis, imp);
  preview ??= reusablePreview(data, analysis, imp);
  const { sources } = mergedAttendance(data);
  const ranges = coverRanges(sourceOf(data, imp, analysis));
  const trusted = analysis.verification?.ok === true && mergedCheck?.ok !== false && !lostOf(data, analysis).length;
  const drop = new Set(trusted ? sources.filter((src) => fullyCovered(src, ranges)).map((src) => src.imp.id) : []);
  const saved = { ...imp, id, importedAt: now };
  memo.set(saved, analysis.base ?? analysis);   // 預覽已解析過，不用再算；限班代碼每次依目前的規則套
  data.attendance = { ...(data.attendance ?? {}), imports: [...(data.attendance?.imports ?? []).filter((x) => !drop.has(x.id)), saved] };
  // 沒有移除舊匯入時，合併的來源和預覽完全相同（只差存檔用的 id 與時間）：結果直接給下一份用。有移除就照舊重算
  if (preview && !drop.size) {
    const { imports } = data.attendance;
    const merged = [...preview.sources.slice(0, -1), { ...preview.sources.at(-1), imp: saved, importDay: importDayOf(saved) }];
    mergedMemo.set(imports, { sig: mergeSignature(data, imports), result: { sources: merged, merged: { ...preview.merged, known: merged.map(knownRanges) }, check: preview.mergedCheck } });
  }
  lastPreview = null;
  const sum = (k) => plan.reduce((n, p) => n + p[k], 0);
  return { replaced: drop.size, records: { replaced: sum('replaced'), removed: sum('removed'), kept: sum('kept') } };
}

/** 缺曠匯入的時間戳（「調課單都已匯入」的確認用：有新的匯入就要重新確認） */
export const importStamps = (imports) => (imports ?? []).map((i) => i.importedAt ?? i.id);

/**
 * 某班的缺曠匯入結果（多份合併後）。
 * @returns {{
 *   students: Array<{ student, att, verified, countedB, mismatches }>,  // 名單上、缺曠檔有這個人的學生（不分是否被檢核）
 *   absences: Array,          // 要交給每科計算的計入缺席（只含被檢核、驗算通過的學生）
 *   others: Array,            // 不交給計算的其他紀錄（病假、公假、遲到等），只供報告列出（#130）
 *   pending: Map<string,string>, // 學生 id → 待驗算原因
 *   covered: Set<string>,     // 學生|日期|節次：合併後有記錄的格（手動登記的同一節不再送）
 *   imports: Array<{ imp, analysis }>,
 *   unreadable: Array,        // 日期看不懂的計入缺席：交給引擎當「日期錯誤」處理（該生全部科目暫停）
 *   ownerless: Array<{ file, row, cells }>, // 看不出是哪位學生的列（可能是這班的）
 * }}
 */
export function attendanceFor(data, cls, trackedIds) {
  const all = data.attendance?.imports ?? [];
  const res = { students: [], absences: [], others: [], pending: new Map(), covered: new Set(), imports: [], unreadable: [], ownerless: [], coverOf: new Map(), stamps: importStamps(all), coveredTo: '', exportedOn: '' };
  if (!all.length) return res;
  const { sources, merged, check } = mergedAttendance(data);
  const rules = normalizeRules();
  const roster = new Map((cls.students ?? []).map((s) => [s.id, s]));

  // 每份檔案自己能不能用
  const blockOf = sources.map(({ analysis }) => {
    if (!analysis.verification.ok) return analysis.verification.source[0] ?? '缺曠節數驗算不一致';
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

  // 沒能採用的列：之後有一份可用的檔整段蓋掉它所在的範圍（重新匯出的更正檔）就不再算
  sources.forEach((src, i) => {
    const file = src.imp.fileName;
    for (const x of src.lost) {
      const mine = merged.ranges[i].get(x.coverClass);
      const redone = mine && merged.ranges.slice(i + 1).some((m, k) => { const r = m.get(x.coverClass); return r && !blockOf[i + 1 + k] && !sources[i + 1 + k].lost.length && r.from <= mine.from && r.to >= mine.to && (!x.date || inRange(r, x.date)); });
      if (redone) continue;
      if (x.sid && roster.has(x.sid) && trackedIds.has(x.sid)) {
        const why = x.why === 'merged' ? '的學號、座號、姓名空白，匯入時沒有勾「沿用上一列」' : x.why === 'seat' ? '的學號和名單不同，匯入時沒有勾「改用班級＋座號對名單」'
          : x.why === 'rule' ? `要靠規則 ${x.rule.toUpperCase()} 才對得到名單，${RULE_BLOCKED[x.blocked]}`
            : x.why === 'code' ? `的代碼要靠規則 ${x.rule.toUpperCase()} 判讀，${RULE_BLOCKED[x.blocked]}` : '的日期看不懂';
        const fix = x.why === 'rule' || x.why === 'code' ? '請確認或停用這條規則，或更正檔案後重新匯入' : x.why ? '請重新匯入並勾選，或更正檔案' : '請更正後重新匯入';
        for (const c of x.cells) res.unreadable.push({ id: `lost-${i}-${x.row}-${c.period}`, studentId: x.sid, date: '', period: c.period, type: 'absent', source: '缺曠匯入', invalidReason: `缺曠檔「${file}」第 ${x.row} 列${why}（第 ${c.period} 節「${c.code}」），不知道${x.why ? '要不要算' : '是哪一科'}；${fix}` });
      }
      // 合併儲存格沒勾的列：上一列那位暫停判定之外，檢核表仍列出（不能確定就是他）
      if (!x.known && (x.classIds.includes(cls.id) || (!x.classIds.length && res.imports.some((m) => m.imp === src.imp)))) res.ownerless.push({ file, row: x.row, cells: x.cells });
    }
  });

  // 每位學生被缺曠檔涵蓋的日期範圍（手動登記落在範圍內就以缺曠檔為準；預排的未來請假不算涵蓋，#312）：
  // - 本班的檔涵蓋全班，沒出現在檔案裡的學生也算（那幾天沒有缺曠；使用者 2026-12-25 裁示）。驗算沒過的檔不能這樣推論
  // - 出現在別班檔案裡的學生（轉班生）另加那一班的範圍
  sources.forEach((src, i) => {
    const add = (sid, r) => (res.coverOf.get(sid) ?? res.coverOf.set(sid, []).get(sid)).push(r);
    const own = blockOf[i] ? null : merged.known[i].get(cls.id);
    if (own) {
      for (const sid of roster.keys()) add(sid, own);
      // #328：這班缺曠資料到哪天、最晚哪天匯出（檔案修改日，或檔內最晚的登錄日期；匯入那天不算）
      if (own.to > res.coveredTo) res.coveredTo = own.to;
      const out = src.preview.rowDates.reduce((m, r) => (r.registered > m ? r.registered : m), src.imp.modified ? localDay(src.imp.modified) : '');
      if (out > res.exportedOn) res.exportedOn = out;
    }
    for (const w of src.who.values()) {
      const r = w.sid && roster.has(w.sid) ? merged.known[i].get(w.coverClass) : null;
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
    if (!reason && (check.studentOk.get(sid) === false || check.mismatches.some((x) => x.sid == null))) reason = '缺曠合併後驗算不一致';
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
      const sent = new Set(sendable.map((a) => rawCellKey(sid, a.date, a.period)));
      res.others.push(...att.records.filter((r) => !sent.has(rawCellKey(sid, r.date, r.period)))
        .map((r) => ({ id: `att-${sid}-${r.date}-${r.period}`, studentId: sid, date: r.date, period: r.period, type: r.type, typeLabel: r.typeLabel, code: r.code })));
    }
  }
  return res;
}
/**
 * 病假、公假、遲到等不交給每科計算的紀錄：照實際課表標上科目，放在 st.otherRecords，只供缺課明細表與預警單列出（#130）。
 * 不動 st.absences，所以節數、判定、曠課累計、檢核與核對都不受影響。學期外的不列。
 */
export function attachOtherRecords(att, result) {
  const { startDate, endDate } = result.meta.semester;
  const countedPeriods = new Set(result.meta.countedPeriods);
  const credited = new Set(result.subjects.map((s) => s.subject));
  const { asOf } = result.meta;
  for (const st of result.students ?? []) {
    const taken = new Set((st.absences ?? []).map((a) => `${a.date}#${a.period}`));
    st.otherRecords = att.others.filter((r) => r.studentId === st.student.id && r.date >= startDate && r.date <= endDate).map((r) => {
      const period = periodKey(r.period);
      const slot = result.schedule.days.get(r.date)?.get(period);
      const from = result.movedFromUncounted?.get(`${r.date}#${period}`);
      const planned = !!asOf && r.date > asOf;   // 預排的病假、公假等（#312）
      const status = !countedPeriods.has(period) ? 'non_counted_period' : from ? 'moved_non_counted' : !slot ? 'no_class' : !credited.has(slot.subject) ? 'non_credit' : 'not_counted_type';
      return {
        id: r.id, date: r.date, period, type: r.type, typeLabel: r.typeLabel, status,
        subject: slot?.subject ?? null, teacher: slot?.teacher ?? null, slotOrigin: slot?.origin ?? null, move: slot?.move ?? null,
        majorEvent: false, note: '', source: '缺曠匯入', deductions: [], counted: { broad: false, loose: false },
        ...(planned ? { planned: true } : {}),
        ...(status === 'moved_non_counted' ? { movedFrom: { date: from.date, period: from.period } } : {}),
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
