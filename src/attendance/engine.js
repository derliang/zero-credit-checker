// 學生缺曠引擎：把學校系統匯出的缺曠記錄（每格一個假別字）整理成
// 「學生 × 假別 × 節次」檢核與明細，並把計入 1/3 的缺席轉交給既有每科計算（computeClass）。
//
// 兩套數字一定分開（2026-12-11 使用者裁決）：
//   全部：第 0～9 節、所有假別，完整記錄、完整呈現。
//   計入 1/3：只算 rules.countedPeriods（預設第 1～7 節）且假別 ∈ rules.countedTypes（預設 曠、事、缺）。
// 規則集中在 DEFAULT_ATTENDANCE_RULES，可由呼叫端覆寫。
import { LEAVE_TYPES, COUNTED_LEAVE_TYPES, normalizeLeaveType, countablePeriods } from '../constants.js';
import { ABSENT_TALLY_TYPES } from '../engine.js';

/** 可設定的規則（預設＝2026-12-11 使用者裁決） */
export const DEFAULT_ATTENDANCE_RULES = Object.freeze({
  /** 完整記錄與呈現的節次 */
  periods: Object.freeze([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
  /** 計入 1/3 的節次：第 1～7 節（第 0、8、9 節不計） */
  countedPeriods: Object.freeze([1, 2, 3, 4, 5, 6, 7]),
  /** 計入 1/3 的假別：曠課、事假、缺（遲到早退不折算） */
  countedTypes: Object.freeze(['absent', 'personal', 'missing']),
});

/**
 * 學校系統的假別代碼（格內的字）→ 假別。
 * 使用者 2026-12-11：「缺就是曠，自就是沒有參加第8,9節……所以自不計。」標籤照原字顯示。
 */
export const ATTENDANCE_CODES = Object.freeze({
  曠: 'absent', 事: 'personal', 缺: 'missing', 病: 'sick', 公: 'official', 理: 'menstrual',
  喪: 'bereavement', 婚: 'bereavement', 遲: 'late', 早: 'early', 自: 'self', 身: 'wellbeing',   // 身＝身心調適假（使用者 2026-12-29），不計入 1/3
});

/** 假別顯示名稱與呈現順序（計入的在前） */
export const ATTENDANCE_TYPE_LABELS = Object.freeze({
  absent: '曠課', personal: '事假', missing: '缺', sick: '病假', official: '公假', menstrual: '生理假',
  wellbeing: '身心調適假', maternity: '產假／育嬰假', bereavement: '喜喪假', disaster: '天災假', late: '遲到', early: '早退', self: '自', other: '其他',
});

/**
 * 學校自訂的設定（設定頁「缺曠代碼對照」「計入節次範圍」，使用者 2026-12-28 第 15 項）：由畫面在讀檔前設定，兩條驗算路徑共用。
 * 自訂代碼只能對到既有假別（ATTENDANCE_TYPE_LABELS）；哪些假別計入 1/3 固定不變。
 */
let customCodes = {};
let configured = {};
export function configureAttendance({ codes = {}, countedPeriods = null } = {}) {
  customCodes = Object.fromEntries(Object.entries(codes ?? {}).map(([k, v]) => [String(k).trim(), v]).filter(([k, v]) => k && ATTENDANCE_TYPE_LABELS[v]));
  configured = Array.isArray(countedPeriods) && countedPeriods.length ? { countedPeriods: countedPeriods.map(Number).filter(Number.isInteger) } : {};
}

/** 格內文字 → { type, label }；無法辨識回傳 { type: null, label: 原字 } */
export function classifyCode(raw) {
  const code = String(raw ?? '').trim();
  const type = customCodes[code] ?? ATTENDANCE_CODES[code] ?? normalizeLeaveType(code);
  return type ? { type, label: ATTENDANCE_TYPE_LABELS[type] ?? LEAVE_TYPES[type] ?? code } : { type: null, label: code };
}

/**
 * 缺曠統計（假別統計）算哪幾節：第 8 節（輔導課）固定不算（使用者 2026-12-27）；
 * 第 9 節（課後營隊）只在設定勾成計入節次時算，和「符合缺課條件」一致（使用者 2027-01-01）。原始紀錄與驗算仍完整保留。
 */
export const isStatPeriod = (p) => Number(p) !== 8 && (Number(p) !== 9 || !!configured.countedPeriods?.includes(9));
/** 一位學生列入缺曠統計的紀錄／筆數 */
export const statRecords = (att) => (att?.records ?? []).filter((r) => isStatPeriod(r.period));
export const statTotal = (att) => statRecords(att).length;

/** 檢核表用的假別鍵：已知假別用代碼，未知的以「?原字」區分 */
export function typeKeyOf(rec) {
  return rec.type ?? `?${rec.code}`;
}

export function normalizeRules(rules = {}) {
  const r = { ...DEFAULT_ATTENDANCE_RULES, ...configured, ...rules };
  return {
    periods: [...r.periods].map(Number).sort((a, b) => a - b),
    countedPeriods: countablePeriods([...r.countedPeriods].map(Number)).sort((a, b) => a - b),
    countedTypes: [...r.countedTypes],
  };
}

/**
 * 一筆記錄計入與否及原因。
 * @returns {{ counted: boolean, reason: 'counted'|'duplicate'|'unknown_code'|'period_not_counted'|'type_not_counted', reasonText: string }}
 */
export function countReason(rec, rules) {
  if (rec.duplicate) return { counted: false, reason: 'duplicate', reasonText: `重複登記（以第 ${rec.duplicateOfRow} 列為準）` };
  if (!rec.type) return { counted: false, reason: 'unknown_code', reasonText: `假別「${rec.code}」無法辨識` };
  if (!rules.countedPeriods.includes(rec.period)) return { counted: false, reason: 'period_not_counted', reasonText: `第${rec.period}節不計入 1/3` };
  if (!rules.countedTypes.includes(rec.type)) return { counted: false, reason: 'type_not_counted', reasonText: `${rec.typeLabel}不計入 1/3` };
  return { counted: true, reason: 'counted', reasonText: '計入 1/3' };
}

const typeOrder = (key) => {
  const i = Object.keys(ATTENDANCE_TYPE_LABELS).indexOf(key);
  return i >= 0 ? i : 1000;
};

/**
 * 路徑 A：由匯入預覽彙總每位學生的檢核。
 * @param {object} preview parseAttendanceRows／parseAttendanceXls 的結果
 * @param {object} [rules]
 */
export function buildAttendance(preview, rules = {}) {
  const R = normalizeRules(rules);
  const byStudent = new Map(preview.students.map((s) => [s.key, { student: s, records: [], duplicates: [] }]));
  for (const rec of preview.records) {
    const bucket = byStudent.get(rec.studentKey);
    const reason = countReason(rec, R);
    const r = { ...rec, ...reason };
    (rec.duplicate ? bucket.duplicates : bucket.records).push(r);
  }
  const emptyPeriods = () => Object.fromEntries(R.periods.map((p) => [p, 0]));
  const students = [];
  const classByType = new Map();
  for (const { student, records, duplicates } of byStudent.values()) {
    records.sort(compareRec);
    const byType = new Map();
    const byPeriod = emptyPeriods();
    let counted = 0;
    for (const r of records) {
      const key = typeKeyOf(r);
      if (!byType.has(key)) {
        byType.set(key, {
          key, type: r.type, label: r.typeLabel, code: r.code,
          countedType: !!r.type && R.countedTypes.includes(r.type),
          periods: emptyPeriods(), total: 0, countedTotal: 0,
        });
      }
      const t = byType.get(key);
      if (!(r.period in t.periods)) t.periods[r.period] = 0;
      t.periods[r.period]++;
      t.total++;
      byPeriod[r.period] = (byPeriod[r.period] ?? 0) + 1;
      if (r.counted) { t.countedTotal++; counted++; }
    }
    const types = [...byType.values()].sort((a, b) => typeOrder(a.key) - typeOrder(b.key) || a.key.localeCompare(b.key));
    for (const t of types) {
      const c = classByType.get(t.key) ?? { key: t.key, label: t.label, countedType: t.countedType, total: 0, countedTotal: 0 };
      c.total += t.total; c.countedTotal += t.countedTotal;
      classByType.set(t.key, c);
    }
    students.push({
      student, total: records.length, counted, byPeriod, types, records, duplicates,
      countedByType: Object.fromEntries(types.filter((t) => t.countedTotal).map((t) => [t.key, t.countedTotal])),
    });
  }
  students.sort((a, b) => cmpSeat(a.student, b.student));
  return {
    rules: R,
    students,
    totals: {
      students: students.length,
      records: students.reduce((n, s) => n + s.total, 0),
      counted: students.reduce((n, s) => n + s.counted, 0),
      duplicates: students.reduce((n, s) => n + s.duplicates.length, 0),
      byType: [...classByType.values()].sort((a, b) => typeOrder(a.key) - typeOrder(b.key)),
    },
  };
}

function compareRec(a, b) {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : a.period - b.period;
}

function cmpSeat(a, b) {
  const sa = Number(a.seat), sb = Number(b.seat);
  if (Number.isFinite(sa) && Number.isFinite(sb) && sa !== sb) return sa - sb;
  return String(a.studentNo ?? a.key).localeCompare(String(b.studentNo ?? b.key));
}

/**
 * 明細：某生某假別（可再限定節次）的每一筆記錄，依日期節次排序。
 * @param {object} attendance buildAttendance 的結果
 * @param {string} studentKey
 * @param {string} [typeKey] 省略＝全部假別
 * @param {{ period?: number, countedOnly?: boolean }} [opts]
 */
export function attendanceDetails(attendance, studentKey, typeKey, opts = {}) {
  const s = attendance.students.find((x) => x.student.key === studentKey);
  if (!s) return [];
  return s.records.filter((r) => (typeKey == null || typeKeyOf(r) === typeKey)
    && (opts.period == null || r.period === Number(opts.period))
    && (!opts.countedOnly || r.counted));
}

/** 轉成 computeClass 的學生名單（id＝學生鍵）；可傳 buildAttendance 或 analyzeAttendance 的結果 */
export function toEngineStudents(attendance) {
  return (attendance.attendance ?? attendance).students.map(({ student }) => ({ id: student.key, studentNo: student.studentNo, seat: student.seat, name: student.name }));
}

/**
 * 把缺席轉成 computeClass 的 absences。驗算未通過時拒絕轉交。
 * @param {object} analysis analyzeAttendance 的結果（含 verification）
 * @param {{ studentIdOf?: (student) => string|null, include?: 'counted'|'all' }} [opts]
 *   預設帶「計入 1/3 的」＋「曠課累計要算的」（曠、缺，第 0～9 節都帶；不計入節次的由每科計算判為不計入，只進曠課累計）。
 *   include 'all'：連其他不計入的假別也帶入。
 */
/**
 * 既有每科計算（computeClass）能不能照缺曠規則計入。
 * 「缺」要等既有判定改版（施工A PR 1 併入後）才會被每科計算認得並計入分子；在那之前 unsupported 不為空。
 * @returns {{ ok: boolean, unsupported: string[] }} unsupported：缺曠規則要計入、但每科計算不會計入的假別
 */
export function engineSupport(rules = {}) {
  const R = normalizeRules(rules);
  const unsupported = R.countedTypes.filter((t) => !LEAVE_TYPES[t] || !COUNTED_LEAVE_TYPES.includes(t));
  return { ok: unsupported.length === 0, unsupported };
}

export function toEngineAbsences(analysis, opts = {}) {
  if (!analysis.verification?.ok) throw new Error('缺曠驗算未通過，不能把結果交給每科計算');
  // 計入 1/3 的記錄若有每科計算還不會計入的假別，整批拒絕（寧可不給結果，也不給少算的結果）
  const { unsupported } = engineSupport(analysis.attendance.rules);
  const blocked = analysis.attendance.students.flatMap((s) => s.records.filter((r) => r.counted && unsupported.includes(r.type)));
  if (blocked.length) {
    const labels = [...new Set(blocked.map((r) => r.typeLabel))].join('、');
    throw new Error(`有 ${blocked.length} 節「${labels}」要計入 1/3，但每科計算還不會計入這個假別，暫不能轉交（待既有判定加入後放行）`);
  }
  const idOf = opts.studentIdOf ?? ((st) => st.key);
  const out = [];
  for (const s of analysis.attendance.students) {
    const sid = idOf(s.student);
    for (const r of s.records) {
      if (opts.include !== 'all' && !r.counted && !ABSENT_TALLY_TYPES.includes(r.type)) continue;
      if (!r.type || !LEAVE_TYPES[r.type]) continue; // 引擎不認得的假別（自、遲、未知等）不送
      out.push({
        id: `att-${s.student.key}-${r.date}-${r.period}`, studentId: sid, date: r.date, period: r.period, type: r.type,
        source: '缺曠匯入', note: `原始假別「${r.code}」，匯入檔${r.file ? `「${r.file}」` : ''}第 ${r.row} 列`,
      });
    }
  }
  return out;
}

/**
 * 核對：交給 computeClass 的計入缺席，在計算結果中逐筆找得到，且沒有被判為「假別不計入／無法辨識」，
 * 落在學期外的另列在 notices（整學年匯出檔會含其他學期的紀錄，不能因此擋下；日期讀錯的情形已在匯入時列為日期無效）。
 * （沒課、無學分科目等是課表層面的狀態，列出但不算不一致。）
 * issues[].code：missing（沒收到）／type（假別不一致）／status（判為不計入）；notices[].code：outside_semester（學期外）、after_term（休業式中午以後）。
 */
export function reconcileWithEngine(engineAbsences, engineResult) {
  const issues = [];
  const notices = []; // 學期外：不算不一致（整學年匯出檔會有上學期的紀錄），但列出來，不默默略過
  const statusCount = {};
  const found = new Map();
  for (const st of engineResult.students ?? []) for (const a of st.absences ?? []) found.set(a.id, { ...a, studentId: st.student.id });
  for (const a of engineAbsences) {
    const r = found.get(a.id);
    if (!r) { issues.push({ id: a.id, code: 'missing', message: `${a.date} 第${a.period}節 沒有出現在每科計算結果` }); continue; }
    statusCount[r.status] = (statusCount[r.status] ?? 0) + 1;
    if ((r.originalType ?? r.type) !== a.type) issues.push({ id: a.id, code: 'type', message: `${a.date} 第${a.period}節 假別不一致（${a.type}／${r.type}）` });
    if (r.status === 'not_counted_type' || r.status === 'unknown_type') issues.push({ id: a.id, code: 'status', message: `${a.date} 第${a.period}節 每科計算判為「${r.status}」，與缺曠規則不一致` });
    if (r.status === 'after_term') notices.push({ id: a.id, code: 'after_term', message: `${a.date} 第${a.period}節 是休業式中午以後（學期已結束），沒有計入` });
    if (r.status === 'outside_semester') notices.push({ id: a.id, code: 'outside_semester', message: `${a.date} 第${a.period}節 不在學期內，沒有計入（請確認匯入檔的日期與學期設定）` });
  }
  return { ok: issues.length === 0, sent: engineAbsences.length, statusCount, issues, notices };
}
