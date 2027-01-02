// 首頁（DESIGN.md §52）的資料：請假儀表板用的節數、趨勢、連續缺課與缺資料判斷。純函式，畫面與測試共用。
// 達 1/3、預警沿用 app/dashboard.js（和預警單同一份計算）；請假節數沿用 app/half.js 的缺曠格（和 1/3 同一套來源）。
import { compute, countedPeriodsOf, weekdayOf, addDays } from './model.js';
import { dashboardData, schoolDays, ATT_EDGE_DAYS } from './dashboard.js';
import { absenceCells, halfAbsences } from './half.js';
import { overlayOf } from './roll.js';
import { officialModeOf } from '../src/constants.js';
import { localDay } from '../src/date.js';
import { weekNo, weekCount, weekMonday } from '../src/weeks.js';
import { compareSubjects } from '../src/subject-order.js';

/** 計入 1/3 的假別（曠課、事假、缺）：圖上深色 */
export const HARD = Object.freeze(['absent', 'personal', 'missing']);
/** 不算請假的紀錄 */
const NOT_LEAVE = new Set(['late', 'early', 'self']);
/** 假別組成的順序與名稱 */
export const MIX = Object.freeze([['absent', '曠課'], ['personal', '事假'], ['missing', '缺'], ['sick', '病假'], ['official', '公假'], ['other', '其他']]);
export const mixKey = (type) => (MIX.some(([k]) => k === type) ? type : 'other');
/** 連續缺課幾天以上列名 */
export const STREAK_DAYS = 3;


/** 這個學生到 upTo 為止某科已計入幾節（和預警單同一個算法：正式判定、不排除重大事假） */
export function countedUpTo(st, subject, mode, upTo) {
  return st.absences.filter((a) => a.subject === subject && a.status === 'counted' && a.counted?.[mode] && a.date <= upTo).length;
}

/** 計入節次內、到今天為止的請假格（遲到、早退、自不算），圖與首頁共用 */
export function leaveSlots(data, cls, result, { roster, today, periods = new Set(countedPeriodsOf(data.settings).map(String)) }) {
  const leaves = [];
  for (const cell of absenceCells(data, cls, result).values()) {
    const [date, period] = cell.at.split('#');
    if (!cell.type || NOT_LEAVE.has(cell.type) || !roster.has(cell.sid) || date > today || !periods.has(String(period))) continue;
    leaves.push({ sid: cell.sid, date, period: Number(period), type: cell.type, hard: HARD.includes(cell.type) });
  }
  return leaves;
}

/** 一班：名單、缺曠格（到今天為止、計入節次內）、二分之一、已計入各科的格 */
function classLeaves(data, c, rev, today, periods) {
  const result = compute(data, c.cls, rev);
  if (!result || result.error) return { leaves: [], half: new Map(), used: new Set(), result: null };
  const roster = new Set(c.students.map((s) => s.student.id));
  const mode = officialModeOf(data.settings.officialMode);
  const leaves = leaveSlots(data, c.cls, result, { roster, today, periods });
  const used = new Set();   // 「列入各科」：學生|日期|節次
  for (const st of result.students ?? []) {
    const ids = new Set((st.subjects ?? []).flatMap((s) => s.modes[mode].noExclusion.absenceIds));
    for (const a of st.absences) if (ids.has(a.id)) used.add(`${a.studentId ?? st.student.id}|${a.date}|${Number(a.period)}`);
  }
  return { leaves, half: halfAbsences(data, c.cls, result), used, result };
}

/** 缺資料：最後一天缺曠之後，到今天已經過了 5 個上課日以上 */
export function staleInfo(data, cls, through, today) {
  if (!through) return null;
  const days = schoolDays(data, cls).filter((d) => d > through && d < today);
  if (days.length < ATT_EDGE_DAYS) return null;
  const weeks = [...new Set(days.map((d) => weekNo(data, d)))].filter((w) => w > weekNo(data, through));
  return { through, days: days.length, weeks };
}

/**
 * @param {object} data
 * @param {number} rev
 * @param {{ classIds: string[], today?: string }} opts
 */
