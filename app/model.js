// 資料模型：存檔的資料結構、預設值、組成計算引擎的輸入。
import { DEFAULT_AM_LAST, DEFAULT_MODE_RULES, DEFAULT_OFFICIAL_MODE, MARK_TYPES, computeClass, dates, importers, officialModeOf, MODE_LABELS } from '../src/index.js';
import { classCodeRulesOf, classRulesOf, migrateRules, ruleStamp, studentRulesOf } from './rules.js';
import { attachOtherRecords, attendanceFor, attendanceSignature, importStamps, reconcileAttendance } from './attendance.js';
import { inRange } from '../src/attendance/merge.js';
import { normalizeLeaveType, DEFAULT_COUNTED_PERIODS, countablePeriods, ABSENT_ALERT_THRESHOLD, absentAlertOf } from '../src/constants.js';
import { issuedDateOf, autoSupersede } from '../src/schedule.js';
import { classCopyWins } from '../src/slips.js';
import { monthDay, localDay } from '../src/date.js';
import { compareSubjects, compareSubjectRows, subjectRank } from '../src/subject-order.js';
import { withResumes } from '../src/import/common.js';
import { crossCheck } from '../src/crosscheck.js';
import { applyHolds } from '../src/gate.js';
import { applyMoveNotices, moveNotices, isMoveProblem } from '../src/move-notices.js';
import { applyRanges, moveItems } from '../src/uncertainty.js';
import { overlayOf, rollAbsences, cellKey } from './roll.js';
import { applyCalendarRules, calRulesOf, effectiveModeRules } from '../src/calendar-rules.js';
import { isReviewed } from './decisions.js';
import { emptyFixedSettings, gradeEndDate, syncFixed } from './fixed.js';
import { DEFAULT_KEEP_BACKUPS, DAILY_BACKUP_DAYS } from './storage.js';

// 2：三種節數算法定案（2026-12-11）。新增始業式、休業式扣除類別；「學分×週數」零星週算整週。
// 3：Issue #9 全校每日正式課表（2026-12-11）。課表、調課、行事曆標記改存全校一份（data.school）；
//    每班多「0 學分檢核對象」scope（class 整班／students 挑學生／none 不檢核）與 trackedStudentIds。
// 4：扣除清單（2026-12-23）。行事曆標記多 actual／actualAt（單筆指定實際上課扣不扣），settings.ceremonies
//    （始業式、休業式的停用與調整），全校行事曆多 trash（刪掉可復原）。舊存檔沒有這些欄位，計算結果不變，不需遷移。
// 5：模擬考預設改為列為上課（2026-12-26），舊存檔的「實際上課扣模擬考」改掉一次並提示
// 6：分母規則定案（2026-12-26）。「到校都算」只扣假日、天災停課、考試節次，且改為正式判定預設；舊存檔換一次並提示。
// 8：零星週改回按實際上課日算、休業式中午以後不列入（2026-12-27），提示一次
// 9：預設檢核全校，舊存檔自動改整班（2026-12-28）
// 10：行事曆判讀規則（2026-12-28 清單第 17 項）：活動不扣、考試整天扣等，舊存檔的全校行事曆照規則整理一次並提示
// 11：休業式上午改回照常上課、拿掉「休業式整天不上課」判讀規則（2026-12-29），舊存檔的扣除勾選一併拿掉休業式並提示
// 14：匯入的課表、調課、缺曠記解析版號（#310）；沒有版號的舊資料當成舊規則讀的，不用改內容
// 15：調課單科目對應、姓名改正、缺曠代碼對照搬進 data.rules（#319），判定不變
export const DATA_VERSION = 16;

