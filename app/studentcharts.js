// 學生頁與單科明細的圖（DESIGN.md §53.3；模擬頁 V3、V4、V8、V11）的資料。只整理，不另外判定：
// 節數、門檻、達標一律取引擎結果；缺曠格和首頁同一套（app/home.js），日曆和首頁的數字一致。
import { marksOf, countedPeriodsOf } from './model.js';
import { calendarGrid, leaveSlots } from './home.js';
import { isEnrolled } from '../src/enrollment.js';
import { weekNo, weekCount } from '../src/weeks.js';
import { typeCounts } from '../src/constants.js';
import { weeklyBreakdown, isDeducted, dates } from '../src/index.js';

/** 推估用最近幾週的平均速度 */
export const RECENT_WEEKS = 4;

/** 整學期缺曠日曆：weeks＝[{ week, days: 週一～五 }]；weekend＝落在週末（補課日）沒畫在格子裡的節數 */
export function studentCalendar(data, view, result, studentId, today) {
  const cls = data.classes.find((c) => c.id === view?.id) ?? view;   // 傳進來可能是全校資料組成的檢視物件
  const leaves = leaveSlots(data, cls, result, { roster: new Set([studentId]), today, periods: new Set(countedPeriodsOf(data.settings).map(String)) });
  const total = weekCount(data);
  const exam = new Set();
  for (const m of marksOf(data, cls).dayMarks) {
    if (m.type === 'exam') for (const d of dates.eachDay(m.date, m.endDate && m.endDate > m.date ? m.endDate : m.date)) exam.add(d);
  }
  const { startDate, endDate } = data.semester;
  const weeks = calendarGrid(data, { cls, leaves }, studentId, total, total).map((r) => ({
    week: r.week,
    days: r.days.map((d) => ({
      ...d, week: r.week, exam: exam.has(d.date), future: d.date > today, inTerm: d.date >= startDate && d.date <= endDate,
      list: leaves.filter((x) => x.date === d.date).sort((a, b) => a.period - b.period),
    })),
  }));
  const shown = new Set(weeks.flatMap((w) => w.days.map((d) => d.date)));
  return { weeks, leaves: leaves.sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period), weekend: leaves.filter((x) => !shown.has(x.date)).length };
}

/** 資料到第幾週（0＝沒有缺曠資料）。through＝缺曠涵蓋到哪一天；沒有就看這位學生最後一筆 */
export function dataWeek(data, st, through) {
  const last = through || (st.absences ?? []).filter((a) => !a.planned).reduce((m, a) => (a.date > m ? a.date : m), '');
  return last ? Math.max(1, Math.min(weekNo(data, last), weekCount(data))) : 0;
}

/** 每週累計缺課節數：cum[週次]（cum[0]＝0），沒有課的週沿用上一週 */
export function cumulativeByWeek(data, result, studentId, subject, mode, variant) {
  const rows = new Map((weeklyBreakdown(result, studentId, subject, mode, variant)?.rows ?? []).map((w) => [w.week, w]));
  const cum = [0];
  for (let w = 1; w <= weekCount(data); w++) cum.push(rows.get(w)?.cumulativeCounted ?? cum[w - 1]);
  return cum;
}

/**
 * 推估哪一週達 1/3：用最近 4 週（不足 4 週就用全部）的平均速度。不是判定，畫面一定標「推估」。
 * 回傳 null＝不推估（資料不到兩週、已達、最近沒有缺課）；within＝本學期內到不到得了。
 */
export function projectReach(cum, week, threshold, total) {
  if (!week || week < 2 || !threshold || cum[week] >= threshold) return null;
  const span = Math.min(RECENT_WEEKS, week);
  const speed = (cum[week] - cum[week - span]) / span;
  if (!(speed > 0)) return null;
  const at = week + Math.ceil((threshold - cum[week]) / speed - 1e-9);
  return { from: week, span, speed, week: at, within: at <= total };
}

export const thirdOf = (total) => Math.ceil(total / 3);

/** 本學期這一科還剩幾節課（今天以後、這種算法要上、在校期間） */
export function remainingLessons(subject, student, mode, today) {
  return (subject?.sessions ?? []).filter((x) => x.date > today && x.inMode[mode] && isEnrolled(student, x.date)).length;
}

/** 已達、預警學分占本學期學分，與學期缺課比例（V11）。暫停判定的科目不算已達或預警，也不進缺課比例 */
export function creditShare(result, st, mode, variant) {
  const credits = new Map(result.subjects.map((s) => [s.subject, s.credits]));
  const out = { reached: [], near: [], rows: [], total: 0, missed: 0, lessons: 0, unknown: [], held: [] };
  for (const sr of st.subjects) {
    const c = credits.get(sr.subject);
    const m = sr.hold?.length ? null : sr.modes[mode][variant];
    if (m) { out.missed += m.numerator; out.lessons += m.total; } else out.held.push(sr.subject);
    const level = m?.level === 'reached' || m?.level === 'near' ? m.level : m ? 'other' : 'held';
    out.rows.push({ subject: sr.subject, credits: c ?? null, level });
    if (!(c > 0)) { out.unknown.push(sr.subject); continue; }
    out.total += c;
    if (level === 'reached' || level === 'near') out[level].push({ subject: sr.subject, credits: c });
  }
  const sum = (list) => list.reduce((n, x) => n + x.credits, 0);
  out.reachedCredits = sum(out.reached);
  out.nearCredits = sum(out.near);
  return out;
}

/**
 * 應出席節數拆解（V8）：原定 − 各類不上課 −調到不計節次 − 轉入前／休學 ＋ 週末補課 ＝ 應出席。
 * 和「不上課的節次」卡同一條算式，所以兩邊數字一定相同。每段附上是哪幾節（沒有逐節資料的段是空陣列）。
 */
export function denominatorSteps(subject, sr, mode, variant, rules, types) {
  const r = sr.modes[mode][variant];
  const deducted = subject.deducted?.[mode] ?? 0;
  const makeup = subject.basis === 'credits' ? (subject.added?.[mode] ?? 0) : 0;
  const removed = sr.removed?.[mode] ?? 0;
  const moved = subject.movedOut?.length ?? 0;
  const base = r.total + deducted - makeup + removed + moved;
  const by = {};
  for (const x of subject.sessions) {
    if (x.inMode[mode]) continue;
    const hits = x.deductions.filter((d) => isDeducted(d, mode, rules));
    const type = rules[mode].find((k) => hits.some((d) => d.type === k)) ?? hits[0]?.type;
    const label = [...new Set(hits.map((d) => d.label || types[d.type] || d.type))].join('、');
    (by[type] ??= []).push({ date: x.date, period: x.period, label });
  }
  const steps = typeCounts(rules[mode], subject.deductedByType?.[mode])
    .map(([key, n]) => ({ key, label: types[key] ?? key, n: -n, sessions: by[key] ?? [] }));
  if (moved) steps.push({ key: 'moved', label: '調到不計節次', n: -moved, sessions: subject.movedOut.filter((m) => m.date).map((m) => ({ date: m.date, period: m.period, label: '調到不計節次' })) });
  if (removed) steps.push({ key: 'away', label: '轉入前／休學期間', n: -removed, sessions: [] });
  if (makeup) steps.push({ key: 'makeup', label: '週末補課', n: makeup, sessions: subject.sessions.filter((x) => x.makeup && x.inMode[mode]).map((x) => ({ date: x.date, period: x.period, label: '週末補課' })) });
  return { base, steps, total: r.total, threshold: thirdOf(r.total) };
}
