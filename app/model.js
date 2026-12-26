// 資料模型：存檔的資料結構、預設值、組成計算引擎的輸入。
import { DEFAULT_AM_LAST, DEFAULT_MODE_RULES, DEFAULT_OFFICIAL_MODE, MARK_TYPES, computeClass, dates, importers, officialModeOf } from '../src/index.js';
import { attachOtherRecords, attendanceFor, attendanceSignature, importStamps, reconcileAttendance } from './attendance.js';
import { inRange } from '../src/attendance/merge.js';
import { normalizeLeaveType } from '../src/constants.js';
import { issuedDateOf } from '../src/schedule.js';
import { crossCheck } from '../src/crosscheck.js';
import { applyHolds } from '../src/gate.js';
import { overlayOf, rollAbsences, cellKey } from './roll.js';

// 2：三種節數算法定案（2026-12-11）。新增始業式、休業式扣除類別；「學分×週數」零星週算整週。
// 3：Issue #9 全校每日正式課表（2026-12-11）。課表、調課、行事曆標記改存全校一份（data.school）；
//    每班多「0 學分檢核對象」scope（class 整班／students 挑學生／none 不檢核）與 trackedStudentIds。
// 4：扣除清單（2026-12-23）。行事曆標記多 actual／actualAt（單筆指定實際上課扣不扣），settings.ceremonies
//    （始業式、休業式的停用與調整），全校行事曆多 trash（刪掉可復原）。舊存檔沒有這些欄位，計算結果不變，不需遷移。
// 5：模擬考預設改為列為上課（2026-12-26），舊存檔的「實際上課扣模擬考」改掉一次並提示
// 6：分母規則定案（2026-12-26）。「到校都算」只扣假日、天災停課、考試節次，且改為正式判定預設；舊存檔換一次並提示。
export const DATA_VERSION = 7;

export const SCOPES = Object.freeze({ class: '整班', students: '挑學生', none: '不檢核' });
export const classKeyOf = (name) => importers.classKey(String(name ?? ''));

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
      officialMode: DEFAULT_OFFICIAL_MODE,   // 正式判定依哪一種算法（計算設定可改）
      absentAlert: 42,
      autoSeat: true,
      schoolName: '',
      signers: '',
      reportSections: null,        // 證據報告「自選」勾選的項目；null＝尚未自選
      noMoves: false,              // 使用者按了「本學期沒有調課」：調課單這一步算完成
      movesConfirmed: null,        // 「調課單都已匯入」的確認 { sig, at }；調課單或缺曠有新匯入就要再確認
      amLast: DEFAULT_AM_LAST,     // 停課半天：上午＝第 1～amLast 節，下午＝之後到第 7 節
      ceremonies: {},              // 始業式、休業式（扣除清單的「自動」兩列）：false＝停用，或 { date, periods, actual, actualAt }
    },
    school: emptySchool(),
    classes: [],
    currentClassId: null,
    attendance: { imports: [] },   // 學生缺曠 .xls 匯入（存原始格子，每次重新解析驗算；見 app/attendance.js）
  };
}

/** 全校資料：每班課表與調課（key＝classKey）、全校行事曆標記、匯入來源 */
export function emptySchool() {
  return { classes: {}, calendar: { dayMarks: [], periodMarks: [] }, sources: [], notes: [] };
}

export function newSchoolClass(className, extra = {}) {
  return { className, grade: null, homeroomTeacher: '', timetableVersions: [], moves: [], ...extra };
}

/**
 * 有班級資料的班級（0 學分檢核對象設定、名單、請假、學分設定、手動標記）。
 * 課表與調課不在這裡，依 classKey 到 data.school.classes 取。
 */
export function newClass(name = '新班級', scope = 'class') {
  return {
    id: uid('c'), classKey: classKeyOf(name), name, grade: null, homeroomTeacher: '',
    scope, trackedStudentIds: [],
    dayMarks: [], periodMarks: [], calendarExcluded: [],
    subjectSettings: {}, students: [], absences: [],
    rollEdits: [],                 // 週課表補登的事件紀錄（疊在缺曠匯入底稿上的一層，見 app/roll.js）
  };
}

