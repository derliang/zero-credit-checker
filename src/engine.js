// 0 學分計算引擎核心。全程整數運算。
import { eachDay, isValidDate, weekIndex, addDays, weekdayOf } from './date.js';
import {
  LEAVE_TYPES, COUNTED_LEAVE_TYPES, normalizeLeaveType, DEFAULT_COUNTED_PERIODS,
  DEFAULT_NON_CREDIT_KEYWORDS, MODES, MODE_LABELS, DEFAULT_MODE_RULES, DEFAULT_NEAR, ABSENT_ALERT_THRESHOLD, MARK_TYPES as BUILTIN_MARK_TYPES,
  DEFAULT_OPENING_PERIODS, DEFAULT_OFFICIAL_MODE, DEFAULT_REMIND, electiveKind,
  halfDayPeriods, CLOSING_PM_LABEL, CLOSING_PM_SOURCE,
} from './constants.js';
import { hasEnrollment, enrollmentError, isEnrolled, removedByWeek } from './enrollment.js';
import { resolveMissing } from './pending-leave.js';
import { buildActualSchedule, periodKey, compareSlotPos, moveName } from './schedule.js';
import { isDeducted } from './deduction.js';

export const ENGINE_VERSION = '1.8.0';

/** 曠課累計（42 節提示）算哪些假別：曠課＋缺（使用者 2026-12-11：「缺就是曠」）。與計入 1/3 的假別無關 */
export const ABSENT_TALLY_TYPES = Object.freeze(['absent', 'missing']);
/** 曠課累計不算的節次：第 8、9 節輔導課（使用者 2026-12-15 定案；第 0 節仍算） */
export const ABSENT_TALLY_EXCLUDED_PERIODS = Object.freeze(['8', '9']);

/** 科目是否計入（有學分）。subjectSettings[科目].credited 優先，否則依預設關鍵字。 */
export function isCredited(subject, subjectSettings = {}) {
  const s = subjectSettings[subject];
  if (s && typeof s.credited === 'boolean') return s.credited;
  return !DEFAULT_NON_CREDIT_KEYWORDS.some((k) => subject.includes(k));
}

/**
 * 判定（純整數）。
 * reached：numerator*3 >= total（剛好 1/3 算達標）
 * remaining：還能再缺幾節仍不達標 = floor((total-1)/3) - numerator
 * level：reached（×3 ≥ 總節數）＞ near「預警」（×4）＞ remind「提醒」（×5）＞ safe
 */
export function judge(numerator, total, near = DEFAULT_NEAR, remind = DEFAULT_REMIND) {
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
  for (const v of versions) {
    if (v.endDate < semester.startDate || v.startDate > semester.endDate) continue;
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
  }
  if (counts.size === 1 && !counts.has(0)) return { credits: [...counts][0], source: 'timetable', reason: null };
  if (counts.size > 1) return { credits: null, source: null, reason: `各課表版本每週節數不同（${[...counts].join('、')}）` };
  return { credits: null, source: null, reason: '課表中找不到此科' };
}

/**
 * 始業式、休業式（使用者 2026-12-11 定案扣始業式第 1～3 節；2026-12-26：休業式只上半天）。
 * 來源優先序：行事曆標記（dayMarks／periodMarks 已有 opening／closing 類型）＞ input.ceremonies 設定 ＞ 學期設定（開學日、休業式日期）。
 * input.ceremonies = { opening?: false | { date?, periods?, actual?, actualAt? }, closing?: 同左 }；false＝不自動產生。
 * periods 沒寫＝預設（始業式第 1～3 節、休業式上午第 1～4 節）；null 或 []＝全日。actual 同行事曆標記的單筆指定。
 * 休業式當天下午另外固定加一筆「沒有課」（noClass）：不受停用、指定節次、單筆指定、類別勾選影響。上下午分界＝input.amLast。
 * @returns {{ dayMarks: object[], periodMarks: object[], list: object[] }}
 */
