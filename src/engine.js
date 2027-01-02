// 0 學分計算引擎核心。全程整數運算。
import { eachDay, isValidDate, weekIndex, addDays, weekdayOf } from './date.js';
import { creditJudge } from './credit-rules.js';
import {
  LEAVE_TYPES, COUNTED_LEAVE_TYPES, normalizeLeaveType, DEFAULT_COUNTED_PERIODS, countablePeriods,
  DEFAULT_NON_CREDIT_KEYWORDS, MODES, MODE_LABELS, DEFAULT_MODE_RULES, DEFAULT_NEAR, absentAlertOf, MARK_TYPES as BUILTIN_MARK_TYPES,
  DEFAULT_OPENING_PERIODS, DEFAULT_OFFICIAL_MODE, remindFor, electiveKind,
  halfDayPeriods, CLOSING_PM_LABEL, CLOSING_PM_SOURCE,
} from './constants.js';
import { hasEnrollment, enrollmentError, isEnrolled, removedByWeek } from './enrollment.js';
import { resolveMissing } from './pending-leave.js';
import { buildActualSchedule, periodKey, compareSlotPos, moveName } from './schedule.js';
import { isDeducted } from './deduction.js';
import { VERSION } from './version.js';
import { movedText, thirdText } from './wording.js';
import { compareSubjects, compareSubjectRows } from './subject-order.js';
import { isTemporaryVersion } from './import/common.js';
import { canonicalInput } from './subject-names.js';

export const ENGINE_VERSION = VERSION;

/** 曠課累計（提示節數，預設 42）算哪些假別：曠課＋缺（使用者 2026-12-11：「缺就是曠」）。與計入 1/3 的假別無關 */
export const ABSENT_TALLY_TYPES = Object.freeze(['absent', 'missing']);
/** 曠課累計不算的節次：第 8、9 節輔導課（使用者 2026-12-15 定案；第 0 節仍算） */
export const ABSENT_TALLY_EXCLUDED_PERIODS = Object.freeze(['0', '8', '9']);

/** 科目是否計入（有學分）。subjectSettings[科目].credited 優先，否則依預設關鍵字。 */
export function isCredited(subject, subjectSettings = {}) {
  const s = subjectSettings[subject];
  if (s && typeof s.credited === 'boolean') return s.credited;
  return !DEFAULT_NON_CREDIT_KEYWORDS.some((k) => subject.includes(k));
}

/**
 * 判定（純整數）。
 * reached：numerator*3 >= total（剛好 1/3 算達標）
 * remaining：再缺幾節仍不達標 = floor((total-1)/3) - numerator
 * level：reached（×3 ≥ 應出席節數）＞ near「預警」（×4）＞ remind「提醒」（×5）＞ safe
 */
export function judge(numerator, total, near = DEFAULT_NEAR, remind = remindFor(near)) {
  if (!Number.isInteger(numerator) || !Number.isInteger(total)) throw new Error('judge 只接受整數');
  if (total <= 0) return { reached: false, remaining: null, level: 'no_sessions' };
  const reached = numerator * 3 >= total;
  if (reached) return { reached, remaining: 0, level: 'reached' };
  const remaining = Math.floor((total - 1) / 3) - numerator;
  const over = (f) => numerator * f.denominator >= total * f.numerator;
  const level = over(near) ? 'near' : over(remind) ? 'remind' : 'safe';
  return { reached, remaining, level };
}

/**
 * 學分數（＝每週節數，評量辦法第5條）。
 * subjectSettings[科目].credits 優先；否則由課表推算：學期內每個課表版本、單雙週的每週節數都相同時才採用。
 */
export function resolveCredits(subject, subjectSettings, versions, semester, countedPeriods) {
  const set = subjectSettings[subject]?.credits;
  if (set != null) {
    if (!Number.isInteger(set) || set < 0) return { credits: null, source: null, reason: `學分設定不是整數：${set}` };
    return { credits: set, source: 'settings', reason: null };
  }
  const counts = new Set();
  const lasting = new Set();   // 短期補充課表以外各版的節數
  for (const v of versions) {
    // 日期空白＝沒有界線（學期日期還沒設定、最新一版沒有結束日）
    if ((v.endDate || '9999-12-31') < (semester.startDate || '0000-01-01') || (v.startDate || '0000-01-01') > (semester.endDate || '9999-12-31')) continue;
    let odd = 0;
    let even = 0;
    for (const row of Object.values(v.cells ?? {})) {
      for (const [p, cell] of Object.entries(row ?? {})) {
        if (!countedPeriods.has(periodKey(p)) || !cell) continue;
        if (cell.odd !== undefined || cell.even !== undefined) {
          if (cell.odd?.subject?.trim() === subject) odd++;
          if (cell.even?.subject?.trim() === subject) even++;
        } else if (cell.subject?.trim() === subject) { odd++; even++; }
      }
    }
    if (odd !== even) return { credits: null, source: null, reason: `課表「${v.label ?? v.id}」單週 ${odd} 節、雙週 ${even} 節不同` };
    counts.add(odd);   // 0 也算：只出現在部分版本的科目，不能拿每週節數乘整學期
    if (!isTemporaryVersion(v, semester)) lasting.add(odd);
  }
  if (counts.size === 1 && !counts.has(0)) return { credits: [...counts][0], source: 'timetable', reason: null };
  // 只有短期補充課表的節數不一樣：學分照開學版（使用者 2026-12-31，#320）。永久改版之間不一樣仍要人設定
  if (counts.size > 1 && lasting.size === 1 && !lasting.has(0)) return { credits: [...lasting][0], source: 'opening', reason: null };
  if (counts.size > 1) return { credits: null, source: null, reason: `各課表版本每週節數不同（${[...counts].join('、')}）` };
  return { credits: null, source: null, reason: '課表中找不到此科' };
}

/**
 * 始業式、休業式（使用者 2026-12-11 定案扣始業式第 1～3 節；2026-12-26：休業式只上半天）。
 * 來源優先序：行事曆標記（dayMarks／periodMarks 已有 opening／closing 類型）＞ input.ceremonies 設定 ＞ 學期設定（開學日、休業式日期）。
 * input.ceremonies = { opening?: false | { date?, periods?, actual?, actualAt? }, closing?: 同左 }；false＝不自動產生。
 * periods 沒寫＝預設（始業式第 1～3 節、休業式上午第 1～4 節）；null 或 []＝全日。actual 同行事曆標記的單筆指定。
 * 休業式中午以後學期已結束（2026-12-27）：那些節次回傳在 ended，不列入任何節數；另掛一筆 noClass 標記，只用來說明缺席紀錄。
 * 不受停用、指定節次、單筆指定、類別勾選影響。上下午分界＝input.amLast。
 * @returns {{ dayMarks: object[], periodMarks: object[], list: object[], ended: Set<string>, endedDays: Set<string> }}
 */
