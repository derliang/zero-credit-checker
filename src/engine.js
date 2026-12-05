// 0 學分計算引擎核心。全程整數運算。
import { eachDay, isValidDate, weekIndex, addDays } from './date.js';
import {
  LEAVE_TYPES, COUNTED_LEAVE_TYPES, normalizeLeaveType, DEFAULT_COUNTED_PERIODS,
  DEFAULT_NON_CREDIT_KEYWORDS, MODES, DEFAULT_MODE_RULES, DEFAULT_NEAR, ABSENT_ALERT_THRESHOLD, MARK_TYPES,
} from './constants.js';
import { buildActualSchedule, periodKey, compareSlotPos } from './schedule.js';

export const ENGINE_VERSION = '0.1.0';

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
 */
export function judge(numerator, total, near = DEFAULT_NEAR) {
  if (!Number.isInteger(numerator) || !Number.isInteger(total)) throw new Error('judge 只接受整數');
  if (total <= 0) return { reached: false, remaining: null, level: 'no_sessions' };
  const reached = numerator * 3 >= total;
  if (reached) return { reached, remaining: 0, level: 'reached' };
  const remaining = Math.floor((total - 1) / 3) - numerator;
  const level = numerator * near.denominator >= total * near.numerator ? 'near' : 'safe';
  return { reached, remaining, level };
}

function buildMarkIndex(input, anomalies) {
  const byDate = new Map(); // date -> [{type,label,scope,periods:Set|null,source,confidence}]
  const add = (date, m) => {
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date).push(m);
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
    for (const d of eachDay(m.date, m.endDate ?? m.date)) {
      add(d, { type: m.type, label: m.label ?? MARK_TYPES[m.type], scope: 'day', periods: null, source: m.source ?? null, confidence: m.confidence ?? null });
    }
  }
  for (const m of input.periodMarks ?? []) {
    const kind = m.kind ?? 'activity';
    if (!MARK_TYPES[kind]) {
      anomalies.push({ code: 'mark_unknown_type', severity: 'error', date: m.date, message: `未知的停課類型「${kind}」` });
      continue;
    }
    add(m.date, { type: kind, label: m.label ?? MARK_TYPES[kind], scope: 'period', periods: new Set((m.periods ?? []).map(periodKey)), source: m.source ?? null, confidence: m.confidence ?? null });
  }
  return (date, period) => {
    const list = byDate.get(date) ?? [];
    return list
      .filter((m) => m.periods === null || m.periods.has(periodKey(period)))
      .map(({ type, label, scope, source, confidence }) => ({ type, label, scope, source, confidence }));
  };
}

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
  const countedPeriods = new Set((input.countedPeriods ?? DEFAULT_COUNTED_PERIODS).map(periodKey));
  const subjectSettings = input.subjectSettings ?? {};

  const schedule = buildActualSchedule(input);
  anomalies.push(...schedule.anomalies);
  const marksAt = buildMarkIndex(input, anomalies);

  // 調課落在假日/考試日
  for (const mv of schedule.moveLog) {
    if (mv.status !== 'applied') continue;
    for (const [pos, label] of [[mv.from, '原訂'], [mv.to, '改訂']]) {
      const ms = marksAt(pos.date, pos.period);
      if (ms.length) {
        anomalies.push({
          code: 'move_on_marked_day', severity: 'warning', moveId: mv.id, date: pos.date, period: periodKey(pos.period),
          message: `調課 ${mv.id} 的${label}節次 ${pos.date} 第${periodKey(pos.period)}節 落在「${ms.map((m) => m.label).join('、')}」`,
        });
      }
    }
  }

  // 1) 各科節次清單（含扣除原因）
  const subjects = new Map();
  const nonCredit = new Set();
  for (const date of eachDay(semester.startDate, semester.endDate)) {
    const day = schedule.days.get(date);
    for (const slot of day.values()) {
      if (!countedPeriods.has(slot.period)) continue;
      if (!isCredited(slot.subject, subjectSettings)) { nonCredit.add(slot.subject); continue; }
      if (!subjects.has(slot.subject)) {
        subjects.set(slot.subject, { subject: slot.subject, teachers: new Set(), sessions: [] });
      }
      const deductions = marksAt(date, slot.period);
      const inMode = {};
      for (const mode of MODES) inMode[mode] = !deductions.some((d) => modeRules[mode].includes(d.type));
      const s = subjects.get(slot.subject);
      if (slot.teacher) s.teachers.add(slot.teacher);
      s.sessions.push({
        date, period: slot.period, week: schedule.info.get(date)?.week ?? weekIndex(date, schedule.weekOneMonday),
        teacher: slot.teacher, origin: slot.origin, move: slot.move ?? null, versionId: slot.versionId, parity: slot.parity,
        conflict: slot.displaced ? slot.displaced.map((d) => d.subject) : null,
        deductions, inMode,
      });
    }
  }
  const subjectList = [...subjects.values()]
    .map((s) => {
      s.sessions.sort(compareSlotPos);
      const totals = {};
      for (const mode of MODES) totals[mode] = s.sessions.filter((x) => x.inMode[mode]).length;
      return { subject: s.subject, teachers: [...s.teachers].sort(), totals, sessions: s.sessions };
    })
    .sort((a, b) => (a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : 0));
  const subjectIndex = new Map(subjectList.map((s) => [s.subject, s]));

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

  const studentResults = students.map((st) =>
    computeStudent(st, absencesByStudent.get(st.id), { semester, schedule, marksAt, countedPeriods, subjectSettings, subjectIndex, subjectList, modeRules, near }),
  );

  return {
    meta: {
      engineVersion: ENGINE_VERSION,
      semester: { ...semester, weekOneMonday: schedule.weekOneMonday },
      modeRules, near, countedPeriods: [...countedPeriods],
    },
    subjects: subjectList,
    nonCreditSubjects: [...nonCredit].sort(),
    moveLog: schedule.moveLog,
    anomalies,
    students: studentResults,
    schedule, // 供介面查任一天的實際課表（daySlots）
  };
}