export const SCOPES = Object.freeze({ class: '整班', students: '只挑幾位', none: '不檢核' });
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
    decisions: [],                 // 第 16 版（#330）：人工決定紀錄、預警通知、申復結果（app/decisions.js）
    warnings: [],
    appeals: [],
    finals: [],                    // #328：學期最終定案與解除紀錄（app/final.js）
    semester: { startDate: '', endDate: '', label: '' },
    settings: {
      modeRules: { broad: [...DEFAULT_MODE_RULES.broad], loose: [...DEFAULT_MODE_RULES.loose] },
      markTypes: {},               // 自訂扣除類別 { key: 名稱 }
      weekRule: 'partialActual',   // 'partialActual'（零星週按實際上課日，預設）| 'count'（指定週數）
      weekCount: null,
      near: { numerator: 1, denominator: 4 },
      officialMode: DEFAULT_OFFICIAL_MODE,   // 正式判定依哪一種算法（計算設定可改）
      absentAlert: ABSENT_ALERT_THRESHOLD,   // 曠課（含缺）達幾節提示
      autoSeat: true,
      schoolName: '',
      signers: '',
      schoolSummarySign: false,     // 全校總表是否印簽核欄
      reportSections: null,        // 缺課明細表「自選」勾選的項目；null＝尚未自選
      noMoves: false,              // 使用者按了「本學期沒有調課」：調課單這一步算完成
      movesConfirmed: null,        // 「調課單都已匯入」的確認 { sig, at }；調課單或缺曠有新匯入就要再確認
      amLast: DEFAULT_AM_LAST,     // 停課半天：上午＝第 1～amLast 節，下午＝之後到第 7 節
      calRules: {},                // 行事曆判讀規則（src/calendar-rules.js）：{ 規則: false } 才是關；沒寫＝開
      ceremonies: {},              // 始業式、休業式（不上課的節次「自動」兩列）：false＝停用，或 { date, periods, actual, actualAt }
      countedPeriods: null,        // 第 15 項：計入節次範圍；null＝第 1～7 節
      creditRules: null,           // 有學分的課的排除規則 { keywords }；null＝預設（彈性、充實、自主學習、社團、自治、輔導、課後）；只看課名，不看時段
      semesterCredits: null,       // 分學期的應有學分 { '1-1'…'3-2' }；null＝預設（高一 31、高二高三 30）。只用來提醒學分對不上
      deliveryMarkers: null,       // 授課標記字樣（陣列）；null＝預設「雙語」，空陣列＝都不拿掉
      finalWait: { n: 7, unit: 'school' },   // #328：缺曠定案等待期
      warningNote: '',             // 預警單「三、說明」最後的本校附註
      backupKeep: DEFAULT_KEEP_BACKUPS,   // 資料夾模式保留最近幾份備份（只能比預設多）
      backupDays: DAILY_BACKUP_DAYS,      // 更早的每天留一份，保留幾天（只能比預設多）
      defaultScope: 'school',      // 第 15 項：打開時看「全校」或「上次看的班」（'school' | 'last'）
      defaultPage: 'home',         // 打開時先看「首頁」（預設）、「檢核結果」('results') 或「待處理」('todo')
      homeroomClass: '',           // 我是哪一班的導師（班名；首頁預設看那一班，§52）
      defaultSort: 'seat',         // 第 15 項：學生名單預設排序（seat 座號｜counted 計入 1/3｜near 接近 1/3）
      listSize: 50,                // 第 15 項：名單一次顯示幾人，其餘按「全部顯示」
      fixedItems: emptyFixedSettings(),   // 第 20 項：固定行事表刪掉的內建項目、自己新增的項目（開新學期帶過去）
    },
    fixed: { manual: {} },         // 第 20 項：這學期固定行事手動填的日期 { 項目: [{ date, endDate?, followWeekday? }] }
    school: emptySchool(),
    classes: [],
    currentClassId: null,
    attendance: { imports: [] },   // 學生缺曠檔匯入（存原始格子，每次重新解析驗算；見 app/attendance.js）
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
  // 有首頁以前 'overview' 是預設值，分不出是不是自己選的：一律改到首頁；之後自己選檢核結果存 'results'
  if (s.defaultPage === 'overview') s.defaultPage = 'home';
  if (fromVersion < 2) {
    if (s.modeRules) {
      const mr = { ...s.modeRules };
      for (const m of ['broad']) {
        const list = [...(mr[m] ?? [])];
        for (const t of ['opening', 'closing']) if (!list.includes(t)) list.push(t);
        mr[m] = list;
      }
      s.modeRules = mr;
    }
    if (s.weekRule !== 'count') s.weekRule = 'partialActual';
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
  // 第 8 版：零星週改回按實際上課日算（使用者 2026-12-27）。結果會變，畫面提示一次
  if (fromVersion < 8 && (s.modeRules || s.officialMode)) {
    if (s.weekRule !== 'count') { s.weekRule = 'partialActual'; s.weekNotice = true; }
    delete s.closingNotice;   // 併在同一則提示
    if (s.weekRule === 'count') s.closingNotice = true;
  }
  // 第 11 版：休業式各算法上午都照常上課（使用者 2026-12-29）。舊存檔的扣除勾選拿掉休業式、規則開關拿掉；結果會變，提示一次
  if (fromVersion < 11 && (s.modeRules || s.officialMode)) {
    if (s.calRules?.closingWholeDay !== false || s.modeRules?.broad?.includes('closing')) s.morningNotice = true;
    if (s.modeRules) {
      const drop = (list) => (list ?? []).filter((t) => t !== 'closing');
      s.modeRules = { ...s.modeRules, broad: drop(s.modeRules.broad) };
    }
  }
  // 第 12 版：拿掉「只算授課」（使用者 2026-12-29）。只剩「到校都算」「照學分算」，照學分算固定不扣；有影響到的提示一次
  if (fromVersion < 12 && (s.modeRules || s.officialMode)) {
    const notice = {};
    if (s.officialMode === 'narrow') { s.officialMode = DEFAULT_OFFICIAL_MODE; notice.official = true; }
    if (s.modeRules?.loose?.length) notice.loose = true;
    const custom = Object.values(s.markTypes ?? {});
    if (custom.length) notice.custom = custom;
    if (Object.keys(notice).length) s.narrowNotice = notice;
    if (s.modeRules) {
      const { narrow, ...rest } = s.modeRules;
      s.modeRules = { ...rest, loose: [] };
    }
    delete s.mockNotice;
  }
  if (s.calRules && 'closingWholeDay' in s.calRules) {
    const { closingWholeDay, ...rest } = s.calRules;
    s.calRules = rest;
  }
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
  for (const k of ['decisions', 'warnings', 'appeals', 'finals']) need(d[k], Array.isArray, '決定紀錄');
  for (const c of [...(d.classes ?? []), ...Object.values(d.school?.classes ?? {})]) {
    if (!obj(c)) bad('班級');
    for (const [k, what] of [['students', '名單'], ['absences', '請假'], ['timetableVersions', '課表'], ['moves', '調課']]) need(c[k], Array.isArray, what);
  }
  checkIds(d);
}

/**
 * 班級、學生的內部識別碼不能重複或空白：缺曠靠它對到人，重複時兩個人會共用同一筆缺曠。
 * 舊存檔有同名的兩個班、同一位學生各一份的情形（migrateToV3 會處理），所以不同班而且是同一人時不擋。
 */
function checkIds(d) {
  const stop = (what) => { throw new Error(`存檔內容不完整（${what}），可能已損壞或被改過，沒有開啟。請改用「備份」資料夾裡的檔案。`); };
  const classIds = new Map();
  const people = new Map();
  for (const c of d.classes ?? []) {
    if (c.id != null && classIds.has(c.id)) stop(`「${classIds.get(c.id)}」和「${c.name}」的班級識別碼相同`);
    if (c.id != null) classIds.set(c.id, c.name);
    for (const s of c.students ?? []) {
      const who = `${c.name ?? ''} ${s?.name || `座號 ${s?.seat ?? '?'}`}`.trim();
      if (s?.id == null || s.id === '') stop(`${who} 沒有學生識別碼`);
      const had = people.get(s.id);
      if (had && (had.c === c || had.s.name !== s.name || String(had.s.studentNo ?? '') !== String(s.studentNo ?? ''))) stop(`${had.who} 和 ${who} 的學生識別碼相同`);
      people.set(s.id, { c, s, who });
    }
  }
}

/** 記下某生某個選修／分組時段實際修的課名（#331）；空白＝清掉。只影響顯示與報表，不影響計算 */
export function setActualCourse(cls, studentId, subject, name) {
  const all = { ...(cls.actualCourses ?? {}) };
  const mine = { ...(all[studentId] ?? {}) };
  const text = String(name ?? '').trim().slice(0, 40);
  if (text) mine[subject] = text; else delete mine[subject];
  if (Object.keys(mine).length) all[studentId] = mine; else delete all[studentId];
  cls.actualCourses = all;
}