export function resolveCeremonies(input, schedule, anomalies) {
  const semester = input.semester;
  const cfg = input.ceremonies ?? {};
  const out = { dayMarks: [], periodMarks: [], list: [], ended: new Set(), endedDays: new Set() };
  const fromCalendar = (type) => [...(input.dayMarks ?? []), ...(input.periodMarks ?? [])]
    .filter((m) => (m.type ?? m.kind) === type);
  const checkSchoolDay = (type, date, label) => {
    if (!schedule.info.get(date)?.schoolDay) {
      anomalies.push({ code: 'ceremony_not_school_day', severity: 'warning', type, date, message: `${label}日期 ${date} 不是上課日（週一～週五），該日算照常上課，請確認${label}日期` });
    }
  };
  // 使用者對「自動」這一列的單筆指定
  const pinned = (c) => (typeof c?.actual === 'boolean' ? { actual: c.actual, ...(c.actualAt ? { actualAt: c.actualAt } : {}) } : {});
  // 始業式、休業式共用：差別只在預設日期與預設節次
  const one = (type, name, fallbackDate, fallbackPeriods, fallbackLabel) => {
    const fromCal = fromCalendar(type);
    if (fromCal.length) {
      for (const m of fromCal) out.list.push({ type, date: m.date, periods: m.periods ? m.periods.map(periodKey) : null, source: 'calendar' });
      return;
    }
    const c = cfg[type];
    if (c === false) return;
    const date = c?.date ?? fallbackDate;
    const raw = c?.periods === undefined ? fallbackPeriods : c.periods;
    const periods = raw?.length ? raw.map(periodKey) : null;
    const source = c?.date ? 'settings' : 'semester';
    if (!isValidDate(date) || date < semester.startDate || date > semester.endDate) {
      anomalies.push({ code: 'ceremony_invalid_date', severity: 'error', type, date, message: `${name}日期 ${date} 不在學期內，算照常上課` });
      return;
    }
    const markSource = source === 'semester' ? `學期設定：${fallbackLabel}` : `計算設定：${name}`;
    const extra = { auto: true, ...pinned(c) };
    if (periods) out.periodMarks.push({ date, periods, kind: type, label: `${name}（第${periods.join('、')}節）`, source: markSource, ...extra });
    else out.dayMarks.push({ date, type, label: `${name}（全日）`, source: markSource, ...extra });
    out.list.push({ type, date, periods, source, ...pinned(c) });
    checkSchoolDay(type, date, name);
  };
  one('opening', '始業式', semester.startDate, DEFAULT_OPENING_PERIODS, '開學日');
  const half = halfDayPeriods(input.amLast);
  one('closing', '休業式', semester.endDate, half.am, '休業式');
  // 哪幾天是休業式：有「休業式」類別的標記就照標記，否則照自動列的日期（沒改過＝學期的休業式日期）
  const marked = fromCalendar('closing');
  const days = new Set();
  for (const m of marked.length ? marked : [{ date: cfg.closing?.date ?? semester.endDate }]) {
    const last = m.endDate ?? m.date;
    if (!isValidDate(m.date ?? '') || !isValidDate(last ?? '')) continue;
    const from = m.date > semester.startDate ? m.date : semester.startDate;
    const to = last < semester.endDate ? last : semester.endDate;
    if (from <= to) for (const d of eachDay(from, to)) days.add(d);
  }
  const pm = half.pm.map(periodKey);
  for (const date of [...days].sort()) {
    out.periodMarks.push({ date, periods: pm, kind: 'closing', label: CLOSING_PM_LABEL, source: CLOSING_PM_SOURCE, noClass: true });
    out.list.push({ type: 'closing', date, periods: pm, source: 'fixed', noClass: true });
    out.endedDays.add(date);
    for (const p of pm) out.ended.add(`${date}#${p}`);
  }
  return out;
}

/** 標記上和扣除清單有關的欄位；沒有的不帶，舊資料的扣除原因維持原樣 */
/** 考完放學時當假日的節次範圍（第 1～9 節裡排在最後一節考試之後的） */
const DISMISS_PERIODS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

const listFields = (m) => ({
  ...(typeof m.actual === 'boolean' ? { actual: m.actual, ...(m.actualAt ? { actualAt: m.actualAt } : {}) } : {}),
  ...(m.manual ? { manual: true } : {}),
  ...(m.edited ? { edited: true } : {}),
  ...(m.auto ? { auto: true } : {}),
  ...(m.noClass ? { noClass: true } : {}),
});

/** 考試節次全在上午（最後一節不超過上午最後一節）：預設考完就放學 */
export function morningOnly(periods, amLast) {
  const ps = (periods ?? []).map(Number).filter(Number.isFinite);
  const am = halfDayPeriods(amLast).am;
  return ps.length > 0 && Math.max(...ps) <= Math.max(...am);
}

function buildMarkIndex(input, semester, anomalies, MARK_TYPES) {
  const byDate = new Map(); // date -> [{type,label,scope,periods:Set|null,source,confidence,…listFields}]
  let forced = false;       // 有任何一筆指定「這天不列上課」
  const add = (date, m) => {
    if (m.actual === true) forced = true;
    if (!byDate.has(date)) byDate.set(date, []);
    // 「沒有課」排最前面：扣除清單把那幾節算在固定那一列上
    if (m.noClass) byDate.get(date).unshift(m);
    else byDate.get(date).push(m);
  };
  for (const m of input.dayMarks ?? []) {
    if (m.type === 'makeup') continue;
    if (!MARK_TYPES[m.type]) {
      anomalies.push({ code: 'mark_unknown_type', severity: 'error', date: m.date, message: `未知的不上課類型「${m.type}」（${m.label ?? ''}）` });
      continue;
    }
    if (!isValidDate(m.date ?? '') || (m.endDate && !isValidDate(m.endDate))) {
      anomalies.push({ code: 'mark_invalid_date', severity: 'error', message: `不上課標記日期錯誤：${m.date}` });
      continue;
    }
    if (m.endDate && m.endDate < m.date) {
      anomalies.push({ code: 'mark_invalid_date', severity: 'error', date: m.date, message: `不上課標記「${m.label ?? MARK_TYPES[m.type]}」的結束日 ${m.endDate} 早於開始日 ${m.date}，這筆先算照常上課，請到「學期與行事曆」修正` });
      continue;
    }
    // 只展開學期內的日子：結束日打錯年份（9999 年）時不會展開幾百萬天
    const { startDate, endDate } = semester;
    const [from, to] = [m.date > startDate ? m.date : startDate, (m.endDate ?? m.date) < endDate ? m.endDate ?? m.date : endDate];
    for (const d of from <= to ? eachDay(from, to) : []) {
      add(d, { type: m.type, label: m.label ?? MARK_TYPES[m.type], scope: 'day', periods: null, source: m.source ?? null, confidence: m.confidence ?? null, ...listFields(m) });
    }
  }
  for (const m of input.periodMarks ?? []) {
    const kind = m.kind ?? 'activity';
    if (!MARK_TYPES[kind]) {
      anomalies.push({ code: 'mark_unknown_type', severity: 'error', date: m.date, message: `未知的停課類型「${kind}」` });
      continue;
    }
    const why = !isValidDate(m.date ?? '') ? `日期錯誤（${m.date ?? '沒有日期'}）` : !m.periods?.length ? '沒有指定節次'
      : m.endDate && m.endDate !== m.date ? `逐節停課一筆只能一天（結束日 ${m.endDate}）` : '';
    if (why) {
      anomalies.push({ code: 'mark_invalid_date', severity: 'error', date: m.date, message: `逐節停課標記「${m.label ?? MARK_TYPES[kind]}」${m.date ?? ''} ${why}，不上課的節次沒有算對，請到「學期與行事曆」修正` });
      continue;
    }
    add(m.date, { type: kind, label: m.label ?? MARK_TYPES[kind], scope: 'period', periods: new Set((m.periods ?? []).map(periodKey)), source: m.source ?? null, confidence: m.confidence ?? null, ...listFields(m) });
    // 考完就放學（使用者 2026-12-28）：最後一節考試之後的節次沒有課，當假日一併不計入。
    // 只考上午的考試預設就是考完放學（使用者 2026-12-28 通案：高一高二期末考最後一天只考到中午，下午當假日）；
    // 只有明確選「考完照常上課」（dismiss: false）才只扣考試節次。
    if (kind === 'exam' && (m.dismiss ?? morningOnly(m.periods, input.amLast))) {
      const last = Math.max(...m.periods.map(Number).filter(Number.isFinite));
      const after = DISMISS_PERIODS.filter((p) => p > last).map(periodKey);
      if (after.length) add(m.date, { type: 'holiday', label: `${m.label ?? MARK_TYPES.exam}（考完放學）`, scope: 'period', periods: new Set(after), source: m.source ?? null, confidence: m.confidence ?? null, dismissOf: m.label ?? MARK_TYPES.exam, ...listFields(m) });
    }
  }
  const marksAt = (date, period) => {
    const list = byDate.get(date) ?? [];
    return list
      .filter((m) => m.periods === null || m.periods.has(periodKey(period)))
      .map(({ periods, ...rest }) => rest);
  };
  return { marksAt, forced };
}