/**
 * 舊存檔遷移（第 1 版 → 第 2 版，2026-12-11 三種節數算法定案）：
 * - 扣除勾選：使用者原本的勾選保留；新類別「始業式」「休業式」補勾到「扣掉放假」、「實際有上課」（依定案預設）。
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
  // 第 5 版：模擬考預設「列為上課」，舊資料一起改（使用者 2026-12-26）；畫面提示一次，可在計算設定改回
  if (fromVersion < 5 && s.modeRules?.narrow?.includes('mock')) {
    s.modeRules = { ...s.modeRules, narrow: s.modeRules.narrow.filter((t) => t !== 'mock') };
    s.mockNotice = true;
  }
  // 第 6 版：「到校都算」換成定案的扣除項目（自訂類別的勾選保留），正式判定改到校都算（原本照學分算的不動）。畫面提示一次
  if (fromVersion < 6 && (s.modeRules || s.officialMode)) {
    if (s.modeRules?.broad) {
      const custom = s.modeRules.broad.filter((t) => !(t in MARK_TYPES));
      s.modeRules = { ...s.modeRules, broad: [...DEFAULT_MODE_RULES.broad, ...custom] };
    }
    if (s.officialMode !== 'loose') s.officialMode = DEFAULT_OFFICIAL_MODE;
    s.denomNotice = true;
  }
  // 第 7 版：休業式只上半天（使用者 2026-12-26），下午不再計入。扣除設定不用改，結果會變，畫面提示一次
  if (fromVersion < 7 && (s.modeRules || s.officialMode)) s.closingNotice = true;
  return s;
}

/**
 * 「調課單都已匯入」確認時的資料指紋：調課單內容或缺曠匯入有變動，就要重新確認。
 * stamps：缺曠匯入的時間戳；計算時用 attendanceFor 已經讀到的那一份，不另外再取一次。
 */
export function movesSignature(data, stamps = importStamps(data.attendance?.imports)) {
  const moves = Object.entries(data.school?.classes ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))
    .flatMap(([k, c]) => (c.moves ?? []).map((m) => [k, m.id, m.from?.date, m.from?.period, m.to?.date, m.to?.period, !!m.pending, !!m.cancelled]));
  const text = JSON.stringify([moves, stamps]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return `${moves.length}-${h.toString(36)}`;
}
export const movesConfirmed = (data, stamps) => !!data.settings.movesConfirmed && data.settings.movesConfirmed.sig === movesSignature(data, stamps);

const isIcsMark = (m) => String(m?.source ?? '').startsWith('ics:');
const dayMarkKey = (m) => JSON.stringify([m.date, m.endDate ?? null, m.type, m.label, m.source, m.followWeekday ?? null]);
const periodMarkKey = (m) => JSON.stringify([m.date, (m.periods ?? []).map(String), m.kind, m.label, m.source]);

/**
 * 第 2 版 → 第 3 版（Issue #9）：課表、調課、行事曆標記搬到 data.school。
 * - 每班的 timetableVersions、moves 搬到 school.classes[classKey]；同 classKey 有兩班時課表版本合併、調課依 id 去重，並記在 school.notes。
 * - 行事曆來源的標記（source 以 ics: 開頭）搬到 school.calendar 並去重；只出現在部分班級的標記，加上 classes 適用範圍，讓每班套到的標記和遷移前相同。
 * - 手動標記、名單、請假、學分設定留在班級；舊班級一律設為整班檢核 → 遷移前後計算結果相同。
 */
export function migrateToV3(d) {
  const school = emptySchool();
  const old = d.classes ?? [];
  const keys = old.map((c) => classKeyOf(c.name));
  const day = new Map();
  const per = new Map();
  const collect = (map, key, m, ck) => {
    const hit = map.get(key) ?? { mark: m, keys: new Set() };
    hit.keys.add(ck);
    map.set(key, hit);
  };
  const classes = old.map((c, i) => {
    const ck = keys[i];
    let sc = school.classes[ck];
    if (!sc) sc = school.classes[ck] = newSchoolClass(c.name, { grade: c.grade ?? null, homeroomTeacher: c.homeroomTeacher ?? '' });
    else school.notes.push(`舊存檔有兩個班級都對應「${c.name}」：課表版本已合併、調課依單號去重，請到「課表與調課」檢查。`);
    const vIds = new Set(sc.timetableVersions.map((v) => v.id));
    for (const v of c.timetableVersions ?? []) if (!vIds.has(v.id)) { sc.timetableVersions.push(v); vIds.add(v.id); }
    const mIds = new Set(sc.moves.map((m) => m.id));
    for (const m of c.moves ?? []) if (!mIds.has(m.id)) { sc.moves.push(m); mIds.add(m.id); }
    for (const m of c.dayMarks ?? []) if (isIcsMark(m)) collect(day, dayMarkKey(m), m, ck);
    for (const m of c.periodMarks ?? []) if (isIcsMark(m)) collect(per, periodMarkKey(m), m, ck);
    const { timetableVersions, moves, ...rest } = c;
    return {
      ...rest, classKey: ck, scope: 'class', trackedStudentIds: [], calendarExcluded: [],
      dayMarks: (c.dayMarks ?? []).filter((m) => !isIcsMark(m)),
      periodMarks: (c.periodMarks ?? []).filter((m) => !isIcsMark(m)),
    };
  });
  const allKeys = new Set(keys);
  const finish = (map) => [...map.values()].map(({ mark, keys: ks }) => (ks.size === allKeys.size ? mark : { ...mark, classes: [...ks] }));
  school.calendar = { dayMarks: finish(day), periodMarks: finish(per) };
  return { school, classes };
}