/** 舊資料補齊欄位，並依 dataVersion 遷移。格式不對或版本比程式新時丟出中文訊息 */
export function normalizeData(d) {
  checkShape(d);
  const base = emptyData();
  const from = Number.isInteger(d.dataVersion) ? d.dataVersion : 1;
  const settings = migrateSettings(d.settings ?? {}, from);
  const out = { ...base, ...d, dataVersion: DATA_VERSION, settings: { ...base.settings, ...settings }, semester: { ...base.semester, ...(d.semester ?? {}) } };
  out.settings.modeRules = { ...base.settings.modeRules, ...(settings.modeRules ?? {}), loose: [] };   // 照學分算固定不扣
  out.settings.ceremonies = { ...(settings.ceremonies ?? {}) };
  const v3 = from < 3 ? migrateToV3(d) : { school: d.school, classes: d.classes ?? [] };
  out.school = normalizeSchool(v3.school);
  out.classes = v3.classes.map((c) => {
    const x = { ...newClass(c.name), ...c };
    if (!x.classKey) x.classKey = classKeyOf(x.name);
    if (!SCOPES[x.scope]) x.scope = 'class';
    return x;
  });
  const note = {};
  if (from < 9) {
    const changed = migrateSchoolWide(out);
    if (changed) note.schoolWide = changed;
  }
  for (const c of out.classes) c.scope = 'class';   // 2026-12-30：不再挑檢核班級，有名單的班全部檢核
  if (from < 10) {
    const ruled = migrateCalendarRules(out);
    if (ruled) note.calRules = ruled;
  }
  // 第 13 版（#320）：補充課表到期後接回原課表
  if (from < 13) {
    for (const sc of Object.values(out.school.classes)) {
      const list = sc.timetableVersions ?? [];
      const next = withResumes(list, out.semester);
      if (next.length === list.length) continue;
      sc.timetableVersions = next;
      note.resumed = (note.resumed ?? 0) + 1;
    }
  }
  migrateRules(out);   // 第 15 版（#319）：舊欄位有東西才搬
  out.fixed = { manual: { ...(d.fixed?.manual ?? {}) } };
  out.settings.fixedItems = { removed: [...(settings.fixedItems?.removed ?? [])], custom: [...(settings.fixedItems?.custom ?? [])] };
  syncFixed(out);
  if (Object.keys(note).length) migrationNotes.set(out, note);
  if (!out.classes.some((c) => c.id === out.currentClassId)) out.currentClassId = out.classes[0]?.id ?? null;
  return out;
}

/**
 * 第 9 版 → 第 10 版：全校行事曆照判讀規則整理一次（活動、開學典禮不扣也不再待確認；考試整天扣；
 * 學期最後一場期末考最後一天，沒考的年級扣下午）。整理前的項目記在 calendar.ruled，關掉規則就復原。
 * 回傳 { activity, exam }：拿掉的活動筆數、改成整天的考試筆數；都沒有回傳 null。
 */
export function migrateCalendarRules(data) {
  const before = data.school?.calendar;
  if (!before) return null;
  data.school.calendar = applyCalendarRules(before, calRulesOf(data.settings), { amLast: data.settings.amLast });
  const n = (k) => (data.school.calendar.ruled ?? []).filter((r) => r.rule === k && !r.added).length;
  const out = { activity: n('activity'), exam: n('examWholeDay') };
  return out.activity || out.exam ? out : null;
}

/** 這次打開時做過的一次性移轉（不寫進存檔；給畫面顯示一次） */
const migrationNotes = new WeakMap();
export const migrationNoteOf = (data) => migrationNotes.get(data) ?? null;

/**
 * 第 8 版 → 第 9 版（2026-12-28 使用者定案「舊存檔自動全部改整班」）：預設檢核全校。
 * - 已有的班級：不檢核、只挑幾位 → 整班檢核（名單、請假、補登都不動）。
 * - 全校課表裡有、還沒有班級紀錄的班（以前的「只看課表」）→ 建立班級紀錄、整班檢核，名冊之後照第 1 步匯入。
 * 只在讀進第 8 版以前的存檔時做一次；之後在進階設定改的「不檢核」「只挑幾位」存成第 9 版，不會再被改回來。
 * 回傳改成整班的班數。
 */