export function resolveCeremonies(input, schedule, anomalies) {
  const semester = input.semester;
  const cfg = input.ceremonies ?? {};
  const out = { dayMarks: [], periodMarks: [], list: [] };
  const fromCalendar = (type) => [...(input.dayMarks ?? []), ...(input.periodMarks ?? [])]
    .filter((m) => (m.type ?? m.kind) === type);
  const checkSchoolDay = (type, date, label) => {
    if (!schedule.info.get(date)?.schoolDay) {
      anomalies.push({ code: 'ceremony_not_school_day', severity: 'warning', type, date, message: `${label}日期 ${date} 不是上課日（週一～週五），該日不扣任何節次，請確認${label}日期` });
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
      anomalies.push({ code: 'ceremony_invalid_date', severity: 'error', type, date, message: `${name}日期 ${date} 不在學期內，未扣除` });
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
  }
  return out;
}

/** 標記上和扣除清單有關的欄位；沒有的不帶，舊資料的扣除原因維持原樣 */
const listFields = (m) => ({
  ...(typeof m.actual === 'boolean' ? { actual: m.actual, ...(m.actualAt ? { actualAt: m.actualAt } : {}) } : {}),
  ...(m.manual ? { manual: true } : {}),
  ...(m.edited ? { edited: true } : {}),
  ...(m.auto ? { auto: true } : {}),
  ...(m.noClass ? { noClass: true } : {}),
});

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
      anomalies.push({ code: 'mark_invalid_date', severity: 'error', date: m.date, message: `不上課標記「${m.label ?? MARK_TYPES[m.type]}」的結束日 ${m.endDate} 早於開始日 ${m.date}，沒有扣除，請到「學期與行事曆」修正` });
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
      anomalies.push({ code: 'mark_invalid_date', severity: 'error', date: m.date, message: `逐節停課標記「${m.label ?? MARK_TYPES[kind]}」${m.date ?? ''} ${why}，沒有正確扣除，請到「學期與行事曆」修正` });
      continue;
    }
    add(m.date, { type: kind, label: m.label ?? MARK_TYPES[kind], scope: 'period', periods: new Set((m.periods ?? []).map(periodKey)), source: m.source ?? null, confidence: m.confidence ?? null, ...listFields(m) });
  }
  const marksAt = (date, period) => {
    const list = byDate.get(date) ?? [];
    return list
      .filter((m) => m.periods === null || m.periods.has(periodKey(period)))
      .map(({ periods, ...rest }) => rest);
  };
  return { marksAt, forced };
}

/** 放假類（broad 有扣）的項目被指定「narrow 不扣」：narrow 可能大於 broad，提醒但不擋判定 */

/**
 * 計算整班。
 * @param {object} input 見 README「輸入資料結構」
 */