/**
 * 計算整班。
 * @param {object} input 見 README「輸入資料結構」
 */
export function computeClass(rawInput) {
  // 同一科的不同寫法（「體育(雙語)」「體育」）先併成一種，之後全部照併好的名稱算
  const input = canonicalInput(rawInput);
  const anomalies = [];
  const semester = input.semester;
  for (const k of ['startDate', 'endDate']) {
    if (!isValidDate(semester?.[k] ?? '')) throw new Error(`semester.${k} 日期錯誤`);
  }
  const modeRules = { ...DEFAULT_MODE_RULES, ...(input.modeRules ?? {}) };
  const near = input.near ?? DEFAULT_NEAR;
  // 提醒一定要比預警低一級；傳進來的值不低於預警就改用預設的下一級
  const remind = input.remind && input.remind.numerator * near.denominator < near.numerator * input.remind.denominator ? input.remind : remindFor(near);
  const officialMode = input.officialMode ?? DEFAULT_OFFICIAL_MODE;
  const absentAlert = absentAlertOf(input.absentAlert);
  if (!MODES.includes(officialMode)) throw new Error(`officialMode 只能是 ${MODES.join('、')}：${officialMode}`);
  const countedPeriods = new Set(countablePeriods((input.countedPeriods ?? DEFAULT_COUNTED_PERIODS).map(periodKey)));
  const subjectSettings = input.subjectSettings ?? {};
  const credited = creditJudge(subjectSettings, input.timetableVersions ?? [], input.creditRules, countedPeriods);

  const schedule = buildActualSchedule(input);
  anomalies.push(...schedule.anomalies);
  // 認得的節次：數字節次，加上課表裡出現過的節次（課後輔導等）；缺曠的節次不在其中就是無法辨識（全形、夾字等）
  const knownPeriods = new Set();
  for (const v of input.timetableVersions ?? []) for (const row of Object.values(v.cells ?? {})) for (const p of Object.keys(row ?? {})) knownPeriods.add(periodKey(p));
  const markTypes = { ...BUILTIN_MARK_TYPES, ...(input.markTypes ?? {}) };
  for (const mode of MODES) {
    for (const t of modeRules[mode]) {
      if (!markTypes[t]) anomalies.push({ code: 'mode_rule_unknown_type', severity: 'error', mode, message: `「${MODE_LABELS[mode] ?? mode}」的不上課類別「${t}」不是已定義的類別` });
    }
  }
  const ceremonies = resolveCeremonies(input, schedule, anomalies);
  const allMarks = {
    dayMarks: [...(input.dayMarks ?? []), ...ceremonies.dayMarks],
    periodMarks: [...(input.periodMarks ?? []), ...ceremonies.periodMarks],
  };
  const { marksAt, forced } = buildMarkIndex(allMarks, semester, anomalies, markTypes);
  // 分子分母同一個標準（使用者 2026-12-30）：原訂在不計節次、調進第 1～7 節的那一堂，不算授課、也不算缺席
  const counted = (date, period) => countedPeriods.has(period) && !ceremonies.ended.has(`${date}#${period}`);
  const movedFromUncounted = uncountedOrigins(schedule, counted);

  // 調課落在假日、考試日：提示核對。停課日（天災停課）不提示：照單搬、落在停課日的那一堂不列節數（使用者 2027-01-02：「算法不變，拿掉核對」）
  for (const mv of schedule.moveLog) {
    if (mv.status !== 'applied') continue;
    for (const [pos, label] of [[mv.from, '原訂'], [mv.to, '改訂']]) {
      const ms = marksAt(pos.date, pos.period).filter((m) => m.type !== 'typhoon');
      if (ms.length) {
        anomalies.push({
          code: 'move_on_marked_day', severity: 'warning', moveId: mv.id, date: pos.date, period: periodKey(pos.period),
          message: `${moveName(mv)}：${label}節次 ${pos.date} 第${periodKey(pos.period)}節 落在「${ms.map((m) => m.label).join('、')}」`,
        });
      }
    }
  }

  // 1) 各科節次清單（含扣除原因）
  const subjects = new Map();
  const nonCredit = new Set();
  // 評量辦法第26條「修習總節數」用：班會、彈性等無學分的課也算修習；記下哪些節次在正式判定的算法裡
  const otherEnrolled = new Set();   // 日期#節次
  for (const date of eachDay(semester.startDate, semester.endDate)) {
    const day = schedule.days.get(date);
    for (const slot of day.values()) {
      if (!counted(date, slot.period) || movedFromUncounted.has(`${date}#${slot.period}`)) continue;
      if (!credited(slot.subject)) {
        nonCredit.add(slot.subject);
        if (!marksAt(date, slot.period).some((d) => isDeducted(d, officialMode, modeRules))) otherEnrolled.add(`${date}#${slot.period}`);
        continue;
      }
      if (!subjects.has(slot.subject)) {
        subjects.set(slot.subject, { subject: slot.subject, teachers: new Set(), sessions: [] });
      }
      const deductions = marksAt(date, slot.period);
      const inMode = {};
      for (const mode of MODES) inMode[mode] = !deductions.some((d) => isDeducted(d, mode, modeRules));
      const s = subjects.get(slot.subject);
      if (slot.teacher) s.teachers.add(slot.teacher);
      // 週末補課：這一節原本（追到最早一次調課前）排在週六、週日。學分×週數不含週末，
      // 所以依使用者 2026-12-15 定案，補課節數要加回應出席節數（只加在有扣除項目的模式）。
      let root = date;
      for (let m = slot.move; m; m = m.prev) root = m.fromDate;
      const makeup = weekdayOf(root) >= 6;
      s.sessions.push({
        makeup,
        date, period: slot.period, week: schedule.info.get(date)?.week ?? weekIndex(date, schedule.weekOneMonday),
        teacher: slot.teacher, origin: slot.origin, move: slot.move ?? null, versionId: slot.versionId, parity: slot.parity,
        conflict: slot.displaced ? slot.displaced.map((d) => d.subject) : null,
        deductions, inMode,
      });
    }
  }
  // 週次：開學日所在週～休業式所在週。週一至週五全在學期內者為完整週。
  const firstWeek = weekIndex(semester.startDate, schedule.weekOneMonday);
  const lastWeek = weekIndex(semester.endDate, schedule.weekOneMonday);
  const weekPlan = [];
  for (let w = firstWeek; w <= lastWeek; w++) {
    const monday = addDays(schedule.weekOneMonday, (w - 1) * 7);
    const days = eachDay(monday, addDays(monday, 6)).filter((d) => d >= semester.startDate && d <= semester.endDate);
    weekPlan.push({ week: w, monday, full: monday >= semester.startDate && addDays(monday, 4) <= semester.endDate, days });
  }
  // 週數算法：partialActual（預設，使用者 2026-12-27 定案）＝完整週×學分＋零星週按實際上課日的課表節數；
  // fixed＝使用者輸入行事曆週數；whole（2026-12-11～12-26 的預設，保留供相容）＝零星週也算整週
  const weekRule = Number.isInteger(semester.weekCount) ? 'fixed' : (input.weekRule ?? 'partialActual');
  if (!['fixed', 'partialActual', 'whole'].includes(weekRule)) throw new Error(`weekRule 只能是 fixed、partialActual、whole：${weekRule}`);
  const weeks = weekRule === 'fixed' ? semester.weekCount : weekPlan.length;
  const fullWeeks = weekPlan.filter((w) => w.full).length;
  /**
   * 換課表週：完整週的週一到週五用到兩版以上的課表（中間有日子沒有課表是缺資料，不算）。
   * 這一週照實際上課日數節，不用學分（使用者 2026-12-30：分子分母同一標準）；指定週數、整週算法不適用。
   */
  const switchWeek = (w) => {
    if (!w.full || weekRule !== 'partialActual') return false;
    const used = new Set(w.days.filter((d) => weekdayOf(d) <= 5).map((d) => schedule.info.get(d)?.versionId ?? null));
    return used.size > 1 && !used.has(null);
  };
  for (const w of weekPlan) w.switched = switchWeek(w);
  /** 某科在某些日子依「原始課表」（不含調課）的節數 */
  const baseCount = (subject, dates) => {
    let n = 0;
    // 週末補課另外加回（added），這裡只算週一到週五；休業式中午以後不算
    for (const d of dates) {
      if (weekdayOf(d) > 5) continue;
      for (const slot of schedule.baseDay(d).values()) if (slot.subject === subject && countedPeriods.has(slot.period) && !ceremonies.ended.has(`${d}#${slot.period}`)) n++;
    }
    return n;
  };
  /** 某科在這些日子裡、落在休業式中午以後（學期已結束）的原始課表節數 */
  const endedCount = (subject, dates) => {
    let n = 0;
    for (const d of dates) if (weekdayOf(d) <= 5) for (const slot of schedule.baseDay(d).values()) if (slot.subject === subject && countedPeriods.has(slot.period) && ceremonies.ended.has(`${d}#${slot.period}`)) n++;
    return n;
  };
  const basis = input.totalBasis ?? 'credits';
  if (!['credits', 'slots'].includes(basis)) throw new Error(`totalBasis 只能是 credits 或 slots：${basis}`);

  // 調到不計節次的節次（使用者 2026-12-29：分母照第 1～7 節實際節數），學分×週數要扣掉
  const movedAway = movedToUncounted(schedule, { counted, credited });
  // 調到別週的節次：只有轉入、休學的學生用得到（整週不在校時，份額要跟著走）
  const crossed = (input.students ?? []).some(hasEnrollment) ? movedAcrossWeeks(schedule, { counted, credited, semester }) : new Map();

  const subjectList = [...subjects.values()]
    .map((s) => {
      s.sessions.sort(compareSlotPos);
      const slotTotals = {};
      const deducted = {};
      const deductedByType = {};
      for (const mode of MODES) {
        slotTotals[mode] = s.sessions.filter((x) => x.inMode[mode]).length;
        deducted[mode] = s.sessions.length - slotTotals[mode];
        // 每一節只歸到一個類別（依該模式扣除項目的順序取第一個符合者），合計＝deducted
        const by = {};
        for (const x of s.sessions) {
          if (x.inMode[mode]) continue;
          // 只看在這個模式真的扣的原因；單筆指定扣除、但類別沒勾的，歸給它自己的類別
          const hits = x.deductions.filter((d) => isDeducted(d, mode, modeRules));
          const t = modeRules[mode].find((r) => hits.some((d) => d.type === r)) ?? hits[0].type;
          by[t] = (by[t] ?? 0) + 1;
        }
        deductedByType[mode] = by;
      }
      // 週末補課節數（學分×週數沒有包含）：有扣除項目的模式才加回，「不扣除」模式本來就不扣假日，不加
      const makeupCount = s.sessions.filter((x) => x.makeup).length;
      const added = {};
      for (const mode of MODES) added[mode] = modeRules[mode].length || (mode !== 'loose' && forced) ? makeupCount : 0;
      const cr = resolveCredits(s.subject, subjectSettings, input.timetableVersions ?? [], semester, countedPeriods);
      let creditTotals = null;
      let weekAllotment = null;
      let creditFormula = null;
      let basisNote = null;
      let totalDoubt = null;   // 學分算的節數和課表差超過一成：判定要加註「應出席節數待確認」，不暫停
      let movedOut = [];
      let crossWeek = [];
      if (cr.credits != null) {
        creditTotals = {};
        weekAllotment = [];
        if (weekRule === 'fixed') {
          for (let i = 0; i < weeks; i++) weekAllotment.push({ week: firstWeek + i, full: true, periods: cr.credits });
        } else {
          for (const w of weekPlan) {
            // 完整週＝學分（休業式剛好在週五時，扣掉中午以後的節數）；零星週＝實際上課日的節數
            const cut = w.full && weekRule === 'partialActual' ? Math.min(cr.credits, endedCount(s.subject, w.days)) : 0;
            const periods = !w.switched && (w.full || weekRule === 'whole') ? cr.credits - cut : baseCount(s.subject, w.days);
            const switched = w.switched && periods !== cr.credits;   // 那週剛好等於學分就和一般完整週一樣
            weekAllotment.push({ week: w.week, full: w.full && !switched && (!!w.switched || !cut), periods, ...(switched ? { switched } : {}) });
          }
        }
        const base = weekAllotment.reduce((a, w) => a + w.periods, 0);
        // 零星週的基準是照原始課表數的：原訂節次不在那份課表上（例如早於最早版本、用版本推定）就沒算進去，不能再扣
        const inBase = (m) => weekRule !== 'partialActual' || (weekPlan[m.week - firstWeek]?.full !== false && !weekPlan[m.week - firstWeek]?.switched)
          || schedule.baseDay(m.date).get(m.period)?.subject === s.subject;
        movedOut = (movedAway.get(s.subject) ?? []).filter(inBase);
        crossWeek = (crossed.get(s.subject) ?? []).filter(inBase);
        for (const mode of MODES) creditTotals[mode] = base - movedOut.length - deducted[mode] + added[mode];
        const partial = weekAllotment.filter((w) => !w.full);
        const listed = (label, list) => (list.length ? `＋${label}${list.map((w) => `第${w.week}週${w.periods}節`).join('、')}` : '');
        creditFormula = partial.length && weekRule === 'partialActual'
          ? `${cr.credits}學分×${weeks - partial.length}完整週${listed('零星週', partial.filter((w) => !w.switched))}${listed('換課表週', partial.filter((w) => w.switched))}＝${base}`
          : partial.length && weekRule === 'whole'
            ? `${cr.credits}學分×${weeks}週（含零星週${partial.length}週，算整週）＝${base}`
            : `${cr.credits}學分×${weeks}週＝${base}`;
        // 核對學分與課表：完整週×學分＋零星週依原始課表的節數，應等於實際課表逐節計數。
        // （整週算法本來就會讓零星週多算，不列為異常）
        const checkBase = weekRule !== 'whole' ? base
          : weekPlan.reduce((a, w) => a + (w.full ? cr.credits : baseCount(s.subject, w.days)), 0);
        const net = -movedOut.length;
        const expected = checkBase + net + makeupCount;
        if (expected !== slotTotals.loose) {
          const what = (weekRule !== 'whole' ? creditFormula : `${cr.credits}學分×${fullWeeks}完整週＋零星週課表節數＝${checkBase}`)
            + (net ? `${movedText(movedOut.length)}＝${checkBase + net}` : '')
            + (makeupCount ? `，加週末補課 ${makeupCount} 節＝${expected}` : '');
          basisNote = explainBasis({ subject: s.subject, credits: cr.credits, semester: input.semester, weekPlan, weekAllotment, baseCount, versions: input.timetableVersions ?? [], countedPeriods, schedule, formula: expected, net, makeupCount, actual: slotTotals.loose, what });
          // 調課、單雙週、換課表版本能解釋的只寫在科目明細；解釋不了的差額才列待確認
          // 沒有課表的週一定會少節數：那是缺資料（畫面另外寫），不列待核對；其他週的問題照列
          const odd = basisNote.unexplained.filter((u) => u.why !== NO_TIMETABLE_WEEK);
          if (odd.length) {
            const gap = Math.abs(expected - slotTotals.loose);
            if (odd.length === basisNote.unexplained.length && gap * 10 > slotTotals.loose) totalDoubt = `學分×週數 ${expected} 節、課表逐節 ${slotTotals.loose} 節，差超過一成`;
            anomalies.push({
              code: 'total_basis_mismatch', severity: 'warning', subject: s.subject,
              message: `${s.subject}：${what} 節，但實際課表逐節計數為 ${slotTotals.loose} 節；${odd.map((u) => `第${u.week}週${u.why}`).join('、')}，請核對學分、週數或課表`,
            });
          }
        }
      }
      let totals = slotTotals;
      let usedBasis = 'slots';
      if (basis === 'credits') {
        if (creditTotals) { totals = creditTotals; usedBasis = 'credits'; }
        else {
          anomalies.push({
            code: 'credits_unknown', severity: 'error', subject: s.subject,
            message: `${s.subject}：無法確定學分數（${cr.reason}），暫以實際課表逐節計數，請設定學分`,
          });
        }
      }
      return {
        subject: s.subject, teachers: [...s.teachers].sort(),
        credits: cr.credits, creditsSource: cr.source, weeks, basis: usedBasis, creditFormula, weekAllotment,
        basisNote, totalDoubt, totals, slotTotals, creditTotals, deducted, added: creditTotals ? added : Object.fromEntries(MODES.map((m) => [m, 0])), makeupCount, deductedByType, sessions: s.sessions,
        // 逐節計數本來就是實數，不需要加減。movedIn 只供說明（不計節次調入的堂次不在分子分母裡，算式不加）
        movedOut: usedBasis === 'credits' ? movedOut : [],
        ...(usedBasis === 'credits' && crossWeek.length ? { crossWeek } : {}),
        movedIn: [...movedFromUncounted.values()].filter((x) => x.subject === s.subject),
        elective: electiveKind(s.subject),   // 跨班選修／分組上課：結果要提醒人工對照修課名單
      };
    })
    .sort(compareSubjectRows);   // 全站共用的科目順序（畫面、報表照這個順序，不要各自重排）
  const subjectIndex = new Map(subjectList.map((s) => [s.subject, s]));

  // 第26條二分之一：全學期應出席節數＝有學分各科正式判定的應出席節數（與 1/3 同一套）＋無學分課在同一算法裡的節數
  const enrolled = {
    total: subjectList.reduce((n, s) => n + s.totals[officialMode], 0) + otherEnrolled.size,
    slots: new Set([...otherEnrolled, ...subjectList.flatMap((s) => s.sessions.filter((x) => x.inMode[officialMode]).map((x) => `${x.date}#${x.period}`))]),
  };

  // 2) 學生
  const students = input.students ?? [];
  const absencesByStudent = new Map(students.map((s) => [s.id, []]));
  const idCount = new Map();
  for (const s of students) idCount.set(s.id, (idCount.get(s.id) ?? 0) + 1);
  const sharedIds = new Set([...idCount].filter(([, n]) => n > 1).map(([id]) => id));
  for (const a of input.absences ?? []) {
    if (!absencesByStudent.has(a.studentId)) {
      anomalies.push({ code: 'absence_unknown_student', severity: 'error', absenceId: a.id, message: `請假記錄 ${a.id} 的學生 ${a.studentId} 不在名單中` });
      continue;
    }
    absencesByStudent.get(a.studentId).push(a);
  }

  const ctx = {
    sharedIds,
    wholeTerm: new Map(),   // 科目 → 全學期在校學生共用的分母（#177）
    customCounted: !!input.countedPeriods, knownPeriods, semester, schedule, marksAt, countedPeriods, subjectSettings, credited, subjectIndex, subjectList, modeRules, near, remind, officialMode, absentAlert, otherEnrolled, movedFromUncounted,
    weekOneMonday: schedule.weekOneMonday, otherLeaves: input.otherLeaves ?? [], coverage: input.attendanceCoverage ?? {},
    asOf: input.asOf ?? null,   // 今天：之後的缺曠是預排請假，不算缺課（#312）
  };
  const studentResults = students.map((st) => computeStudent(st, absencesByStudent.get(st.id), ctx));

  return {
    meta: {
      engineVersion: ENGINE_VERSION,
      semester: { ...semester, weekOneMonday: schedule.weekOneMonday },
      weeks, fullWeeks, firstWeek, lastWeek, weekRule, weekPlan: weekPlan.map(({ week, monday, full }) => ({ week, monday, full })), totalBasis: basis,
      modeRules, officialMode, markTypes, near, remind, absentAlert, countedPeriods: [...countedPeriods], ceremonies: ceremonies.list,
      ...(input.asOf ? { asOf: input.asOf } : {}),
    },
    subjects: subjectList,
    nonCreditSubjects: [...nonCredit].sort(compareSubjects),
    enrolled,   // { total, slots }：第26條用，見上
    moveLog: schedule.moveLog,
    anomalies,
    students: studentResults,
    schedule, // 供介面查任一天的實際課表（daySlots）
    movedFromUncounted, // Map「日期#節次」→ 原訂在不計節次、調進來的那一堂（不算授課也不算缺席）
  };
}