export function migrateSchoolWide(data) {
  let n = 0;
  for (const c of data.classes) if (c.scope !== 'class') { c.scope = 'class'; n++; }
  const have = new Set(data.classes.map((c) => c.classKey));
  const add = Object.entries(data.school?.classes ?? {}).filter(([k]) => !have.has(k));
  for (const [k, sc] of add) {
    const c = newClass(sc.className ?? k, 'class');
    c.classKey = k;
    c.grade = sc.grade != null ? sc.grade + 9 : null;   // 和 ensureClassRecord 相同：全校課表記 1～3，班級記 10～12
    c.homeroomTeacher = sc.homeroomTeacher ?? '';
    data.classes.push(c);
    n++;
  }
  return n;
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

/**
 * 這一版課表匯入時沒讀對、而且落在計入節次（或看不出是哪一節）的地方（#269）。
 * 第 0、8、9 節沒有勾選計入時只提醒。
 */
export function countedReadIssues(data, version) {
  const counted = new Set(countedPeriodsOf(data.settings).map(String));
  return (version.readIssues ?? []).filter((i) => i.period == null || counted.has(String(i.period)));
}

/** 讓這班暫停正式判定的課表版本：有上面那種問題、還沒按「確認無誤」、期間在本學期內 */
export function unreadVersions(data, cls) {
  const { startDate, endDate } = data.semester;
  return timetableOf(data, cls).filter((v) => !v.readIssuesOk
    && !(v.startDate && endDate && v.startDate > endDate) && !(v.endDate && startDate && v.endDate < startDate)
    && countedReadIssues(data, v).length);
}

/** 調課：預設排除「待確認」的（pending），引擎不套用；withPending 給檢視用 */
export function movesOf(data, cls, { withPending = false } = {}) {
  const list = autoSupersededOf(data, schoolClassOf(data, cls)).moves;
  return withPending ? list : list.filter((m) => !m.pending);
}

/**
 * 後發的調課自動取代先前不一致的調課（第 9 項，src/schedule.js autoSupersede）。
 * 回傳的 moves 和原本一筆對一筆：被取代的是複本（cancelled、autoReplacedBy），原存檔不動；按「恢復」設 keep 後就不再自動取代。
 * 資料沒變就用上次的結果（每次重畫都會問）。
 */
const autoMemo = new WeakMap();   // 全校課表的一班 → { sig, value }
export function autoSupersededOf(data, sc) {
  const list = sc?.moves ?? [];
  if (!list.length || !data.semester?.startDate || !data.semester?.endDate) return { moves: list, replaced: [] };
  const dayMarks = (data.school?.calendar?.dayMarks ?? []).filter((m) => m.type === 'makeup');
  const semester = { startDate: data.semester.startDate, endDate: data.semester.endDate };
  const sig = JSON.stringify([semester, sc.timetableVersions, list, dayMarks]);
  const hit = autoMemo.get(sc);
  if (hit?.sig === sig) return hit.value;
  // 班級通知單還待確認時引擎看不到它，先在這裡標好：同一天發的教師聯不可代替它調課（classWins）
  const wins = [...classCopyWins(list)].filter(([, r]) => r.by.pending);
  const marked = new Map(wins.map(([m, { by }]) => [m, { ...m, classWins: { id: by.id, sheetId: by.sheetId, issuedDate: issuedDateOf(by), to: by.to } }]));
  const all = list.map((m) => marked.get(m) ?? m);
  const live = all.filter((m) => !m.pending);
  let value = { moves: all, replaced: [] };
  try {
    const r = autoSupersede({ semester, timetableVersions: sc.timetableVersions ?? [], moves: live, dayMarks });
    if (r.replaced.length) {
      const swap = new Map(live.map((m, i) => [m, r.moves[i]]));
      value = { moves: all.map((m) => swap.get(m) ?? m), replaced: r.replaced };
    }
  } catch { /* 算不出來就照原樣，引擎會另外列出錯誤 */ }
  autoMemo.set(sc, { sig, value });
  return value;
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
  const out = { count: 0, appliedThrough: null, latestIssued: null, unknown: false, pending: 0 };
  for (const cls of classes) {
    const saved = movesOf(data, cls, { withPending: true });
    if (!saved.length) continue;
    out.count += saved.length;
    out.pending += saved.filter((m) => m.pending && !m.cancelled).length;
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
  const strip = ({ grades, classes, fixed, ...rest }) => rest;
  const cal = data.school?.calendar ?? { dayMarks: [], periodMarks: [] };
  // 固定行事表（第 20 項）：依規定推算或手動填的日期另外加；手動填蓋過的行事曆項目不再扣
  const fx = data.school?.fixedMarks ?? {};
  const off = new Set(fx.off ?? []);
  const live = (m) => !off.has(`${m.source}|${m.date}`) && applies(m);
  return {
    dayMarks: [...(cls.dayMarks ?? []), ...cal.dayMarks.filter(live).map(strip), ...(fx.dayMarks ?? []).filter(applies).map(strip)],
    periodMarks: [...(cls.periodMarks ?? []), ...cal.periodMarks.filter(live).map(strip), ...(fx.periodMarks ?? []).filter(applies).map(strip)],
  };
}

/** 被檢核的學生：名單上全部（使用者 2026-12-30：有多少資料就檢核多少，不再挑班、挑學生） */
export function trackedStudents(cls) {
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
export function engineInput(data, clsOrView, { today } = {}) {
  return buildInput(data, clsOrView, today).input;
}

/**
 * 設定頁「計入節次範圍」：學校改過才回傳（排序好的節次陣列），和預設第 1～7 節相同或設定不合法回傳 null。
 * 會改變判定：應出席節數、分子與曠課累計都只算這幾節。第 8 節固定不計（存檔裡勾了也略過）。
 */
export function customCountedPeriods(settings) {
  const list = countablePeriods([...new Set((settings?.countedPeriods ?? []).map(Number).filter((p) => Number.isInteger(p) && p >= 0 && p <= 9))]).sort((a, b) => a - b);
  if (!list.length || list.join() === DEFAULT_COUNTED_PERIODS.join()) return null;
  return list;
}
/** 行事曆照目前開著的判讀規則重整一次（切規則、改上午節數、改考試項目之後呼叫；重複呼叫結果相同） */
export function syncCalendar(data) {
  const cal = data.school?.calendar;
  if (!cal) return;
  // 原物件就地更新：呼叫端（例如存檔中途刪掉自動列）可能還拿著同一個物件
  const next = applyCalendarRules(cal, calRulesOf(data.settings), { amLast: data.settings.amLast });
  for (const k of Object.keys(cal)) if (!(k in next)) delete cal[k];
  Object.assign(cal, next);
}
/** 實際用來算的各算法扣除類別（判讀規則「休業式整天扣」會讓兩種算法都扣休業式上午） */
export const modeRulesOf = (data) => effectiveModeRules(data.settings.modeRules, calRulesOf(data.settings));
/** 設定頁的數字欄位：正整數才收。清空曠課提示節數＝回預設；清空週數＝還沒指定 */
export function numberSetting(key, text) {
  const n = parseInt(text, 10);
  if (Number.isFinite(n) && n > 0) return n;
  return key === 'absentAlert' ? ABSENT_ALERT_THRESHOLD : null;
}
/** 目前計入的節次（畫面顯示用） */
export const countedPeriodsOf = (settings) => customCountedPeriods(settings) ?? [...DEFAULT_COUNTED_PERIODS];

/** 組引擎輸入，同時回傳這班的缺曠匯入狀態（compute 共用，不必再合併一次全校缺曠） */
function buildInput(data, clsOrView, today = localDay()) {
  // 檢視用物件的標記已合併過，改用原始班級資料，避免重複
  const cls = clsOrView?.isView ? data.classes.find((c) => c.id === clsOrView.id) ?? clsOrView : clsOrView;
  const s = data.settings;
  const semester = { startDate: data.semester.startDate, endDate: data.semester.endDate };
  // 固定行事表：高三畢業典禮之後不算節數（下學期節數算到這天）
  const lastDay = gradeEndDate(data, normGrade(cls?.grade ?? schoolClassOf(data, cls)?.grade));
  if (lastDay) semester.endDate = lastDay;
  if (s.weekRule === 'count' && Number.isInteger(s.weekCount) && s.weekCount > 0) semester.weekCount = s.weekCount;
  const marks = marksOf(data, cls);
  const students = trackedStudents(cls);
  const ids = new Set(students.map((x) => x.id));
  const { att, manual } = absencesOf(data, cls, ids);
  const input = {
    semester,
    weekRule: 'partialActual',   // 零星週按實際上課日（2026-12-27 定案）；指定週數時由 semester.weekCount 決定
    timetableVersions: timetableOf(data, cls),
    moves: movesOf(data, cls),
    dayMarks: marks.dayMarks,
    periodMarks: marks.periodMarks,
    markTypes: s.markTypes,
    modeRules: effectiveModeRules(s.modeRules, calRulesOf(s)),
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
  // 今天以後的缺曠是預排請假，不算缺課（#312）；沒有這種紀錄就不帶，報告指紋不變
  if ([...input.absences, ...att.others].some((a) => a.date > today)) input.asOf = today;
  // 沒動過就不帶：引擎照開學日、休業式日期自動扣，舊資料的輸入（與報告指紋）也不變
  if (Object.keys(s.ceremonies ?? {}).length) input.ceremonies = s.ceremonies;
  // 行事曆判讀規則「活動一律不扣」：開學典禮當天正式上課，不自動扣始業式
  if (calRulesOf(s).activity) input.ceremonies = { ...(input.ceremonies ?? {}), opening: false };
  // 計入節次範圍（第 15 項）：改過才帶，沒改過的資料報告指紋不變
  const counted = customCountedPeriods(s);
  if (counted) input.countedPeriods = counted;
  // 有學分的課的排除規則（課名關鍵字）：改過才帶
  if (s.creditRules) input.creditRules = s.creditRules;
  // 授課標記字樣：改過才帶
  if (s.deliveryMarkers) input.deliveryMarkers = s.deliveryMarkers;
  // 曠課提示節數：改過才帶
  if (absentAlertOf(s.absentAlert) !== ABSENT_ALERT_THRESHOLD) input.absentAlert = s.absentAlert;
  // 上下午分界（休業式下午沒有課）：改過才帶
  if (s.amLast !== DEFAULT_AM_LAST) input.amLast = s.amLast;
  // 這班的學生對應、班名對應、限班代碼規則決定紀錄算給誰、算不算：有才帶，沒有的資料報告指紋不變
  const rules = [...studentRulesOf(data).filter((r) => r.scope.classKey === cls.classKey), ...classRulesOf(data).filter((r) => r.to === cls.classKey), ...classCodeRulesOf(data).filter((r) => r.scope.classKey === cls.classKey)].map(ruleStamp).sort();
  if (rules.length) input.rules = rules;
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
    .map((a) => ((att.coverOf.get(a.studentId) ?? []).some((r) => inRange(r, a.date, a.period)) ? { ...a, superseded: true } : a));
  att.skippedManual = all.filter((a) => att.covered.has(key(a)) && !overlay.has(key(a))).length;
  att.supersededManual = manual.filter((a) => a.superseded).length;
  const major = new Set(majorMarksOf(cls).map(key));
  for (const a of all) if (a.majorEvent && normalizeLeaveType(a.type) === 'personal' && (att.covered.has(key(a)) || overlay.has(key(a)))) major.add(key(a));
  const markMajor = (a) => (a.type === 'personal' && major.has(key(a)) ? { ...a, majorEvent: true } : a);
  if (overlay.size) att.absences = att.absences.filter((a) => !overlay.has(key(a)));
  att.absences = att.absences.map(markMajor);
  att.others = att.others.filter((a) => !overlay.has(key(a)));
  att.rollAbsences = rollAbsences(overlay, ids).map(markMajor);
  return { att, manual: [...manual, ...att.rollAbsences, ...att.unreadable] };
}

/** 一個行事曆活動的識別：同一天、同名稱 */
export const activityKey = (date, label) => `${date}|${label}`;

/** 活動上可以設為「不計」的假別：曠課與缺。事假等請過的假不受影響 */
export const SKIPPABLE_TYPES = Object.freeze(['absent', 'missing']);

/**
 * 舊版（1.18 以前）「活動上的曠課設為不計」（cls.activityDecisions）的套用方式。
 * 1.19 起改成通案規則：缺曠算不算一律跟該節是否計入應出席節數，這個函式只留給升級影響比對用。
 */
function legacyActivitySkip(cls, marks, absences) {
  const skip = Object.entries(cls.activityDecisions ?? {}).filter(([, v]) => v === 'skip').map(([k]) => k);
  if (!skip.length) return absences;
  const all = [...marks.dayMarks, ...marks.periodMarks];
  const hit = (a) => all.some((m) => m.date <= a.date && a.date <= (m.endDate ?? m.date) && skip.includes(activityKey(m.date, m.label ?? ''))
    && (!m.periods?.length || m.periods.map(String).includes(String(a.period))));
  return absences.map((a) => (SKIPPABLE_TYPES.includes(normalizeLeaveType(a.type)) && hit(a) ? { ...a, activitySkipped: true } : a));
}

/** 這班還有沒看過的舊「活動上的曠課設為不計」決定 */
export const hasLegacyActivitySkips = (cls) => !cls?.activityDecisionsReviewed && Object.values(cls?.activityDecisions ?? {}).includes('skip');

/**
 * 升級影響（第 5 項）：舊資料設過「全部改為不計」的活動，1.19 起照節次規則算。
 * 用同一份輸入各算一次（舊規則／新規則），列出分子或判定等級改變的學生科目（正式算法、不排除重大變故）。
 * @returns {{ rows: { studentId, seat, name, subject, before: {numerator, level}, after: {numerator, level} }[], levelChanged: number, numeratorOnly: number } | null}
 */
const impactMemo = new Map();   // 班級 id → { sig, value }：每次重畫都會問，算兩次引擎太重，資料沒變就用上次的
export function legacyActivityImpact(data, cls) {
  const real = data.classes.find((c) => c.id === cls?.id) ?? cls;
  if (!hasLegacyActivitySkips(real) || !canCompute(data, real)) return null;
  const sig = inputSignature(data, real);
  const hit = impactMemo.get(real.id);
  if (hit?.sig === sig) return hit.value;
  const value = legacyImpactOf(data, real);
  impactMemo.set(real.id, { sig, value });
  return value;
}
function legacyImpactOf(data, real) {
  const { input } = buildInput(data, real);
  const mode = officialModeOf(data.settings.officialMode);
  const before = computeClass({ ...input, absences: legacyActivitySkip(real, marksOf(data, real), input.absences) });
  const after = computeClass(input);
  const rows = [];
  for (const st of after.students ?? []) {
    const old = before.students?.find((x) => x.student.id === st.student.id);
    for (const sr of st.subjects) {
      const o = old?.subjects.find((x) => x.subject === sr.subject)?.modes[mode].noExclusion;
      const n = sr.modes[mode].noExclusion;
      if (!o || (o.numerator === n.numerator && o.level === n.level)) continue;
      rows.push({ studentId: st.student.id, seat: st.student.seat, name: st.student.name, subject: sr.subject,
        before: { numerator: o.numerator, level: o.level }, after: { numerator: n.numerator, level: n.level } });
    }
  }
  const levelChanged = rows.filter((r) => r.before.level !== r.after.level).length;
  return { rows, levelChanged, numeratorOnly: rows.length - levelChanged };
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

/** 這個班的學期結束日（高三等年級可能較早）；沒特別設定回傳空值 */
export const gradeEndDateOf = (data, cls) => gradeEndDate(data, normGrade(cls?.grade ?? schoolClassOf(data, cls)?.grade));

/** 某班的缺曠匯入狀態（待驗算的學生、被匯入檔取代的手動登記筆數） */
export function attendanceState(data, cls) {
  const real = data.classes.find((c) => c.id === cls?.id) ?? cls;
  return absencesOf(data, real, new Set(trackedStudents(real).map((x) => x.id))).att;
}

/** 計算結果裡已經有這班的缺曠狀態就直接用（只能讀），沒有結果才重算（#179） */
export const attendanceOf = (data, cls, result) => result?.attendance ?? attendanceState(data, cls);

export function canCompute(data, cls) {
  return !!(cls && data.semester.startDate && data.semester.endDate && data.semester.startDate <= data.semester.endDate);
}

/**
 * 套用請假貼上預覽的紀錄：有 classId 的寫到那一班（班級不存在就略過，不會改套到目前班級）；
 * 沒有 classId 的（只寫座號）寫到目前班級。學生不在該班名單裡也略過。
 * @returns {{ added: number, skipped: number }}
 */
export function applyLeaveRecords(data, list, currentClassId) {
  let added = 0, skipped = 0, replaced = 0;
  for (const { classId, replaceOf, ...a } of list) {
    const k = data.classes.find((x) => x.id === (classId ?? currentClassId));
    if (!k || !(k.students ?? []).some((s) => s.id === a.studentId)) { skipped++; continue; }
    if (replaceOf) {
      const before = (k.absences ?? []).length;
      k.absences = (k.absences ?? []).filter((x) => x.id !== replaceOf);
      replaced += before - k.absences.length;
    }
    k.absences = [...(k.absences ?? []), { id: uid('a'), ...a }];
    added++;
  }
  return { added, skipped, ...(replaced ? { replaced } : {}) };
}

/** 還在等使用者確認的調課：按過「取消這筆」的仍帶 pending（恢復後回到待確認），不算 */
export const isWaiting = (m) => !!m.pending && !m.cancelled;
export const pendingMovesOf = (data, cls) => movesOf(data, cls, { withPending: true }).filter(isWaiting);
/** 使用者按過「確認」解除的調課提示 */
export const dismissedNotices = (data) => new Set((data.pendingDone ?? []).filter((x) => x.action === 'ack' && x.key?.startsWith('movenote|')).map((x) => x.key));

/**
 * 判定前檢查（驗算機制 D）。每一項 { code, label, ok, blocking, message }；
 * blocking 且沒過的項目會讓整班暫停判定（見 src/gate.js）。
 */
export function readinessChecks(data, cls, result) {
  const dismissed = dismissedNotices(data);
  const out = [];
  // 沒達成時標題寫「還沒做的事」（設計稿第二份第 22 項）：label 是目標，todo 是還沒達成時的寫法
  const item = (code, label, ok, blocking, message, todo = label) => out.push({ code, label: ok ? label : todo, goal: label, ok, blocking, message: ok ? '' : message });
  const errors = (code) => (result.anomalies ?? []).filter((a) => a.code === code);

  const versions = timetableOf(data, cls);
  const gaps = errors('no_timetable_version');
  // 課表缺漏不暫停判定（2026-12-29 第五批第 3 項）：照算、標「暫定」、不出正式文件（見 docBlock）
  item('timetable', '課表涵蓋整學期', versions.length > 0 && gaps.length === 0, false,
    versions.length ? `${gaps.length} 個上課日沒有課表（例如 ${gaps[0]?.date}）` : '這班還沒有課表', versions.length ? '課表還沒涵蓋整學期' : '還沒匯入課表');

  // 課表沒讀對（#269，使用者 2026-12-30）：整班暫停正式判定，直到重新匯入或按「確認無誤」
  const unread = unreadVersions(data, cls).flatMap((v) => countedReadIssues(data, v));
  if (unread.length) item('timetable_errors', '課表沒有讀取錯誤', false, true, `有 ${unread.length} 處沒有讀對；核對後按「確認無誤」，或重新匯入並取代這一版`, '課表有讀取錯誤');

  const marks = marksOf(data, cls);
  const offDays = [...marks.dayMarks, ...marks.periodMarks].filter((m) => (m.type ?? m.kind) !== 'makeup');
  item('calendar', '已匯入行事曆', offDays.length > 0, true, '沒有任何假期或停課標記，排除假日的算法應出席節數會算多', '還沒匯入行事曆');

  const cal = data.school?.calendar ?? { dayMarks: [], periodMarks: [] };
  const gradeScoped = [...cal.dayMarks, ...cal.periodMarks].filter((m) => m.grades?.length && !m.classes?.length).length;
  const grade = normGrade(cls.grade ?? schoolClassOf(data, cls)?.grade);
  item('grade', '班級年級已設定', !(gradeScoped > 0 && grade == null), true,
    `行事曆有 ${gradeScoped} 筆只適用某些年級的標記，這班沒有設定年級，這些標記都還算照常上課`, '班級年級還沒設定');

  // 待確認的調課不擋判定，改在受影響的科目提示（src/move-notices.js）；提示都解除了就算通過
  const pendingMoves = pendingMovesOf(data, cls);
  const open = moveNotices(result, { classId: cls.id, pending: pendingMoves }).filter((n) => !dismissed.has(n.key));
  item('moves', '調課都已確認', pendingMoves.length === 0 || !open.length, false, `有 ${pendingMoves.length} 筆調課待確認，還沒套用到課表`, '還有調課待確認');

  item('moves_imported', '調課單都已匯入', movesConfirmed(data, result.attendance?.stamps), false, '確認本學期的調課單都已匯入後，才能下載缺課明細表與總表', '還沒確認調課單都已匯入');

  const students = trackedStudents(cls);
  const hasLeave = (result.attendance?.absences?.length ?? 0) + (result.attendance?.rollAbsences?.length ?? 0) + (cls.absences ?? []).length > 0;
  item('leave', '已有請假或缺曠資料', students.length === 0 || hasLeave, false, '還沒有任何請假或缺曠資料，每位學生都會是 0 節', '還沒有請假或缺曠資料');

  const pend = (result.students ?? []).filter((st) => st.pendingVerify).length;
  item('attendance', '缺曠匯入驗算通過', pend === 0, false, `${pend} 位學生缺曠驗算不一致（這些學生各自暫停判定）`, '缺曠匯入驗算不一致');

  // 看不出是哪位學生的曠課、事假：匯入時確認過仍要一直列著，直到匯入更正檔
  const lost = result.attendance?.ownerless ?? [];
  if (lost.length) item('attendance_rows', '缺曠檔每一列都看得出是誰', false, false, `缺曠檔有 ${lost.length} 列看不出是哪位學生（${lost.slice(0, 3).map((x) => `「${x.file}」第 ${x.row} 列`).join('、')}${lost.length > 3 ? '⋯' : ''}），這些曠課、事假沒有算給任何人；請更正後重新匯入`, '缺曠檔有看不出是誰的列');

  const cc = result.crosscheck;
  item('crosscheck', '第二套算法驗算一致', !!cc && cc.ok, false,
    cc?.mismatches?.length ? `${cc.mismatches.length} 處不一致（相關科目暫停判定）` : '沒有執行驗算', cc ? '第二套算法驗算不一致' : '第二套算法還沒驗算');

  const errs = [...(result.anomalies ?? []), ...(result.students ?? []).flatMap((st) => st.anomalies)].filter((a) => a.severity === 'error' && !isMoveProblem(a) && a.code !== 'no_timetable_version').length;
  item('errors', errs ? '有待處理的錯誤' : '沒有待處理的錯誤', errs === 0, false, `${errs} 筆錯誤，相關科目暫停判定，處理後才會顯示結果`);
  return out;
}

/** 課表沒涵蓋的上課日併成日期區間：['8/31～9/25'] */
export function timetableGaps(result) {
  const runs = new Map();
  for (const a of result?.anomalies ?? []) {
    if (a.code !== 'no_timetable_version' || !a.date) continue;
    const key = a.run ?? a.date;
    const r = runs.get(key) ?? runs.set(key, { from: a.date, to: a.date }).get(key);
    if (a.date < r.from) r.from = a.date;
    if (a.date > r.to) r.to = a.date;
  }
  return [...runs.values()].sort((a, b) => a.from.localeCompare(b.from)).map((r) => (r.from === r.to ? monthDay(r.from) : `${monthDay(r.from)}～${monthDay(r.to)}`));
}

/**
 * 資料不足而不能出正式文件（缺課明細表、預警單、總表）的原因；可以出回傳空字串。
 * 畫面照算，數字標「暫定」（2026-12-29 第五批第 3 項）。
 */
function docBlock(data, cls, result) {
  if (!timetableOf(data, cls).length) return '還沒匯入課表';
  const gaps = timetableGaps(result);
  return gaps.length ? `課表缺 ${gaps.join('、')}` : '';
}

/**
 * 一班的計算會用到的全部資料：學期、計算設定、全校行事曆、這班的課表與調課、這班自己的資料、缺曠匯入。
 * 直接比對內容，不靠「哪個動作改了什麼」的記錄，所以不會漏掉該重算的情況。
 * buildInput、readinessChecks 若改用到其他資料，這裡要一起加。
 */
function inputSignature(data, cls) {
  // 只有報告會用、和計算無關的設定不放進來（#178）。用排除的寫法：以後新增設定忘了改這裡，頂多多算一次，不會用到舊結果
  const { schoolName, signers, schoolSummarySign, reportSections, ...settings } = data.settings;
  const real = data.classes.find((c) => c.id === cls.id) ?? cls;
  return `${JSON.stringify([data.semester, settings, data.school?.calendar, data.school?.fixedMarks, schoolClassOf(data, real), real, [...dismissedNotices(data)]])}\u0003${attendanceSignature(data)}`;
}

/** 行事曆還沒確認的項目：「這天扣」的另一種可能（目前算的是不扣） */
function calendarItems(data, cls, input) {
  const cal = data.school?.calendar;
  const types = allMarkTypes(data);
  return (cal?.pending ?? []).flatMap((m) => {
    const type = m.type ?? m.kind;
    const inSemester = (m.endDate ?? m.date) >= input.semester.startDate && m.date <= input.semester.endDate;
    if (!inSemester || type === 'makeup' || !(type in types)) return [];
    const { reason, ...mark } = m;
    const key = m.periods?.length ? 'periodMarks' : 'dayMarks';
    const marks = marksOf({ ...data, school: { ...data.school, calendar: { ...cal, [key]: [...(cal[key] ?? []), mark] } } }, cls);
    const before = marksOf(data, cls);
    if (marks[key].length === before[key].length) return [];   // 不適用這個班
    return [{
      key: `calendar|${m.source}|${m.date}|${m.label}|${type}`, title: `${Number(m.date.slice(5, 7))}/${Number(m.date.slice(8))} 行事曆「${m.label ?? ''}」待確認`,
      detail: '這一天上不上課還沒確認', href: '#/calendar', alts: [{ ...input, dayMarks: marks.dayMarks, periodMarks: marks.periodMarks }],
    }];
  });
}

/** 缺曠檔裡不認得的假別代碼：目前算的是不計入，另一種可能是計入（使用者 2026-12-27：結論不同才暫停） */
function codeItems(data, att, input) {
  const counted = countedPeriodsOf(data.settings).map(String);
  const byCode = new Map();
  for (const r of att.others) {
    if (r.type || !counted.includes(String(r.period))) continue;
    byCode.set(r.code, [...(byCode.get(r.code) ?? []), r]);
  }
  return [...byCode].map(([code, list]) => ({
    key: `att-code|${code}`, title: `不認得的假別「${code}」`, detail: '缺曠檔的假別代碼不認得，還不知道要不要計入 1/3；到設定的「缺曠代碼對照」指定', href: '#/settings?tab=import',
    alts: [{ ...input, absences: [...input.absences, ...list.map(({ id, studentId, date, period }) => ({ id, studentId, date, period, type: 'personal' }))] }],
  }));
}

/** 計算。資料版本沒變直接用上次的結果；版本變了但這一班用到的資料沒變（例如改的是別班），也不重算 */
const cache = new Map();   // 班級 id → { rev, sig, result }
// today：重現舊報表（#329）時指定產生那天，不用也不寫快取
export function compute(data, cls, rev, { today } = {}) {
  if (!canCompute(data, cls)) return null;
  const hit = today ? null : cache.get(cls.id);
  const day = today ?? localDay();   // 換一天，預排請假可能到期（#312）
  if (hit && hit.rev === rev && hit.day === day) return hit.result;
  const sig = `${day}\u0003${inputSignature(data, cls)}`;
  if (hit && hit.sig === sig) { hit.rev = rev; return hit.result; }
  let result;
  try {
    // 引擎輸入與缺曠匯入狀態一起組，全校缺曠只合併一次
    const { input, att } = buildInput(data, data.classes.find((c) => c.id === cls.id) ?? cls, day);
    result = computeClass(input);
    // 缺曠匯入：核對每科計算收到全部計入缺席；驗算不一致的學生標「待驗算」，畫面不顯示數字、不出報告
    att.reconcile = reconcileAttendance(att, result);
    for (const st of result.students ?? []) if (att.pending.has(st.student.id)) st.pendingVerify = att.pending.get(st.student.id);
    result.attendance = att;
    attachOtherRecords(att, result);
    // 驗算機制 B：第二套算法獨立重算應出席節數與分子，逐項比對
    try { result.crosscheck = crossCheck(input, result); }
    catch (e) { result.crosscheck = { skipped: null, ok: false, checked: 0, mismatches: [{ kind: 'failed', message: '第二套算法沒有跑完，這次無法驗算；請重新整理，仍然出現請回報開發者', detail: e.message }] }; }
    // 驗算機制 D：判定前檢查資料是否齊全
    result.readiness = readinessChecks(data, data.classes.find((c) => c.id === cls.id) ?? cls, result);
    // 待確認事項（調課、同節多課、行事曆待確認）算出最好與最壞的情況；結論不同才暫停判定
    const real = data.classes.find((c) => c.id === cls.id) ?? cls;
    applyRanges(result, input, [
      ...moveItems(input, result, { classId: cls.id, pending: pendingMovesOf(data, real), dismissed: dismissedNotices(data) }),
      ...calendarItems(data, real, input),
      ...codeItems(data, att, input),
    ]);
    // 驗算機制 A：有錯誤、驗算不一致或檢查沒過時，受影響的科目暫停判定
    applyHolds(result, { crosscheck: result.crosscheck, classIssues: result.readiness.filter((c) => c.blocking && !c.ok) });
    // 調課問題：不擋判定，只在受影響的科目附提示
    applyMoveNotices(result, { classId: cls.id, pending: pendingMovesOf(data, data.classes.find((c) => c.id === cls.id) ?? cls), dismissed: dismissedNotices(data) });
    const blocked = docBlock(data, real, result);
    if (blocked) { result.blocked = blocked; for (const st of result.students ?? []) st.blocked = blocked; }
    readableResult(result, data.semester);
  } catch (e) { result = { error: e }; }
  if (!today) cache.set(cls.id, { rev, day, sig, result });
  return result;
}

const formalCache = new WeakMap();   // 畫面用結果 → 正式結果
/**
 * 正式報表與「學校決定」用的結果（#330）：沒填審議資料（會議名稱、日期、決議）的重大變故標記一律不算，
 * 照常計入缺課。畫面上的「排除重大變故」仍是預覽全部標記。沒有這種標記就是原本的結果。
 */
export function formalResult(data, cls, result) {
  const real = data.classes.find((c) => c.id === cls?.id);
  if (!real || !result || result.error) return result;
  const slot = (m) => `${m.studentId}|${m.date}|${m.period}`;
  const all = [...(real.majorEventMarks ?? []), ...(real.absences ?? []).filter((a) => a.majorEvent)];
  const reviewed = new Set(all.filter((m) => isReviewed(m.review)).map(slot));
  // 審議資料不進引擎輸入，改了它畫面結果仍是同一個物件，所以快取要連審議過哪幾節一起認
  const key = [...reviewed].sort().join();
  const hit = formalCache.get(result);
  if (hit?.key === key) return hit.out;
  let out = result;
  if (all.some((m) => !reviewed.has(slot(m)))) {
    const clean = {
      ...real,
      majorEventMarks: (real.majorEventMarks ?? []).filter((m) => reviewed.has(slot(m))),
      absences: (real.absences ?? []).map((a) => (a.majorEvent && !reviewed.has(slot(a)) ? { ...a, majorEvent: false } : a)),
    };
    // 指定今天＝不讀也不寫畫面用的快取
    out = compute({ ...data, classes: data.classes.map((c) => (c === real ? clean : c)) }, clean, undefined, { today: localDay() });
  }
  formalCache.set(result, { key, out });
  return out;
}

/**
 * 訊息裡的日期一律寫成畫面格式「M/D（週）第 N 節」（第三批回饋規則 21）；學期外的日期加年份。
 * ISO 只留在資料欄位與檔名。
 */
export function readableDates(text, semester) {
  return String(text ?? '')
    // 程式內部代號不可以出現在畫面上（第三批回饋第 01 項）
    .replace(/\bnoExclusion\b/g, '不排除重大事假').replace(/\bmajorExcluded\b/g, '重大事假除外')
    .replace(/\b(broad|loose)\b/g, (m) => MODE_LABELS[m])
    // 原文日期後面已經寫了星期（「（週五）」「(五)」）就併掉，只輸出一次（規則 36）
    .replace(/(\d{4})-(\d{2})-(\d{2})(?:[（(]週?[一二三四五六日][）)])?( (?=第))?/g, (all, y, m, d) => {
      const iso = `${y}-${m}-${d}`;
      if (!dates.isValidDate(iso)) return all;   // 打錯的日期照原文顯示，看得出哪裡錯
      const outside = semester?.startDate && semester?.endDate && (iso < semester.startDate || iso > semester.endDate);
      const wd = '日一二三四五六日'[weekdayOf(iso)] ?? '';
      return `${outside ? `${y}/` : ''}${Number(m)}/${Number(d)}${wd ? `（${wd}）` : ''}`;
    })
    .replace(/第(\d+)節/g, '第 $1 節');
}

/** 引擎訊息換成畫面寫法（只改給人看的文字欄位） */
function readableResult(result, semester) {
  const fix = (x) => { if (x) for (const k of ['message', 'detail', 'title']) if (typeof x[k] === 'string') x[k] = readableDates(x[k], semester); };
  for (const list of [result.anomalies, result.moveNotices, result.readiness, result.crosscheck?.mismatches]) for (const x of list ?? []) fix(x);
  for (const st of result.students ?? []) {
    for (const a of st.anomalies ?? []) fix(a);
    for (const sr of st.subjects) for (const list of [sr.hold, sr.notices, sr.uncertain]) for (const x of list ?? []) { fix(x); for (const i of x.items ?? []) fix(i); }
  }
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
  let mixedCredits = false;
  for (const { result } of parts) for (const s of result.subjects) {
    const hit = subjects.get(s.subject);
    if (!hit) subjects.set(s.subject, { ...s });
    else if (hit.credits !== s.credits) { hit.credits = null; mixedCredits = true; }   // 各班學分不同 → 表頭不寫學分
  }
  const prefix = (cls, list) => list.map((a) => ({ ...a, classId: cls.id, message: `${cls.name}：${a.message}` }));
  return {
    meta: parts[0].result.meta,
    classes: parts,
    // 各班學分不同時只照固定順序（DESIGN.md §53.1）
    subjects: [...subjects.values()].sort(mixedCredits ? (a, b) => compareSubjects(a.subject, b.subject) : compareSubjectRows),
    students: parts.flatMap(({ cls, result }) => result.students.map((st) => ({ ...st, classId: cls.id, className: cls.name }))),
    anomalies: parts.flatMap(({ cls, result }) => prefix(cls, result.anomalies)),
    moveNotices: parts.flatMap(({ cls, result }) => (result.moveNotices ?? []).map((n) => ({ ...n, className: cls.name }))),
    nonCreditSubjects: [...new Set(parts.flatMap(({ result }) => (result.nonCreditSubjects ?? []).map((s) => s.subject ?? s)))],
  };
}

/** 只剩 main.js 的下載視窗在呼叫（download.js 的 subjectStats 已不用它）；拆 main.js 時連呼叫端一起拿掉 */
export const subjectOrder = () => subjectRank;

export const { addDays, weekdayOf, mondayOf, compareDate, eachDay } = dates;