function computeStudent(student, rawAbsences, ctx) {
  const { semester, schedule, marksAt, countedPeriods, subjectSettings, subjectIndex, subjectList, modeRules, near } = ctx;
  const anomalies = [];
  const seen = new Map();
  const mapped = [];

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
    const key = `${a.date}#${period}`;
    if (seen.has(key)) {
      const first = seen.get(key);
      rec.status = 'duplicate';
      rec.duplicateOf = first.id;
      flag('absence_duplicate', first.type === type ? 'warning' : 'error',
        `${a.date} 第${period}節 重複登記（${first.typeLabel}／${rec.typeLabel}），以第一筆（${first.id}）為準`);
      continue;
    }
    seen.set(key, rec);
    if (a.date < semester.startDate || a.date > semester.endDate) {
      rec.status = 'outside_semester';
      flag('absence_outside_semester', 'warning', `${a.date} 不在學期內（${semester.startDate}～${semester.endDate}）`);
      continue;
    }
    rec.deductions = marksAt(a.date, period);
    for (const d of rec.deductions) {
      flag(`absence_on_${d.type}`, 'warning', `${a.date} 第${period}節 是「${d.label}」，卻登記${rec.typeLabel}`);
    }
    const slot = schedule.days.get(a.date)?.get(period);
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

  // 曠課累計（全部節次、全部科目，去重後、學期內）
  const absentTotal = mapped.filter((r) => r.type === 'absent' && r.status !== 'duplicate' && r.status !== 'invalid' && r.status !== 'outside_semester').length;

  // 各科結果
  const subjectsOut = subjectList.map((s) => {
    const mine = mapped.filter((r) => r.subject === s.subject && r.status === 'counted').sort(compareSlotPos);
    const modes = {};
    for (const mode of MODES) {
      const total = s.totals[mode];
      const inMode = mine.filter((r) => r.counted[mode]);
      modes[mode] = {
        noExclusion: variantResult(inMode, total, false, near),
        majorExcluded: variantResult(inMode, total, true, near),
      };
    }
    const otherLeave = mapped.filter((r) => r.subject === s.subject && r.status === 'not_counted_type');
    return { subject: s.subject, modes, countedAbsenceIds: mine.map((r) => r.id), otherLeaveIds: otherLeave.map((r) => r.id) };
  });

  return {
    student,
    absentTotal,
    absentAlert: absentTotal >= ABSENT_ALERT_THRESHOLD,
    absences: mapped.sort(compareSlotPos),
    subjects: subjectsOut,
    anomalies,
  };
}

function variantResult(records, total, excludeMajor, near) {
  const used = [];
  const excluded = [];
  for (const r of records) {
    if (excludeMajor && r.type === 'personal' && r.majorEvent) excluded.push(r);
    else used.push(r);
  }
  const absent = used.filter((r) => r.type === 'absent').length;
  const personal = used.filter((r) => r.type === 'personal').length;
  const numerator = absent + personal;
  const j = judge(numerator, total, near);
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
    total, absent, personal, numerator,
    excludedMajor: excluded.length,
    formula: `(${absent} + ${personal}) × 3 = ${numerator * 3} ${j.reached ? '≥' : '<'} ${total}`,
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
    if (!weeks.has(w)) weeks.set(w, { week: w, monday: addDays(classResult.meta.semester.weekOneMonday, (w - 1) * 7), sessions: 0, deducted: 0, counted: 0, absences: [] });
    return weeks.get(w);
  };
  for (const x of s.sessions) {
    const w = wk(x.week);
    if (x.inMode[mode]) w.sessions++;
    else w.deducted++;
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
  return { rows, totalSessions: cs, totalCounted: cc };
}