/**
 * 第四道鎖（使用者 2026-12-26）：計入分子的每一筆缺席，那一節一定要在該模式的分母裡。
 * @param records 要算進某模式分子的紀錄
 * @param keys 該模式分母裡的節次（日期#節次）
 * @returns 不在分母裡的紀錄
 */
export const outsideDenominator = (records, keys) => records.filter((r) => !keys.has(`${r.date}#${r.period}`));

/**
 * 這位學生在該科各模式的分母：應出席節數、拿掉的節數、節次。
 * 全學期在校的學生結果都一樣，同一次計算共用一份（ctx.wholeTerm，#177）；共用的物件只能讀。
 */
function studentDenominator(s, student, ctx) {
  if (hasEnrollment(student)) return denominatorOf(s, student, ctx);
  if (!ctx.wholeTerm.has(s)) ctx.wholeTerm.set(s, denominatorOf(s, student, ctx));
  return ctx.wholeTerm.get(s);
}

function denominatorOf(s, student, ctx) {
  const totals = {};
  const removed = {};
  const keys = {};
  for (const mode of MODES) {
    removed[mode] = [...removedByWeek(s, student, mode, ctx).removed.values()].reduce((a, b) => a + b, 0);
    totals[mode] = Math.max(0, s.totals[mode] - removed[mode]);
    keys[mode] = new Set(s.sessions.filter((x) => x.inMode[mode] && isEnrolled(student, x.date)).map((x) => `${x.date}#${x.period}`));
  }
  return { totals: Object.freeze(totals), removed: Object.freeze(removed), keys };
}