function normalizeSchool(s) {
  const base = emptySchool();
  const out = { ...base, ...(s ?? {}) };
  out.calendar = { dayMarks: [], periodMarks: [], ...(s?.calendar ?? {}) };
  out.classes = Object.fromEntries(Object.entries(s?.classes ?? {}).map(([k, c]) => [k, newSchoolClass(c.className ?? k, c)]));
  return out;
}

/** 存檔的大架構不對就先擋下，用看得懂的話說明；否則會在別的地方出現英文錯誤，或被當成空資料 */
function checkShape(d) {
  const obj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const bad = (what) => { throw new Error(`存檔內容不完整（${what}格式不對），可能已損壞，沒有開啟。請改用「備份」資料夾裡的檔案。`); };
  if (!obj(d)) bad('資料');
  if (Number.isInteger(d.dataVersion) && d.dataVersion > DATA_VERSION) throw new Error(`這份資料是較新版的程式存的（資料版本 ${d.dataVersion}，這個程式只到 ${DATA_VERSION}）。請重新整理網頁更新程式後再開啟。`);
  const need = (x, ok, what) => { if (x != null && !ok(x)) bad(what); };
  need(d.semester, obj, '學期');
  need(d.settings, obj, '計算設定');
  need(d.classes, Array.isArray, '班級');
  need(d.school, obj, '全校課表');
  need(d.school?.classes, obj, '全校課表');
  need(d.attendance?.imports, Array.isArray, '缺曠');
  for (const c of [...(d.classes ?? []), ...Object.values(d.school?.classes ?? {})]) {
    if (!obj(c)) bad('班級');
    for (const [k, what] of [['students', '名單'], ['absences', '請假'], ['timetableVersions', '課表'], ['moves', '調課']]) need(c[k], Array.isArray, what);
  }
}

/** 舊資料補齊欄位，並依 dataVersion 遷移。格式不對或版本比程式新時丟出中文訊息 */
export function normalizeData(d) {
  checkShape(d);
  const base = emptyData();
  const from = Number.isInteger(d.dataVersion) ? d.dataVersion : 1;
  const settings = migrateSettings(d.settings ?? {}, from);
  const out = { ...base, ...d, dataVersion: DATA_VERSION, settings: { ...base.settings, ...settings }, semester: { ...base.semester, ...(d.semester ?? {}) } };
  out.settings.modeRules = { ...base.settings.modeRules, ...(settings.modeRules ?? {}) };
  out.settings.ceremonies = { ...(settings.ceremonies ?? {}) };
  const v3 = from < 3 ? migrateToV3(d) : { school: d.school, classes: d.classes ?? [] };
  out.school = normalizeSchool(v3.school);
  out.classes = v3.classes.map((c) => {
    const x = { ...newClass(c.name), ...c };
    if (!x.classKey) x.classKey = classKeyOf(x.name);
    if (!SCOPES[x.scope]) x.scope = 'class';
    return x;
  });
  if (!out.classes.some((c) => c.id === out.currentClassId)) out.currentClassId = out.classes[0]?.id ?? null;
  return out;
}

export function allMarkTypes(data) {
  return { ...MARK_TYPES, ...(data.settings.markTypes ?? {}) };
}

// ---------- 全校資料存取 ----------
const keyOf = (cls) => cls?.classKey ?? classKeyOf(cls?.name);

/** 這班在全校資料裡的那一班（沒有就回傳 null） */
export function schoolClassOf(data, cls) {
  return data.school?.classes?.[keyOf(cls)] ?? null;
}

/** 取得（必要時建立）全校資料裡的某班 */
export function ensureSchoolClass(data, ck, className) {
  if (!data.school) data.school = emptySchool();
  if (!data.school.classes[ck]) data.school.classes = { ...data.school.classes, [ck]: newSchoolClass(className ?? ck) };
  return data.school.classes[ck];
}