export function homeModel(data, rev, { classIds, today = localDay() }) {
  const dash = dashboardData(data, rev, { variant: 'noExclusion' });
  if (!dash.ready) return { ready: false };
  const want = new Set(classIds);
  const periods = new Set(countedPeriodsOf(data.settings).map(String));
  const classes = dash.classes.filter((c) => want.has(c.id)).map((c) => ({ ...c, ...classLeaves(data, c, rev, today, periods) }));
  if (!classes.length) return { ready: false };
  const through = classes.reduce((m, c) => (c.through > m ? c.through : m), '');
  const lead = classes.find((c) => c.through === through) ?? classes[0];
  const stale = staleInfo(data, lead.cls, through, today);
  // 落後班：沒有缺曠資料，或比範圍裡最新的班少 5 個上課日以上
  const behind = classes.filter((c) => !c.hasData || (c.through < through && schoolDays(data, c.cls).filter((d) => d > c.through && d <= through).length >= ATT_EDGE_DAYS))
    .map((c) => ({ id: c.id, name: c.name, through: c.through }));
  const week = through ? weekNo(data, through) : 0;
  return { ready: true, classes, through, stale, behind, week, totalWeeks: weekCount(data), today };
}

export const allLeaves = (model) => model.classes.flatMap((c) => c.leaves.map((x) => ({ ...x, classId: c.id })));

/** 每週節數 → [{ week, hard, soft }]（第 1 週到資料最後一週） */
export function weekly(data, leaves, lastWeek) {
  const out = Array.from({ length: Math.max(0, lastWeek) }, (_, i) => ({ week: i + 1, hard: 0, soft: 0 }));
  for (const x of leaves) {
    const w = out[weekNo(data, x.date) - 1];
    if (w) w[x.hard ? 'hard' : 'soft']++;
  }
  return out;
}

/** 本週（資料最後一週）與上一週的請假節數；資料缺一塊時回傳 null（畫面寫「—」） */
export function weekTotals(data, leaves, model) {
  if (!model.week || model.stale) return null;
  const count = (w) => leaves.filter((x) => weekNo(data, x.date) === w).length;
  return { now: count(model.week), prev: model.week > 1 ? count(model.week - 1) : null };
}

/** 到 upTo 為止，已達 1/3 的學生：{ students, subjects } */
export function reachedAsOf(model, mode, upTo) {
  let students = 0;
  let subjects = 0;
  for (const c of model.classes) {
    if (!c.hasData || !c.result) continue;
    for (const s of c.students) {
      if (s.pending || !s.model) continue;
      const st = c.result.students.find((x) => x.student.id === s.student.id);
      const n = s.model.subjects.filter((x) => x.threshold != null && countedUpTo(st, x.subject, mode, upTo) >= x.threshold).length;
      if (n) { students++; subjects += n; }
    }
  }
  return { students, subjects };
}

/** 已達／預警的學生清單（暫停判定、驗算不一致的不算） */
export function levelStudents(model, level) {
  return model.classes.filter((c) => c.hasData).flatMap((c) => c.students).filter((s) => !s.pending && s.level === level);
}

/** 二分之一：已達人數，與沒人達到時最接近的比例（百分比） */
export function halfSummary(model) {
  let reached = 0;
  let closest = 0;
  for (const c of model.classes) for (const h of c.half.values()) {
    if (h.reached) reached++;
    else if (h.total) closest = Math.max(closest, Math.round((h.missed / h.total) * 100));
  }
  return { reached, closest };
}

/** 本週請假最多的班 */
export function topClasses(data, model, limit = 5) {
  return model.classes.map((c) => {
    const list = c.leaves.filter((x) => weekNo(data, x.date) === model.week);
    return { id: c.id, name: c.name, total: list.length, used: list.filter((x) => c.used.has(`${x.sid}|${x.date}|${x.period}`)).length };
  }).filter((x) => x.total).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'zh-Hant')).slice(0, limit);
}

/**
 * 到資料最後一天為止，仍在連續缺課（計入節次每一節都有公假以外的請假）3 天以上的學生。假日不中斷。
 * @returns {{ classId, className, student, days: number, lastAt: string }[]}
 */
export function streaks(data, model) {
  const periods = countedPeriodsOf(data.settings).map(Number);
  const out = [];
  for (const c of model.classes) {
    if (!c.through) continue;
    const days = schoolDays(data, c.cls).filter((d) => d <= c.through);
    const got = new Map();   // 學生|日期 → 有紀錄的節次
    for (const x of c.leaves) {
      if (x.type === 'official') continue;
      const k = `${x.sid}|${x.date}`;
      if (!got.has(k)) got.set(k, new Set());
      got.get(k).add(x.period);
    }
    const full = (sid, d) => periods.every((p) => got.get(`${sid}|${d}`)?.has(p));
    for (const s of c.students) {
      let i = days.length - 1;
      while (i >= 0 && full(s.student.id, days[i])) i--;
      const n = days.length - 1 - i;
      if (n >= STREAK_DAYS) out.push({ classId: c.id, className: c.name, student: s.student, days: n, lastAt: i >= 0 ? days[i] : '' });
    }
  }
  return out.sort((a, b) => b.days - a.days);
}