function computeStudent(student, rawAbsences, ctx) {
  const { knownPeriods, semester, schedule, marksAt, countedPeriods, subjectSettings, credited, subjectIndex, subjectList, modeRules, near, remind, officialMode, movedFromUncounted } = ctx;
  const anomalies = [];
  const seen = new Map();
  const mapped = [];
  // 兩位學生用同一個識別碼：分不出缺曠是誰的，兩人都不能判定（正常存檔不會發生，開檔時也會擋）
  if (ctx.sharedIds?.has(student.id)) anomalies.push({ code: 'student_id_duplicate', severity: 'error', message: `${student.name ?? student.id} 和另一位學生的內部識別碼相同，分不出缺曠是誰的；請改用備份檔` });
  const badDates = enrollmentError(student);
  if (badDates) anomalies.push({ code: 'enrollment_invalid', severity: 'error', message: `${student.name ?? student.id}：${badDates}，請到學生頁修正` });

  for (const a of rawAbsences) {
    const type = normalizeLeaveType(a.type);
    const period = a.period == null ? null : periodKey(a.period);
    const rec = {
      id: a.id, date: a.date, period, type, typeLabel: type ? LEAVE_TYPES[type] : String(a.type ?? ''),
      majorEvent: !!a.majorEvent, note: a.note ?? '', source: a.source ?? null,
      subject: null, teacher: null, slotOrigin: null, move: null, deductions: [], status: null,
      counted: { broad: false, loose: false },
    };
    if (ctx.asOf && a.date > ctx.asOf) rec.planned = true;
    mapped.push(rec);
    const flag = (code, severity, message) => anomalies.push({ code, severity, absenceId: a.id, date: a.date, period, message });

    if (!isValidDate(a.date ?? '') || period == null || period === '') {
      rec.status = 'invalid';
      flag('absence_invalid', 'error', a.invalidReason ?? `請假記錄 ${a.id} 日期或節次錯誤`);
      continue;
    }
    if (!type) {
      rec.status = 'unknown_type';
      flag('absence_unknown_type', 'error', `${a.date} 第${period}節 假別「${a.type}」無法辨識，未計入`);
      continue;
    }
    // 手動登記落在缺曠檔涵蓋的日期、但缺曠檔沒有這筆：以缺曠檔為準，不計入（2026-12-15，報告問題 5）
    if (a.superseded) {
      rec.status = 'superseded';
      flag('absence_superseded_by_import', 'warning',
        `${a.date} 第${period}節 手動登記的${rec.typeLabel}：缺曠檔涵蓋這一天卻沒有這筆，以缺曠檔為準、未計入。請確認後刪除這筆，或請學務處更正缺曠檔後重新匯入`);
      continue;
    }
    const key = `${a.date}#${period}`;
    if (seen.has(key)) {
      const first = seen.get(key);
      rec.status = 'duplicate';
      rec.duplicateOf = first.id;
      flag('absence_duplicate', first.type === type ? 'warning' : 'error',
        first.type === type
          ? `${a.date} 第${period}節 重複登記（${first.typeLabel}／${rec.typeLabel}），以第一筆（${first.id}）為準`
          : `${a.date} 第${period}節 同一節登記了兩種假別（${first.typeLabel}／${rec.typeLabel}），這科暫停判定。請刪除登記錯的那筆後重新計算`);
      continue;
    }
    seen.set(key, rec);
    // 使用者把這個活動上的曠課登記設為「不計」（規則 9）：分子和曠課累計都不算
    if (a.activitySkipped) { rec.status = 'activity_skipped'; continue; }
    if (a.date < semester.startDate || a.date > semester.endDate) {
      rec.status = 'outside_semester';
      flag('absence_outside_semester', 'warning', `${a.date} 不在學期內（${semester.startDate}～${semester.endDate}）`);
      continue;
    }
    if (!isEnrolled(student, a.date)) {
      rec.status = 'not_enrolled';
      flag('absence_not_enrolled', 'warning', `${a.date} 第${period}節 在轉入前或休學期間，缺課和應出席節數都不算`);
      continue;
    }
    // 行事曆上這一節的活動、考試、假日：只留給明細註記「當天是○○」。
    // 算不算一律跟這一節是否計入應出席節數（分子分母同一把尺，使用者 2026-12-28 第 5 項），不再另列待核對
    rec.deductions = marksAt(a.date, period);
    if (rec.deductions.some((d) => d.noClass)) { rec.status = 'after_term'; continue; }
    const slot = schedule.days.get(a.date)?.get(period);
    // 不計入 1/3 的節次（第 0、8、9 節）沒課是常態：只記錄，不列「沒課」異常
    if (!slot && !countedPeriods.has(period)) {
      if (!/^\d+$/.test(period) && !knownPeriods.has(period)) {
        rec.status = 'unknown_period';
        flag('absence_period_unrecognized', 'error', `${a.date} 節次「${a.period}」無法辨識（不是數字節次，課表也沒有這個節次），未計入，請修正節次`);
      } else rec.status = 'non_counted_period';
      continue;
    }
    if (!slot) {
      rec.status = 'no_class';
      flag('absence_no_class', 'warning', `${a.date} 第${period}節 實際課表沒有課，無法對應科目`);
      continue;
    }
    rec.subject = slot.subject;
    rec.teacher = slot.teacher;
    rec.slotOrigin = slot.origin;
    rec.move = slot.move ?? null;
    // 同節多課是調課造成的：不擋判定（使用者 2026-12-27）。兩門同一科沒有疑義，不提示
    const from = movedFromUncounted.get(key);
    const clash = slot.displaced ? [slot.subject, ...slot.displaced.map((d) => d.subject)] : [];
    if (new Set(clash).size > 1) flag('absence_on_conflict', 'warning', `${a.date} 第${period}節 有同節多課衝突（${clash.join('／')}），${from ? `「${slot.subject}」是從不計節次調入的課，這一節不計缺課` : `先算在「${slot.subject}」`}，請確認`);
    if (!countedPeriods.has(period)) { rec.status = 'non_counted_period'; continue; }
    if (from) { rec.status = 'moved_non_counted'; rec.movedFrom = { date: from.date, period: from.period }; continue; }
    if (!credited(slot.subject)) { rec.status = 'non_credit'; continue; }
    if (!COUNTED_LEAVE_TYPES.includes(type)) { rec.status = 'not_counted_type'; continue; }
    // 預排的未來請假：科目照標（畫面與報表看得到），但還沒發生，不算缺課；日期到了才計入（#312）
    if (rec.planned) { rec.status = 'planned'; continue; }
    rec.status = 'counted';
    const session = subjectIndex.get(slot.subject).sessions.find((s) => s.date === a.date && s.period === period);
    for (const mode of MODES) rec.counted[mode] = session.inMode[mode];
  }

  // 曠課累計（曠課＋缺：使用者 2026-12-11「缺就是曠」；第 1～7 節、全部科目含沒對到科目的節次，去重後、學期內。
  // 第 0、8、9 節不算（使用者 2026-12-27；第 0 節不排課）
  // 不計節次調進第 1～7 節的那一堂（分子分母都不算）：曠課、缺照樣算進曠課累計（使用者 2026-12-31，#313）
  // 學校自訂計入節次（設定頁「計入節次範圍」）時，曠課累計也只算那幾節（數字節次以外的照舊算）
  const tallyOut = ctx.customCounted ? (p) => /^\d+$/.test(String(p)) && !countedPeriods.has(periodKey(p)) : (p) => ABSENT_TALLY_EXCLUDED_PERIODS.includes(String(p));
  const tallied = (types) => mapped.filter((r) => types.includes(r.type) && !tallyOut(r.period) && !r.planned
    && !(r.status === 'moved_non_counted' && !ABSENT_TALLY_TYPES.includes(r.type))
    && !['duplicate', 'invalid', 'outside_semester', 'superseded', 'not_enrolled', 'activity_skipped'].includes(r.status)
    && !r.deductions.some((d) => d.noClass)).length;
  const absentTotal = tallied(ABSENT_TALLY_TYPES);
  // 畫面與報表的「事曠累計」（使用者 2026-12-29）：事假＋曠課＋缺，範圍同上；節數提示仍只看曠課（含缺）
  const leaveAbsentTotal = tallied(COUNTED_LEAVE_TYPES);

  // 「缺」：自返校日起超過一個月仍未請假才轉曠課，其餘標暫定／待補假（分子一樣照算）
  resolveMissing(mapped, {
    others: ctx.otherLeaves.filter((r) => r.studentId === student.id),
    coverage: ctx.coverage[student.id] ?? [],
    semesterEnd: semester.endDate, countedPeriods, schedule, marksAt, enrolled: (d) => isEnrolled(student, d), asOf: ctx.asOf,
  });

  // 各科結果
  const subjectsOut = subjectList.map((s) => {
    const mine = mapped.filter((r) => r.subject === s.subject && r.status === 'counted').sort(compareSlotPos);
    const own = studentDenominator(s, student, ctx);
    const modes = {};
    for (const mode of MODES) {
      const total = own.totals[mode];
      const inMode = mine.filter((r) => r.counted[mode]);
      for (const r of outsideDenominator(inMode, own.keys[mode])) {
        anomalies.push({
          code: 'numerator_outside_denominator', severity: 'error', subject: s.subject, date: r.date, period: r.period, mode,
          message: `${r.date} 第${r.period}節 計入「${MODE_LABELS[mode]}」的缺課，但這一節不在應出席節數裡，${s.subject}暫停判定`,
        });
      }
      modes[mode] = {
        noExclusion: variantResult(inMode, total, false, near, remind),
        majorExcluded: variantResult(inMode, total, true, near, remind),
      };
    }
    const otherLeave = mapped.filter((r) => r.subject === s.subject && r.status === 'not_counted_type');
    const verdict = {
      noExclusion: combinedVerdict(modes, 'noExclusion', officialMode),
      majorExcluded: combinedVerdict(modes, 'majorExcluded', officialMode),
    };
    return { subject: s.subject, modes, verdict, totals: own.totals, removed: own.removed, countedAbsenceIds: mine.map((r) => r.id), otherLeaveIds: otherLeave.map((r) => r.id) };
  });

  // 有轉入／休學日期的學生：第26條的應出席節數也只算在校期間
  let enrolled = null;
  if (hasEnrollment(student) && !badDates) {
    const inside = (key) => isEnrolled(student, key.slice(0, 10));
    const other = [...ctx.otherEnrolled].filter(inside);
    enrolled = {
      total: subjectsOut.reduce((n, x) => n + x.totals[officialMode], 0) + other.length,
      slots: new Set([...other, ...subjectList.flatMap((s) => s.sessions.filter((x) => x.inMode[officialMode]).map((x) => `${x.date}#${x.period}`).filter(inside))]),
    };
  }

  // 總覽用：各正式判定的科目數
  const summary = {};
  for (const v of ['noExclusion', 'majorExcluded']) {
    const c = { reached: 0, none: 0, no_sessions: 0 };
    for (const x of subjectsOut) c[x.verdict[v].status]++;
    summary[v] = c;
  }
  return {
    student,
    summary,
    absentTotal,
    leaveAbsentTotal,
    absentAlert: absentTotal >= ctx.absentAlert,
    absences: mapped.sort(compareSlotPos),
    subjects: subjectsOut,
    anomalies,
    ...(enrolled ? { enrolled } : {}),
  };
}