export function timetableOf(data, cls) {
  return schoolClassOf(data, cls)?.timetableVersions ?? [];
}

/** 調課：預設排除「待確認」的（pending），引擎不套用；withPending 給檢視用 */
export function movesOf(data, cls, { withPending = false } = {}) {
  const list = schoolClassOf(data, cls)?.moves ?? [];
  return withPending ? list : list.filter((m) => !m.pending);
}

export { issuedDateOf };

const later = (a, b) => (b && (!a || b > a) ? b : a);

/**
 * 這幾班的課表變動到什麼時候。
 * - appliedThrough：已套用的調課影響到的最後日期（調出、調入取較晚者；取消、待確認、未能套用的不算）
 * - latestIssued：已匯入調課單中最晚的發單日
 * - unknown：有調課但算不出實際課表（學期日期未設定或計算錯誤），這時 appliedThrough 不可信
 */
export function moveSummary(data, classes, rev) {
  const out = { count: 0, appliedThrough: null, latestIssued: null, unknown: false };
  for (const cls of classes) {
    const saved = movesOf(data, cls, { withPending: true });
    if (!saved.length) continue;
    out.count += saved.length;
    for (const m of saved) out.latestIssued = later(out.latestIssued, issuedDateOf(m));
    const result = compute(data, cls, rev);
    if (!result || result.error) { out.unknown = true; continue; }
    for (const m of result.moveLog) {
      if (m.status === 'applied') out.appliedThrough = later(out.appliedThrough, later(m.from.date, m.to.date));
    }
  }
  return out;
}

/** 年級統一成 1～3（行事曆與課表用 1～3，班級頁用 10～12） */
export const normGrade = (g) => (g == null || g === '' ? null : Number(g) >= 10 ? Number(g) - 9 : Number(g));

/** 行事曆標記：全校一份依年級／班級過濾（扣掉這班排除的），再加上這班的手動標記 */
export function marksOf(data, cls) {
  const ck = keyOf(cls);
  const grade = normGrade(cls.grade ?? schoolClassOf(data, cls)?.grade);
  const excluded = new Set(cls.calendarExcluded ?? []);
  const applies = (m) => {
    if (excluded.has(m.source)) return false;
    if (m.classes?.length) return m.classes.some((c) => classKeyOf(c) === ck);
    if (m.grades?.length) return grade != null && m.grades.map(Number).includes(grade);
    return true;
  };
  const strip = ({ grades, classes, ...rest }) => rest;
  const cal = data.school?.calendar ?? { dayMarks: [], periodMarks: [] };
  return {
    dayMarks: [...(cls.dayMarks ?? []), ...cal.dayMarks.filter(applies).map(strip)],
    periodMarks: [...(cls.periodMarks ?? []), ...cal.periodMarks.filter(applies).map(strip)],
  };
}

/** 被檢核的學生：整班＝名單上全部（含之後新增的）；挑學生＝trackedStudentIds；不檢核＝無 */
export function trackedStudents(cls) {
  const scope = cls?.scope ?? 'class';
  if (scope === 'none') return [];
  if (scope === 'students') {
    const ids = new Set(cls.trackedStudentIds ?? []);
    return (cls.students ?? []).filter((s) => ids.has(s.id));
  }
  return cls?.students ?? [];
}

/**
 * 同一學號在兩個以上的班級都被檢核（多半是轉班：新班加了、舊班沒取消勾選）。
 * 轉班處理（調度員 2026-12-14 同意施工C 提案）：不做自動轉班，只列提醒；學期中轉班的節數合併計算不支援。
 * 回傳 [{ studentNo, entries: [{ classId, className, studentId, name }] }]；沒有學號的學生不比對。
 */
export function duplicateTracked(data) {
  const byNo = new Map();
  for (const c of data.classes) for (const s of trackedStudents(c)) {
    const no = String(s.studentNo ?? '').trim();
    if (!no) continue;
    if (!byNo.has(no)) byNo.set(no, []);
    byNo.get(no).push({ classId: c.id, className: c.name, studentId: s.id, name: s.name });
  }
  return [...byNo.entries()]
    .filter(([, list]) => new Set(list.map((x) => x.classId)).size > 1)
    .map(([studentNo, entries]) => ({ studentNo, entries }));
}