export function computeClass(input) {
  const anomalies = [];
  const semester = input.semester;
  for (const k of ['startDate', 'endDate']) {
    if (!isValidDate(semester?.[k] ?? '')) throw new Error(`semester.${k} 日期錯誤`);
  }
  const modeRules = { ...DEFAULT_MODE_RULES, ...(input.modeRules ?? {}) };
  const near = input.near ?? DEFAULT_NEAR;
  const remind = input.remind ?? DEFAULT_REMIND;
  const officialMode = input.officialMode ?? DEFAULT_OFFICIAL_MODE;
  if (!MODES.includes(officialMode)) throw new Error(`officialMode 只能是 ${MODES.join('、')}：${officialMode}`);
  const countedPeriods = new Set((input.countedPeriods ?? DEFAULT_COUNTED_PERIODS).map(periodKey));
  const subjectSettings = input.subjectSettings ?? {};

  const schedule = buildActualSchedule(input);
  anomalies.push(...schedule.anomalies);
  // 認得的節次：數字節次，加上課表裡出現過的節次（課後輔導等）；缺曠的節次不在其中就是無法辨識（全形、夾字等）
  const knownPeriods = new Set();
  for (const v of input.timetableVersions ?? []) for (const row of Object.values(v.cells ?? {})) for (const p of Object.keys(row ?? {})) knownPeriods.add(periodKey(p));
  const markTypes = { ...BUILTIN_MARK_TYPES, ...(input.markTypes ?? {}) };
  for (const mode of MODES) {
    for (const t of modeRules[mode]) {
      if (!markTypes[t]) anomalies.push({ code: 'mode_rule_unknown_type', severity: 'error', mode, message: `${mode} 模式的扣除項目「${t}」不是已定義的類別` });
    }
  }
  // 扣除規則應有 表定 ⊆ 應上 ⊆ 實際 的包含關係，才能保證 實際 ≤ 應上 ≤ 表定
  const notNested = [['loose', 'broad'], ['broad', 'narrow']]
    .filter(([a, b]) => modeRules[a].some((t) => !modeRules[b].includes(t)));
  if (notNested.length) {
    anomalies.push({
      code: 'mode_rules_not_nested', severity: 'warning', pairs: notNested,
      message: `扣除設定不是逐層包含（${notNested.map(([a, b]) => `「${MODE_LABELS[a]}」扣的類別「${MODE_LABELS[b]}」沒扣`).join('；')}），總節數可能不再是 ${MODES.map((m) => `「${MODE_LABELS[m]}」`).join(' ≤ ')}`,
    });
  }
  const ceremonies = resolveCeremonies(input, schedule, anomalies);
  const allMarks = {
    dayMarks: [...(input.dayMarks ?? []), ...ceremonies.dayMarks],
    periodMarks: [...(input.periodMarks ?? []), ...ceremonies.periodMarks],
  };
  const { marksAt, forced } = buildMarkIndex(allMarks, semester, anomalies, markTypes);

  // 調課落在假日/考試日
  for (const mv of schedule.moveLog) {
    if (mv.status !== 'applied') continue;
    for (const [pos, label] of [[mv.from, '原訂'], [mv.to, '改訂']]) {
      const ms = marksAt(pos.date, pos.period);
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
      if (!countedPeriods.has(slot.period)) continue;
      if (!isCredited(slot.subject, subjectSettings)) {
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
      // 所以依使用者 2026-12-15 定案，補課節數要加回總節數（只加在有扣除項目的模式）。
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
  // 週數算法：whole（預設，使用者 2026-12-11 定案）＝學期涵蓋的每一週都算整週，零星週也算；
  // fixed＝使用者輸入行事曆週數；partialActual（舊預設，已被推翻，保留供相容）＝完整週×學分＋零星週依課表實際節數
  const weekRule = Number.isInteger(semester.weekCount) ? 'fixed' : (input.weekRule ?? 'whole');
  if (!['fixed', 'partialActual', 'whole'].includes(weekRule)) throw new Error(`weekRule 只能是 fixed、partialActual、whole：${weekRule}`);
  const weeks = weekRule === 'fixed' ? semester.weekCount : weekPlan.length;
  const fullWeeks = weekPlan.filter((w) => w.full).length;
  /** 某科在某些日子依「原始課表」（不含調課）的節數 */
  const baseCount = (subject, dates) => {
    let n = 0;
    for (const d of dates) for (const slot of schedule.baseDay(d).values()) if (slot.subject === subject && countedPeriods.has(slot.period)) n++;
    return n;
  };
  const basis = input.totalBasis ?? 'credits';
  if (!['credits', 'slots'].includes(basis)) throw new Error(`totalBasis 只能是 credits 或 slots：${basis}`);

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
      if (cr.credits != null) {
        creditTotals = {};
        weekAllotment = [];
        if (weekRule === 'fixed') {
          for (let i = 0; i < weeks; i++) weekAllotment.push({ week: firstWeek + i, full: true, periods: cr.credits });
        } else {
          for (const w of weekPlan) {
            const periods = w.full || weekRule === 'whole' ? cr.credits : baseCount(s.subject, w.days);
            weekAllotment.push({ week: w.week, full: w.full, periods });
          }
        }
        const base = weekAllotment.reduce((a, w) => a + w.periods, 0);
        for (const mode of MODES) creditTotals[mode] = base - deducted[mode] + added[mode];
        const partial = weekAllotment.filter((w) => !w.full);
        creditFormula = partial.length && weekRule === 'partialActual'
          ? `${cr.credits}學分×${fullWeeks}完整週＋零星週${partial.map((w) => `第${w.week}週${w.periods}節`).join('、')}＝${base}`
          : partial.length && weekRule === 'whole'
            ? `${cr.credits}學分×${weeks}週（含零星週${partial.length}週，算整週）＝${base}`
            : `${cr.credits}學分×${weeks}週＝${base}`;
        // 核對學分與課表：完整週×學分＋零星週依原始課表的節數，應等於實際課表逐節計數。
        // （整週算法本來就會讓零星週多算，不列為異常）
        const checkBase = weekRule === 'fixed' ? base
          : weekPlan.reduce((a, w) => a + (w.full ? cr.credits : baseCount(s.subject, w.days)), 0);
        if (checkBase + makeupCount !== slotTotals.loose) {
          const what = (weekRule === 'fixed' ? creditFormula : `${cr.credits}學分×${fullWeeks}完整週＋零星週課表節數＝${checkBase}`)
            + (makeupCount ? `，加週末補課 ${makeupCount} 節＝${checkBase + makeupCount}` : '');
          anomalies.push({
            code: 'total_basis_mismatch', severity: 'warning', subject: s.subject,
            message: `${s.subject}：${what} 節，但實際課表逐節計數為 ${slotTotals.loose} 節，請核對學分、週數或課表`,
          });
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
        totals, slotTotals, creditTotals, deducted, added: creditTotals ? added : Object.fromEntries(MODES.map((m) => [m, 0])), makeupCount, deductedByType, sessions: s.sessions,
        elective: electiveKind(s.subject),   // 跨班選修／分組上課：結果要提醒人工對照修課名單
      };
    })
    .sort((a, b) => (a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : 0));
  const subjectIndex = new Map(subjectList.map((s) => [s.subject, s]));

  // 第26條二分之一：全學期修習總節數＝有學分各科正式判定的總節數（與 1/3 同一套）＋無學分課在同一算法裡的節數
  const enrolled = {
    total: subjectList.reduce((n, s) => n + s.totals[officialMode], 0) + otherEnrolled.size,
    slots: new Set([...otherEnrolled, ...subjectList.flatMap((s) => s.sessions.filter((x) => x.inMode[officialMode]).map((x) => `${x.date}#${x.period}`))]),
  };

  // 2) 學生
  const students = input.students ?? [];
  const absencesByStudent = new Map(students.map((s) => [s.id, []]));
  for (const a of input.absences ?? []) {
    if (!absencesByStudent.has(a.studentId)) {
      anomalies.push({ code: 'absence_unknown_student', severity: 'error', absenceId: a.id, message: `請假記錄 ${a.id} 的學生 ${a.studentId} 不在名單中` });
      continue;
    }
    absencesByStudent.get(a.studentId).push(a);
  }

  const ctx = {
    knownPeriods, semester, schedule, marksAt, countedPeriods, subjectSettings, subjectIndex, subjectList, modeRules, near, remind, officialMode, otherEnrolled,
    weekOneMonday: schedule.weekOneMonday, otherLeaves: input.otherLeaves ?? [], coverage: input.attendanceCoverage ?? {},
  };
  const studentResults = students.map((st) => computeStudent(st, absencesByStudent.get(st.id), ctx));

  return {
    meta: {
      engineVersion: ENGINE_VERSION,
      semester: { ...semester, weekOneMonday: schedule.weekOneMonday },
      weeks, fullWeeks, firstWeek, lastWeek, weekRule, weekPlan: weekPlan.map(({ week, monday, full }) => ({ week, monday, full })), totalBasis: basis,
      modeRules, officialMode, markTypes, near, remind, countedPeriods: [...countedPeriods], ceremonies: ceremonies.list,
    },
    subjects: subjectList,
    nonCreditSubjects: [...nonCredit].sort(),
    enrolled,   // { total, slots }：第26條用，見上
    moveLog: schedule.moveLog,
    anomalies,
    students: studentResults,
    schedule, // 供介面查任一天的實際課表（daySlots）
  };
}

/**
 * 第四道鎖（使用者 2026-12-26）：計入分子的每一筆缺席，那一節一定要在該模式的分母裡。
 * @param records 要算進某模式分子的紀錄
 * @param keys 該模式分母裡的節次（日期#節次）
 * @returns 不在分母裡的紀錄
 */
export const outsideDenominator = (records, keys) => records.filter((r) => !keys.has(`${r.date}#${r.period}`));

/** 這位學生在該科各模式的分母：總節數、拿掉的節數、節次 */
function studentDenominator(s, student, ctx) {
  const totals = {};
  const removed = {};
  const keys = {};
  for (const mode of MODES) {
    removed[mode] = [...removedByWeek(s, student, mode, ctx).values()].reduce((a, b) => a + b, 0);
    totals[mode] = Math.max(0, s.totals[mode] - removed[mode]);
    keys[mode] = new Set(s.sessions.filter((x) => x.inMode[mode] && isEnrolled(student, x.date)).map((x) => `${x.date}#${x.period}`));
  }
  return { totals, removed, keys };
}

function computeStudent(student, rawAbsences, ctx) {
  const { knownPeriods, semester, schedule, marksAt, countedPeriods, subjectSettings, subjectIndex, subjectList, modeRules, near, remind, officialMode } = ctx;
  const anomalies = [];
  const seen = new Map();
  const mapped = [];
  const badDates = enrollmentError(student);
  if (badDates) anomalies.push({ code: 'enrollment_invalid', severity: 'error', message: `${student.name ?? student.id}：${badDates}，請到學生頁修正` });

  for (const a of rawAbsences) {
    const type = normalizeLeaveType(a.type);
    const period = a.period == null ? null : periodKey(a.period);
    const rec = {
      id: a.id, date: a.date, period, type, typeLabel: type ? LEAVE_TYPES[type] : String(a.type ?? ''),
      majorEvent: !!a.majorEvent, note: a.note ?? '', source: a.source ?? null,
      subject: null, teacher: null, slotOrigin: null, move: null, deductions: [], status: null,
      counted: { narrow: false, broad: false, loose: false },
    };
    mapped.push(rec);
    const flag = (code, severity, message) => anomalies.push({ code, severity, absenceId: a.id, date: a.date, period, message });

    if (!isValidDate(a.date ?? '') || period == null || period === '') {
      rec.status = 'invalid';
      flag('absence_invalid', 'error', `請假記錄 ${a.id} 日期或節次錯誤`);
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
    if (a.date < semester.startDate || a.date > semester.endDate) {
      rec.status = 'outside_semester';
      flag('absence_outside_semester', 'warning', `${a.date} 不在學期內（${semester.startDate}～${semester.endDate}）`);
      continue;
    }
    if (!isEnrolled(student, a.date)) {
      rec.status = 'not_enrolled';
      flag('absence_not_enrolled', 'warning', `${a.date} 第${period}節 在轉入前或休學期間，分子分母都不算`);
      continue;
    }
    rec.deductions = marksAt(a.date, period);
    for (const d of rec.deductions) {
      flag(`absence_on_${d.type}`, 'warning', `${a.date} 第${period}節 是「${d.label}」，卻登記${rec.typeLabel}`);
    }
    const slot = schedule.days.get(a.date)?.get(period);
    // 不計入 1/3 的節次（第 0、8、9 節）沒課是常態：只記錄（曠課累計照算），不列「沒課」異常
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
    if (slot.displaced) flag('absence_on_conflict', 'error', `${a.date} 第${period}節 有同節多課衝突（${[slot.subject, ...slot.displaced.map((d) => d.subject)].join('／')}），科目對應待確認`);
    if (!countedPeriods.has(period)) { rec.status = 'non_counted_period'; continue; }
    if (!isCredited(slot.subject, subjectSettings)) { rec.status = 'non_credit'; continue; }
    if (!COUNTED_LEAVE_TYPES.includes(type)) { rec.status = 'not_counted_type'; continue; }
    rec.status = 'counted';
    const session = subjectIndex.get(slot.subject).sessions.find((s) => s.date === a.date && s.period === period);
    for (const mode of MODES) rec.counted[mode] = session.inMode[mode];
  }

  // 曠課累計（曠課＋缺：使用者 2026-12-11「缺就是曠」；第 0～7 節、全部科目含沒對到科目的節次，去重後、學期內。
  // 第 8、9 節輔導課不算（使用者 2026-12-15 定案）
  const absentTotal = mapped.filter((r) => ABSENT_TALLY_TYPES.includes(r.type) && !ABSENT_TALLY_EXCLUDED_PERIODS.includes(String(r.period))
    && !['duplicate', 'invalid', 'outside_semester', 'superseded', 'not_enrolled'].includes(r.status)
    && !r.deductions.some((d) => d.noClass)).length;

  // 「缺」：自返校日起超過一個月仍未請假才轉曠課，其餘標暫定／待補假（分子一樣照算）
  resolveMissing(mapped, {
    others: ctx.otherLeaves.filter((r) => r.studentId === student.id),
    coverage: ctx.coverage[student.id] ?? [],
    semesterEnd: semester.endDate, countedPeriods, schedule, marksAt, enrolled: (d) => isEnrolled(student, d),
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
          message: `${r.date} 第${r.period}節 計入「${MODE_LABELS[mode]}」的缺課，但這一節不在總節數裡，${s.subject}暫停判定`,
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

  // 有轉入／休學日期的學生：第26條的修習總節數也只算在校期間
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
    absentAlert: absentTotal >= ABSENT_ALERT_THRESHOLD,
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
 * reached＝已達（該科 0 分）；none＝未達；no_sessions＝該算法的總節數為 0，無法判定。
 * reachedModes 列出三種算法中有哪些達標，只供參考。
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

function formulaTerms(byType) {
  const keys = ['absent', 'personal', ...Object.keys(byType).filter((t) => t !== 'absent' && t !== 'personal').sort((a, b) => COUNTED_LEAVE_TYPES.indexOf(a) - COUNTED_LEAVE_TYPES.indexOf(b))];
  return keys.map((t) => byType[t] ?? 0);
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
    // 算式：曠課＋事假一定列出，其他計入假別（如「缺」）有數字才列，各項加總必為 numerator
    formula: `(${formulaTerms(byType).join(' + ')}) × 3 = ${numerator * 3} ${j.reached ? '≥' : '<'} ${total}`,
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
    if (!weeks.has(w)) weeks.set(w, { week: w, monday: addDays(classResult.meta.semester.weekOneMonday, (w - 1) * 7), sessions: 0, slotSessions: 0, deducted: 0, added: 0, counted: 0, absences: [] });
    return weeks.get(w);
  };
  const byCredits = s.basis === 'credits';
  const allot = new Map((s.weekAllotment ?? []).map((w) => [w.week, w.periods]));
  if (byCredits) for (const w of allot.keys()) wk(w);
  for (const x of s.sessions) {
    const w = wk(x.week);
    w.slotSessions = (w.slotSessions ?? 0) + (x.inMode[mode] ? 1 : 0);
    if (!x.inMode[mode]) w.deducted++;
    if (byCredits && x.makeup && (s.added?.[mode] ?? 0) > 0) w.added++;
  }
  const removed = removedByWeek(s, st.student, mode, { weekOneMonday: classResult.meta.semester.weekOneMonday, semester: classResult.meta.semester });
  for (const w of weeks.values()) {
    w.slotSessions = w.slotSessions ?? 0;
    // 學分制：每週應上 學分 節，扣掉該週被扣除的節次，加上週末補課節次；逐節制：該週實際課表節數。
    // 轉入前、休學期間的節次再拿掉（notEnrolled）
    w.notEnrolled = removed.get(w.week) ?? 0;
    w.allotted = byCredits ? (allot.get(w.week) ?? 0) : null;
    w.sessions = byCredits ? w.allotted - w.deducted + w.added - w.notEnrolled : w.slotSessions - w.notEnrolled;
  }
  // 該週全部缺席（含病假等不計入者，供明細列出）
  for (const a of st.absences) {
    if (a.subject !== subject || a.status === 'duplicate') continue;
    const sess = s.sessions.find((x) => x.date === a.date && x.period === a.period);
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