export const VERDICT_LABELS = Object.freeze({
  reached: '已達 1/3',
  none: '未達 1/3',
  no_sessions: '無上課節數',
});

/**
 * 正式判定：依學校選定的算法（officialMode，預設「到校都算」）是否達 1/3。
 * reached＝已達（該科 0 分）；none＝未達；no_sessions＝該算法的應出席節數為 0，無法判定。
 * reachedModes 列出兩種算法中有哪些達標，只供參考。
 */
export function combinedVerdict(modes, variant = 'noExclusion', officialMode = DEFAULT_OFFICIAL_MODE) {
  const official = modes[officialMode][variant];
  const reachedModes = MODES.filter((m) => modes[m][variant].reached);
  if (official.level === 'no_sessions') {
    return { status: 'no_sessions', label: VERDICT_LABELS.no_sessions, mode: officialMode, reachedModes };
  }
  const status = official.reached ? 'reached' : 'none';
  return { status, label: VERDICT_LABELS[status], mode: officialMode, reachedModes };
}

function variantResult(records, total, excludeMajor, near, remind) {
  const used = [];
  const excluded = [];
  for (const r of records) {
    if (excludeMajor && r.type === 'personal' && r.majorEvent) excluded.push(r);
    else used.push(r);
  }
  // 分子＝所有計入的記錄（假別 ∈ COUNTED_LEAVE_TYPES），不寫死假別；各假別另計供顯示
  const byType = {};
  for (const r of used) byType[r.type] = (byType[r.type] ?? 0) + 1;
  const absent = byType.absent ?? 0;
  const personal = byType.personal ?? 0;
  const missing = byType.missing ?? 0;
  const numerator = used.length;
  const j = judge(numerator, total, near, remind);
  const provisional = used.filter((r) => r.pendingLeave);
  let crossing = null;
  if (j.reached) {
    for (let i = 0; i < used.length; i++) {
      if ((i + 1) * 3 >= total) {
        crossing = { absenceId: used[i].id, date: used[i].date, period: used[i].period, cumulative: i + 1 };
        break;
      }
    }
  }
  return {
    total, absent, personal, missing, byType, numerator,
    excludedMajor: excluded.length,
    // 分子裡還沒定案的「缺」：結果標暫定；final＝學期已結束仍未滿一個月（待補假，請生輔組確認）
    provisionalMissing: provisional.length, awaitingLeave: provisional.some((r) => r.pendingLeave.final),
    // 缺課比例的白話寫法（匯出與列印的算式行）；應出席 0 節沒有比例
    formula: total > 0 ? thirdText(numerator, total) : '',
    ...j, crossing,
    absenceIds: used.map((r) => r.id),
    excludedAbsenceIds: excluded.map((r) => r.id),
  };
}