/** 同一班名單裡學號重複（多半是名單貼了兩次）。回傳 [{ classId, className, studentNo, names }] */
export function duplicateInClass(data) {
  return data.classes.flatMap((c) => {
    const byNo = new Map();
    for (const s of trackedStudents(c)) {
      const no = String(s.studentNo ?? '').trim();
      if (no) byNo.set(no, [...(byNo.get(no) ?? []), s.name]);
    }
    return [...byNo].filter(([, names]) => names.length > 1).map(([studentNo, names]) => ({ classId: c.id, className: c.name, studentNo, names }));
  });
}

/** 提醒文字（班級頁、跨班總覽共用） */
export function duplicateMessages(data) {
  const inClass = duplicateInClass(data).map((g) => `${g.className}名單有 ${g.names.length} 筆相同學號 ${g.studentNo}（${g.names.join('、')}）。缺曠檔只會算到其中一筆，請刪除重複的或更正學號。`);
  const across = duplicateTracked(data).map((g) => `學號 ${g.studentNo} 在 ${g.entries.map((e) => `${e.className}（${e.name}）`).join('、')} 都被檢核。如果是轉班，請在舊班取消勾選；學期中轉班的節數不會合併計算。`);
  return [...inClass, ...across];
}

/** 有 0 學分檢核對象的班級（跨班總覽用） */
export function trackedClasses(data) {
  return data.classes.filter((c) => trackedStudents(c).length > 0);
}

/** 給各頁檢視用：班級資料＋全校課表、調課（含待確認）、行事曆標記 */
export function classView(data, cls) {
  if (!cls) return null;
  const marks = marksOf(data, cls);
  return { ...cls, isView: true, timetableVersions: timetableOf(data, cls), moves: movesOf(data, cls, { withPending: true }), dayMarks: marks.dayMarks, periodMarks: marks.periodMarks };
}

/** 某班的計算引擎輸入（只帶被檢核的學生與他們的請假紀錄） */
export function engineInput(data, clsOrView) {
  return buildInput(data, clsOrView).input;
}

/** 組引擎輸入，同時回傳這班的缺曠匯入狀態（compute 共用，不必再合併一次全校缺曠） */
function buildInput(data, clsOrView) {
  // 檢視用物件的標記已合併過，改用原始班級資料，避免重複
  const cls = clsOrView?.isView ? data.classes.find((c) => c.id === clsOrView.id) ?? clsOrView : clsOrView;
  const s = data.settings;
  const semester = { startDate: data.semester.startDate, endDate: data.semester.endDate };
  if (s.weekRule === 'count' && Number.isInteger(s.weekCount) && s.weekCount > 0) semester.weekCount = s.weekCount;
  const marks = marksOf(data, cls);
  const students = trackedStudents(cls);
  const ids = new Set(students.map((x) => x.id));
  const { att, manual } = absencesOf(data, cls, ids);
  const input = {
    semester,
    weekRule: 'whole',   // 零星週算整週（2026-12-11 定案）；指定週數時由 semester.weekCount 決定
    timetableVersions: timetableOf(data, cls),
    moves: movesOf(data, cls),
    dayMarks: marks.dayMarks,
    periodMarks: marks.periodMarks,
    markTypes: s.markTypes,
    modeRules: s.modeRules,
    subjectSettings: cls.subjectSettings ?? {},
    near: s.near,
    students,
    absences: [...manual, ...att.absences],
  };
  // 有「缺」才需要判斷返校日（其他假別的缺席與缺曠資料涵蓋日期）；沒有就不帶，報告指紋不變
  if (input.absences.some((a) => ids.has(a.studentId) && normalizeLeaveType(a.type) === 'missing')) {
    input.otherLeaves = att.others.map((r) => ({ studentId: r.studentId, date: r.date, period: r.period, type: r.type }));
    input.attendanceCoverage = Object.fromEntries([...att.coverOf].filter(([id]) => ids.has(id))
      .map(([id, ranges]) => [id, ranges.map((r) => ({ from: r.from, to: r.to, ...(r.extra ? { extra: [...r.extra].sort() } : {}) }))]));
  }
  // 沒動過就不帶：引擎照開學日、休業式日期自動扣，舊資料的輸入（與報告指紋）也不變
  if (Object.keys(s.ceremonies ?? {}).length) input.ceremonies = s.ceremonies;
  // 上下午分界（休業式下午沒有課）：改過才帶
  if (s.amLast !== DEFAULT_AM_LAST) input.amLast = s.amLast;
  // 預設值不帶，同上：沒改過正式算法的資料，報告指紋不變
  if (officialModeOf(s.officialMode) !== DEFAULT_OFFICIAL_MODE) input.officialMode = officialModeOf(s.officialMode);
  return { input, att };
}