/** 星期一到五 × 節次的節數 */
export function weekdayPeriod(data, leaves) {
  const periods = countedPeriodsOf(data.settings).map(Number).sort((a, b) => a - b);
  const grid = periods.map((p) => ({ period: p, days: [0, 0, 0, 0, 0] }));
  for (const x of leaves) {
    const d = weekdayOf(x.date) - 1;
    const row = grid.find((r) => r.period === x.period);
    if (row && d < 5) row.days[d]++;
  }
  return grid;
}

export function typeMix(leaves) {
  const out = new Map(MIX.map(([k]) => [k, 0]));
  for (const x of leaves) out.set(mixKey(x.type), out.get(mixKey(x.type)) + 1);
  return out;
}

/** 「學生×週」一次顯示幾週 */
export const WEEK_PAGE = 10;

/**
 * 班級視角「學生×週」：一次看一段（#495）。前段＝第 1～10 週，後段＝第 11 週到期末。
 * sum＝本學期累計（不限顯示的那一段）；all＝算全部假別，否則只算曠課、事假、缺。
 * sort：sum（多到少，預設）、sum-asc、seat、seat-desc。max＝整學期單週最大值（兩段同一套深淺）。
 */
export function studentWeeks(data, cls, { from = 1, to = WEEK_PAGE, all = false, sort = 'sum' } = {}) {
  const weeks = [];
  for (let w = from; w <= to; w++) weeks.push(w);
  const by = new Map(cls.students.map((s) => [s.student.id, new Map()]));
  for (const x of cls.leaves) {
    if (!all && !x.hard) continue;
    const m = by.get(x.sid);
    const w = weekNo(data, x.date);
    if (m) m.set(w, (m.get(w) ?? 0) + 1);
  }
  let max = 0;
  const seat = (r) => r.student.seat ?? 999;
  const rows = cls.students.map((s) => {
    const m = by.get(s.student.id);
    let sum = 0;
    for (const n of m.values()) { sum += n; max = Math.max(max, n); }
    return { student: s.student, cells: weeks.map((w) => m.get(w) ?? 0), sum };
  });
  const order = {
    sum: (a, b) => b.sum - a.sum || seat(a) - seat(b),
    'sum-asc': (a, b) => a.sum - b.sum || seat(a) - seat(b),
    seat: (a, b) => seat(a) - seat(b),
    'seat-desc': (a, b) => seat(b) - seat(a),
  };
  rows.sort(order[sort] ?? order.sum);
  return { weeks, rows, max };
}

/**
 * 個人視角缺曠日曆：最近 span 週 × 週一～五。格＝{ date, n, hard, type, off }。
 */
export function calendarGrid(data, cls, sid, lastWeek, span = 8) {
  const school = new Set(schoolDays(data, cls.cls));
  const mine = new Map();
  for (const x of cls.leaves) {
    if (x.sid !== sid) continue;
    if (!mine.has(x.date)) mine.set(x.date, []);
    mine.get(x.date).push(x);
  }
  const rows = [];
  for (let w = Math.max(1, lastWeek - span + 1); w <= lastWeek; w++) {
    const monday = weekMonday(data, w);
    rows.push({ week: w, days: [0, 1, 2, 3, 4].map((i) => {
      const date = addDays(monday, i);
      const list = mine.get(date) ?? [];
      const hard = list.filter((x) => x.hard);
      const top = (hard.length ? hard : list).reduce((m, x) => m.set(x.type, (m.get(x.type) ?? 0) + 1), new Map());
      const type = [...top].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
      const inTerm = date >= data.semester.startDate && date <= data.semester.endDate;
      return { date, n: list.length, hard: !!hard.length, type, off: inTerm && !school.has(date) };
    }) });
  }
  return rows;
}

/** 個人視角「各科離 1/3 多遠」：依學分、固定科目順序 */
export function subjectMargins(row) {
  const list = row?.model ? [...row.model.subjects] : [];
  const credits = new Map(list.map((s) => [s.subject, s.credits]));
  return list.sort((a, b) => compareSubjects(a.subject, b.subject, (n) => credits.get(n)));
}

/** 本班補登和學務處紀錄不同的格數 */
export const rollEditCount = (cls) => overlayOf(cls.cls).size;