/**
 * 依週彙整（報表用）：每週上課節數、計入缺課節數、累計。
 * variant: 'noExclusion' | 'majorExcluded'
 */
export function weeklyBreakdown(classResult, studentId, subject, mode, variant = 'noExclusion') {
  const s = classResult.subjects.find((x) => x.subject === subject);
  const st = classResult.students.find((x) => x.student.id === studentId);
  if (!s || !st) return null;
  const sr = st.subjects.find((x) => x.subject === subject);
  const usedIds = new Set(sr.modes[mode][variant].absenceIds);
  const absById = new Map(st.absences.map((a) => [a.id, a]));
  const weeks = new Map();
  const wk = (w) => {
    if (!weeks.has(w)) weeks.set(w, { week: w, monday: addDays(classResult.meta.semester.weekOneMonday, (w - 1) * 7), sessions: 0, slotSessions: 0, deducted: 0, added: 0, movedOut: 0, counted: 0, absences: [] });
    return weeks.get(w);
  };
  const byCredits = s.basis === 'credits';
  const allot = new Map((s.weekAllotment ?? []).map((w) => [w.week, w.periods]));
  if (byCredits) for (const w of allot.keys()) wk(w);
  for (const m of s.movedOut ?? []) wk(m.week).movedOut++;
  for (const x of s.sessions) {
    const w = wk(x.week);
    w.slotSessions = (w.slotSessions ?? 0) + (x.inMode[mode] ? 1 : 0);
    if (!x.inMode[mode]) w.deducted++;
    if (byCredits && x.makeup && (s.added?.[mode] ?? 0) > 0) w.added++;
  }
  const { removed, shifted } = removedByWeek(s, st.student, mode, { weekOneMonday: classResult.meta.semester.weekOneMonday, semester: classResult.meta.semester });
  for (const w of shifted.keys()) wk(w);
  for (const w of weeks.values()) {
    w.slotSessions = w.slotSessions ?? 0;
    // 學分制：每週應上 學分 節，扣掉該週被扣除的節次、調到不計節次的節次，加上週末補課；逐節制：該週實際課表節數。
    // 轉入前、休學期間的節次再拿掉（notEnrolled）
    w.notEnrolled = removed.get(w.week) ?? 0;
    w.allotted = byCredits ? (allot.get(w.week) ?? 0) : null;
    w.sessions = byCredits ? w.allotted - w.movedOut - w.deducted + w.added - w.notEnrolled : w.slotSessions - w.notEnrolled;
    // 和不在校週之間的跨週調課：移入（正）、移出（負）
    if (shifted.get(w.week)) { w.shifted = shifted.get(w.week); w.sessions += w.shifted; }
  }
  // 該週全部缺席（含病假等不計入者，供明細列出）
  for (const a of st.absences) {
    if (a.subject !== subject || a.status === 'duplicate') continue;
    // 不計節次調入的那一堂不在節次清單裡，缺席紀錄仍列在那一週（不計）
    const sess = s.sessions.find((x) => x.date === a.date && x.period === a.period) ?? classResult.movedFromUncounted?.get(`${a.date}#${a.period}`);
    if (!sess) continue;
    const w = wk(sess.week);
    const counts = usedIds.has(a.id);
    if (counts) w.counted++;
    w.absences.push({ ...absById.get(a.id), countsTowardThird: counts });
  }
  const rows = [...weeks.values()].sort((a, b) => a.week - b.week);
  let cs = 0;
  let cc = 0;
  for (const r of rows) {
    cs += r.sessions;
    cc += r.counted;
    r.cumulativeSessions = cs;
    r.cumulativeCounted = cc;
  }
  return { basis: s.basis, rows, totalSessions: cs, totalCounted: cc };
}