/**
 * engineInput 用的請假：手動登記＋缺曠匯入＋週課表補登。同一格的優先順序：補登 ＞ 缺曠檔 ＞ 手動登記。
 * - 同一節手動登記和缺曠檔都有：以缺曠檔為準（手動那筆不送，畫面列出筆數）。
 * - 手動登記落在缺曠檔涵蓋這班的日期範圍內、但缺曠檔沒有這一節：以缺曠檔為準，標 superseded（列出但不計入；報告問題 5）。
 * - 同一節有週課表補登：補登是使用者事後更正，缺曠檔與手動登記那一筆都不送（補登標「到」＝這一節算出席），補登也不受缺曠檔涵蓋日期限制。
 *   att.absences 在這裡就扣掉被補登蓋掉的格子，缺曠匯入的核對（reconcileAttendance）才不會把它們當成漏收。
 * - 重大變故（報告問題 2）：標記跟著「學生＋日期＋節次」走（cls.majorEventMarks），缺曠檔與補登的事假都會帶上；
 *   同一節被缺曠檔或補登取代的手動事假若標了重大變故，也一併帶過去。
 */
function absencesOf(data, cls, ids) {
  const att = attendanceFor(data, cls, ids);
  const overlay = overlayOf(cls);
  const key = (a) => cellKey(a.studentId, a.date, a.period);
  const all = (cls.absences ?? []).filter((a) => ids.has(a.studentId));
  const manual = all.filter((a) => !att.covered.has(key(a)) && !overlay.has(key(a)))
    .map((a) => ((att.coverOf.get(a.studentId) ?? []).some((r) => inRange(r, a.date)) ? { ...a, superseded: true } : a));
  att.skippedManual = all.filter((a) => att.covered.has(key(a)) && !overlay.has(key(a))).length;
  att.supersededManual = manual.filter((a) => a.superseded).length;
  const major = new Set(majorMarksOf(cls).map(key));
  for (const a of all) if (a.majorEvent && normalizeLeaveType(a.type) === 'personal' && (att.covered.has(key(a)) || overlay.has(key(a)))) major.add(key(a));
  const markMajor = (a) => (a.type === 'personal' && major.has(key(a)) ? { ...a, majorEvent: true } : a);
  if (overlay.size) att.absences = att.absences.filter((a) => !overlay.has(key(a)));
  att.absences = att.absences.map(markMajor);
  att.others = att.others.filter((a) => !overlay.has(key(a)));
  att.rollAbsences = rollAbsences(overlay, ids).map(markMajor);
  return { att, manual: [...manual, ...att.rollAbsences] };
}

/** 缺曠檔事假的重大變故標記：[{ studentId, date, period }]（period 存字串） */
export function majorMarksOf(cls) {
  return cls?.majorEventMarks ?? [];
}

/**
 * 切換缺曠檔某節事假的重大變故標記。
 * 取消時，同一節被缺曠檔取代的手動事假上的重大變故也一併取消（否則會再帶過去）。
 */
export function toggleImportedMajor(cls, studentId, date, period) {
  const p = String(period);
  const same = (m) => m.studentId === studentId && m.date === date && String(m.period) === p;
  const marks = majorMarksOf(cls);
  const manualMajor = (cls.absences ?? []).some((a) => same(a) && a.majorEvent);
  if (marks.some(same) || manualMajor) {
    cls.majorEventMarks = marks.filter((m) => !same(m));
    cls.absences = (cls.absences ?? []).map((a) => (same(a) && a.majorEvent ? { ...a, majorEvent: false } : a));
  } else {
    cls.majorEventMarks = [...marks, { studentId, date, period: p }];
  }
}

/** 某班的缺曠匯入狀態（待驗算的學生、被匯入檔取代的手動登記筆數） */
export function attendanceState(data, cls) {
  const real = data.classes.find((c) => c.id === cls?.id) ?? cls;
  return absencesOf(data, real, new Set(trackedStudents(real).map((x) => x.id))).att;
}

export function canCompute(data, cls) {
  return !!(cls && data.semester.startDate && data.semester.endDate && data.semester.startDate <= data.semester.endDate);
}

/**
 * 套用請假貼上預覽的紀錄：有 classId 的寫到那一班（班級不存在就略過，不會改套到目前班級）；
 * 沒有 classId 的（只寫座號）寫到目前班級。學生不在該班名單裡也略過。
 * @returns {{ added: number, skipped: number }}
 */
export function applyLeaveRecords(data, list, currentClassId) {
  let added = 0, skipped = 0;
  for (const { classId, ...a } of list) {
    const k = data.classes.find((x) => x.id === (classId ?? currentClassId));
    if (!k || !(k.students ?? []).some((s) => s.id === a.studentId)) { skipped++; continue; }
    k.absences = [...(k.absences ?? []), { id: uid('a'), ...a }];
    added++;
  }
  return { added, skipped };
}

/**
 * 判定前檢查（驗算機制 D）。每一項 { code, label, ok, blocking, message }；
 * blocking 且沒過的項目會讓整班暫停判定（見 src/gate.js）。
 */
export function readinessChecks(data, cls, result) {
  const out = [];
  const item = (code, label, ok, blocking, message) => out.push({ code, label, ok, blocking, message: ok ? '' : message });
  const errors = (code) => (result.anomalies ?? []).filter((a) => a.code === code);

  const versions = timetableOf(data, cls);
  const gaps = errors('no_timetable_version');
  item('timetable', '課表涵蓋整學期', versions.length > 0 && gaps.length === 0, true,
    versions.length ? `${gaps.length} 個上課日沒有課表（例如 ${gaps[0]?.date}）` : '這班還沒有課表');

  const marks = marksOf(data, cls);
  const offDays = [...marks.dayMarks, ...marks.periodMarks].filter((m) => (m.type ?? m.kind) !== 'makeup');
  item('calendar', '已匯入行事曆', offDays.length > 0, true, '沒有任何假期或停課標記，扣假的算法總節數會算多');

  const cal = data.school?.calendar ?? { dayMarks: [], periodMarks: [] };
  const gradeScoped = [...cal.dayMarks, ...cal.periodMarks].filter((m) => m.grades?.length && !m.classes?.length).length;
  const grade = normGrade(cls.grade ?? schoolClassOf(data, cls)?.grade);
  item('grade', '班級年級已設定', !(gradeScoped > 0 && grade == null), true,
    `行事曆有 ${gradeScoped} 筆只適用某些年級的標記，這班沒有設定年級，這些標記都沒有扣除`);

  // 待確認的調課只擋相關的科目（原訂節次的科目、改訂節次原本的科目）；對不到科目時擋整班
  const pendingMoves = movesOf(data, cls, { withPending: true }).filter((m) => m.pending);
  const touched = new Set();
  let unknown = false;
  for (const m of pendingMoves) {
    let from = null;
    try { from = result.schedule?.baseDay?.(m.from?.date)?.get(String(m.from?.period ?? '').trim())?.subject ?? null; } catch { /* 日期錯誤：對不到科目 */ }
    const to = result.schedule?.days?.get(m.to?.date)?.get(String(m.to?.period ?? '').trim())?.subject;
    if (!from) unknown = true;
    for (const s of [from, to]) if (s) touched.add(s);
  }
  item('moves', '調課都已確認', pendingMoves.length === 0, true,
    `有 ${pendingMoves.length} 筆調課待確認，還沒套用到課表${unknown ? '' : `（影響${[...touched].join('、')}）`}`);
  if (!unknown && pendingMoves.length) out.at(-1).subjects = [...touched];

  item('moves_imported', '調課單都已匯入', movesConfirmed(data, result.attendance?.stamps), false, '正式判定前請確認本學期的調課單都已匯入；確認後才能下載證據報告與總表');

  const students = trackedStudents(cls);
  const hasLeave = (result.attendance?.absences?.length ?? 0) + (result.attendance?.rollAbsences?.length ?? 0) + (cls.absences ?? []).length > 0;
  item('leave', '已有請假或缺曠資料', students.length === 0 || hasLeave, false, '還沒有任何請假或缺曠資料，每位學生都會是 0 節');

  const pend = (result.students ?? []).filter((st) => st.pendingVerify).length;
  item('attendance', '缺曠匯入驗算通過', pend === 0, false, `${pend} 位學生缺曠驗算不一致（這些學生各自暫停判定）`);

  const cc = result.crosscheck;
  item('crosscheck', '第二套算法驗算一致', !!cc && cc.ok, false,
    cc?.mismatches?.length ? `${cc.mismatches.length} 處不一致（相關科目暫停判定）` : '沒有執行驗算');

  const errs = [...(result.anomalies ?? []), ...(result.students ?? []).flatMap((st) => st.anomalies)].filter((a) => a.severity === 'error').length;
  item('errors', '沒有待處理的錯誤', errs === 0, false, `${errs} 筆錯誤，相關科目暫停判定，處理後才會顯示結果`);
  return out;
}