/** 調課的原訂位置：追到最早一次調課前的日期與節次 */
function originOf(move) {
  let m = move;
  while (m.prev) m = m.prev;
  return { date: m.fromDate, period: m.fromPeriod };
}

/**
 * 原訂在不計節次（第 8、9、0 節、沒勾的節次、休業式下午）、現在落在計入節次的堂次（使用者 2026-12-30）：
 * 不算授課、也不算缺席，分子分母都不收。同節多課只看排在上面的那一科。
 * @returns {Map<string, object>} 「日期#節次」→ { subject, week, date, period（原訂）, toDate, toPeriod }
 */
function uncountedOrigins(schedule, counted) {
  const out = new Map();
  for (const [date, day] of schedule.days) {
    for (const slot of day.values()) {
      if (!slot.move || !counted(date, slot.period)) continue;
      const from = originOf(slot.move);
      if (counted(from.date, from.period)) continue;
      const week = schedule.info.get(date)?.week ?? weekIndex(date, schedule.weekOneMonday);
      out.set(`${date}#${slot.period}`, { subject: slot.subject, week, ...from, toDate: date, toPeriod: slot.period });
    }
  }
  return out;
}

/**
 * 原訂在計入節次、調到不計節次的堂次（使用者 2026-12-29：分母照第 1～7 節實際節數）。
 * 看的是最早的原訂位置和現在的位置，所以調走又調回來不算。
 * 原訂在週末的課由「週末補課」處理（學分×週數本來就沒算它），這裡只看週一到週五原訂的節次。
 * @returns {Map<string, object[]>} 科目 → 各筆 { week（原訂週）, date, period, toDate, toPeriod }
 */
function movedToUncounted(schedule, { counted, credited }) {
  const out = new Map();
  for (const [date, day] of schedule.days) {
    for (const slot of day.values()) {
      // 同節多課時，被蓋掉的那幾科也要算（在不計節次上本來就沒被數到）
      for (const entry of [slot, ...(slot.displaced ?? [])]) {
        if (!entry.move || !credited(entry.subject) || counted(date, slot.period)) continue;
        const from = originOf(entry.move);
        if (weekdayOf(from.date) > 5 || !counted(from.date, from.period)) continue;
        const week = schedule.info.get(from.date)?.week ?? weekIndex(from.date, schedule.weekOneMonday);
        if (!out.has(entry.subject)) out.set(entry.subject, []);
        out.get(entry.subject).push({ week, ...from, toDate: date, toPeriod: slot.period });
      }
    }
  }
  for (const list of out.values()) list.sort(compareSlotPos);
  return out;
}

/** 調到別週、兩頭都在計入節次的節（調到不計節次的看 movedToUncounted）；週末補課照實際日期加回，不列 */
function movedAcrossWeeks(schedule, { counted, credited, semester }) {
  const out = new Map();
  const weekAt = (date) => schedule.info.get(date)?.week ?? weekIndex(date, schedule.weekOneMonday);
  const inTerm = (date) => date >= semester.startDate && date <= semester.endDate;
  for (const [date, day] of schedule.days) {
    for (const slot of day.values()) {
      for (const entry of [slot, ...(slot.displaced ?? [])]) {
        if (!entry.move || !credited(entry.subject) || !inTerm(date) || !counted(date, slot.period)) continue;
        const from = originOf(entry.move);
        if (weekdayOf(from.date) > 5 || !inTerm(from.date) || !counted(from.date, from.period)) continue;
        const week = weekAt(from.date);
        const toWeek = weekAt(date);
        if (week === toWeek) continue;
        if (!out.has(entry.subject)) out.set(entry.subject, []);
        out.get(entry.subject).push({ week, toWeek, ...from });
      }
    }
  }
  return out;
}

/** 某課表版本裡某科單週、雙週各幾節 */
function weeklyCounts(version, subject, countedPeriods) {
  let odd = 0;
  let even = 0;
  const is = (e) => String(e?.subject ?? '').trim() === subject;
  for (const row of Object.values(version.cells ?? {})) {
    for (const [p, cell] of Object.entries(row ?? {})) {
      if (!cell || !countedPeriods.has(periodKey(p))) continue;
      if (cell.odd !== undefined || cell.even !== undefined) { if (is(cell.odd)) odd++; if (is(cell.even)) even++; }
      else if (is(cell)) { odd++; even++; }
    }
  }
  return { odd, even };
}

const NO_TIMETABLE_WEEK = '有上課日沒有課表';

/**
 * 學分公式和逐節計數為什麼不同：逐週分成「課表本身」（單雙週、換版本＝可解釋；每週節數與學分不合、缺課表＝解釋不了）
 * 和「調課」（移入移出的淨增減）。
 * @returns {{ formula: number, actual: number, lines: string[], unexplained: {week:number, why:string}[] }}
 */
function explainBasis({ subject, credits, semester, weekPlan, weekAllotment, baseCount, versions, countedPeriods, schedule, formula, net, makeupCount, actual, what }) {
  const lines = [`公式：${what} 節；實際課表逐節計數 ${actual} 節`];
  const unexplained = [];
  const parityWeeks = [];
  const switchWeeks = [];
  let base = 0;
  let parityNet = 0;
  weekPlan.forEach((w, i) => {
    const has = baseCount(subject, w.days);
    base += has;
    if (!w.full) return;   // 零星週本來就照課表算
    const expected = weekAllotment?.[i]?.periods ?? credits;
    if (has === expected) return;
    const days = w.days.filter((d) => weekdayOf(d) <= 5);
    const used = [...new Set(days.map((d) => versions.filter((v) => v.startDate <= d && d <= v.endDate).sort((a, b) => (a.startDate < b.startDate ? 1 : -1))[0] ?? null))];
    const counts = used.filter(Boolean).map((v) => weeklyCounts(v, subject, countedPeriods));
    if (used.includes(null)) unexplained.push({ week: w.week, why: NO_TIMETABLE_WEEK });
    else if (counts.every((c) => c.odd + c.even === credits * 2)) {
      if (counts.some((c) => c.odd !== c.even)) { parityWeeks.push(`第${w.week}週 ${has} 節`); parityNet += has - expected; }
      else if (used.length > 1) switchWeeks.push(`第${w.week}週 ${has} 節`);
      else unexplained.push({ week: w.week, why: `課表只排到 ${has} 節` });
    } else if (used.every((v) => isTemporaryVersion(v, semester) || weeklyCounts(v, subject, countedPeriods).odd + weeklyCounts(v, subject, countedPeriods).even === credits * 2)) switchWeeks.push(`第${w.week}週 ${has} 節`);
    else {
      const c = counts.find((x) => x.odd + x.even !== credits * 2);
      unexplained.push({ week: w.week, why: `課表每週 ${c.odd === c.even ? c.odd : `${c.odd}／${c.even}`} 節，學分是 ${credits}` });
    }
  });
  if (parityWeeks.length) lines.push(`單雙週輪替（合計 ${parityNet > 0 ? '+' : ''}${parityNet} 節）：${parityWeeks.join('、')}`);
  if (switchWeeks.length) lines.push(`更換課表版本的週：${switchWeeks.join('、')}`);
  let shared = 0;   // 同一節排了兩科：只算在其中一科（另列「同節多課」）
  for (const [, day] of schedule.days ?? []) for (const [p, slot] of day) if (countedPeriods.has(p)) shared += (slot.displaced ?? []).filter((d) => d.subject === subject).length;
  if (shared) lines.push(`同節多課少算 ${shared} 節`);
  // 調出／調入計入節次已經寫在上面的公式裡；這裡只列公式沒涵蓋到的調課差額（例如早於最早版本、用版本推定的節次）
  const moved = actual - makeupCount - base + shared - net;
  if (moved) lines.push(`調課淨增減 ${moved > 0 ? '+' : ''}${moved} 節`);
  if (makeupCount) lines.push(`週末補課加回 ${makeupCount} 節`);
  return { formula, actual, lines, unexplained };
}