/**
 * 一班的計算會用到的全部資料：學期、計算設定、全校行事曆、這班的課表與調課、這班自己的資料、缺曠匯入。
 * 直接比對內容，不靠「哪個動作改了什麼」的記錄，所以不會漏掉該重算的情況。
 * buildInput、readinessChecks 若改用到其他資料，這裡要一起加。
 */
function inputSignature(data, cls) {
  const real = data.classes.find((c) => c.id === cls.id) ?? cls;
  return `${JSON.stringify([data.semester, data.settings, data.school?.calendar, schoolClassOf(data, real), real])}\u0003${attendanceSignature(data)}`;
}

/** 計算。資料版本沒變直接用上次的結果；版本變了但這一班用到的資料沒變（例如改的是別班），也不重算 */
const cache = new Map();   // 班級 id → { rev, sig, result }
export function compute(data, cls, rev) {
  if (!canCompute(data, cls)) return null;
  const hit = cache.get(cls.id);
  if (hit && hit.rev === rev) return hit.result;
  const sig = inputSignature(data, cls);
  if (hit && hit.sig === sig) { hit.rev = rev; return hit.result; }
  let result;
  try {
    // 引擎輸入與缺曠匯入狀態一起組，全校缺曠只合併一次
    const { input, att } = buildInput(data, data.classes.find((c) => c.id === cls.id) ?? cls);
    result = computeClass(input);
    // 缺曠匯入：核對每科計算收到全部計入缺席；驗算不一致的學生標「待驗算」，畫面不顯示數字、不出報告
    att.reconcile = reconcileAttendance(att, result);
    for (const st of result.students ?? []) if (att.pending.has(st.student.id)) st.pendingVerify = att.pending.get(st.student.id);
    result.attendance = att;
    attachOtherRecords(att, result);
    // 驗算機制 B：第二套算法獨立重算總節數與分子，逐項比對
    try { result.crosscheck = crossCheck(input, result); }
    catch (e) { result.crosscheck = { skipped: null, ok: false, checked: 0, mismatches: [{ kind: 'failed', message: `第二套算法執行失敗（${e.message}）` }] }; }
    // 驗算機制 D：判定前檢查資料是否齊全
    result.readiness = readinessChecks(data, data.classes.find((c) => c.id === cls.id) ?? cls, result);
    // 驗算機制 A：有錯誤、驗算不一致或檢查沒過時，受影響的科目暫停判定
    applyHolds(result, { crosscheck: result.crosscheck, classIssues: result.readiness.filter((c) => c.blocking && !c.ok) });
  } catch (e) { result = { error: e }; }
  cache.set(cls.id, { rev, sig, result });
  return result;
}

/**
 * 跨班總覽：每個有 0 學分檢核對象的班各算一次，再把學生合併成一張清單（每位附 classId、className）。
 * 回傳形狀與 computeClass 相同（subjects 為各班科目聯集），另有 classes：[{ cls, result }]。
 */
export function computeAll(data, rev, classes = trackedClasses(data)) {
  const parts = [];
  for (const c of classes) {
    const r = compute(data, c, rev);
    if (r && !r.error) parts.push({ cls: c, result: r });
  }
  if (!parts.length) return null;
  const subjects = new Map();
  for (const { result } of parts) for (const s of result.subjects) {
    const hit = subjects.get(s.subject);
    if (!hit) subjects.set(s.subject, { ...s });
    else if (hit.credits !== s.credits) hit.credits = null;   // 各班學分不同 → 表頭不寫學分
  }
  const prefix = (cls, list) => list.map((a) => ({ ...a, classId: cls.id, message: `${cls.name}：${a.message}` }));
  return {
    meta: parts[0].result.meta,
    classes: parts,
    subjects: [...subjects.values()],
    students: parts.flatMap(({ cls, result }) => result.students.map((st) => ({ ...st, classId: cls.id, className: cls.name }))),
    anomalies: parts.flatMap(({ cls, result }) => prefix(cls, result.anomalies)),
    nonCreditSubjects: [...new Set(parts.flatMap(({ result }) => (result.nonCreditSubjects ?? []).map((s) => s.subject ?? s)))],
  };
}

/** 依課表出現順序排科目（國英數…）；versions 可給一個班的 cls（含 timetableVersions）或版本陣列 */
export function subjectOrder(clsOrVersions) {
  const order = new Map();
  let k = 0;
  const versions = Array.isArray(clsOrVersions) ? clsOrVersions : clsOrVersions.timetableVersions ?? [];
  for (const v of versions) {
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
