// 「缺」的暫定與轉曠課（使用者 2026-12-26，依本校學生請假規則第十三點）：
// - 「缺」照算進分子，但標「暫定」：自返校日起超過一個月仍未請假，才轉正式曠課。
// - 返校日＝該生連續缺席後第一個到校日；一個月照日曆算（例：10/5 返校，到 11/5 仍未請假才轉）。
// - 「仍未請假」只能依手上的缺曠資料判斷：資料涵蓋到的最後一天晚於 11/5 才轉。沒有匯入資料就一直是暫定。
// - 學期定案（資料已涵蓋到休業式）時仍未滿一個月的標「待補假」，由生輔組人工確認。
import { addDays, monthDay as md } from './date.js';

/** 不代表缺席的假別：有遲到、早退紀錄表示人有到校 */
const PRESENT_TYPES = new Set(['late', 'early']);
/** 全校沒到校的扣除類別：這些節次不拿來判斷返校 */
const CLOSED_TYPES = new Set(['holiday', 'typhoon']);

/** 日曆上加 n 個月；沒有那一天時取當月最後一天（1/31＋1 個月＝2/28） */
export function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = total - ny * 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/**
 * date 之後第一個到校日（到 through 為止）。到校＝那天要上的節次沒有全部都是缺席紀錄。
 * known(d)＝缺曠資料有涵蓋那一天；沒涵蓋的日子不能當成有到校。找不到（資料只到缺席期間）回傳 null。
 */
export function returnDate(date, { through, absentAt, schoolPeriods, known = () => true }) {
  for (let d = addDays(date, 1); d <= through; d = addDays(d, 1)) {
    if (!known(d)) continue;
    const periods = schoolPeriods(d);
    if (periods.length && periods.some((p) => !absentAt.has(`${d}#${p}`))) return d;
  }
  return null;
}

/**
 * 替一位學生的「缺」標上暫定或轉曠課（直接改 records）。
 * @param records 這位學生的請假紀錄（computeStudent 整理過的，含 status）
 * @param others  不送進計算的其他缺曠紀錄（病假、公假等，判斷返校用）
 * @param coverage 缺曠資料涵蓋的日期範圍 [{ from, to, extra? }]；沒有匯入資料就是空的（全部暫定）
 * @param asOf     今天；晚於今天的涵蓋日期不算（還沒發生，看不出有沒有請假，#312）
 */
export function resolveMissing(records, { others = [], coverage = [], semesterEnd, countedPeriods, schedule, marksAt, enrolled = () => true, asOf = null }) {
  const missing = records.filter((r) => r.type === 'missing' && r.status === 'counted');
  if (!missing.length) return;
  const absentAt = new Set();
  for (const r of records) {
    if (r.type && !PRESENT_TYPES.has(r.type) && !['duplicate', 'invalid', 'superseded'].includes(r.status)) absentAt.add(`${r.date}#${r.period}`);
  }
  for (const r of others) if (!PRESENT_TYPES.has(r.type)) absentAt.add(`${r.date}#${String(r.period)}`);
  const cache = new Map();
  const schoolPeriods = (d) => {
    if (!cache.has(d)) {
      const day = schedule.days.get(d);
      cache.set(d, day && enrolled(d)
        ? [...day.keys()].filter((p) => countedPeriods.has(p) && !marksAt(d, p).some((m) => m.noClass || CLOSED_TYPES.has(m.type)))
        : []);
    }
    return cache.get(d);
  };
  const last = coverage.flatMap((c) => [c.to, ...(c.extra ?? [])]).reduce((a, d) => (d && (!a || d > a) ? d : a), null);
  const through = asOf && last && last > asOf ? asOf : last;
  const known = (d) => coverage.some((c) => (d >= c.from && d <= c.to) || !!c.extra?.includes(d));
  const limit = through && semesterEnd && through > semesterEnd ? semesterEnd : through;
  for (const r of missing) {
    const back = limit ? returnDate(r.date, { through: limit, absentAt, schoolPeriods, known }) : null;
    const deadline = back ? addMonths(back, 1) : null;
    if (deadline && through > deadline) {
      r.originalType = 'missing';
      r.type = 'absent';
      r.typeLabel = '曠課';
      r.overdue = { returnDate: back, deadline };
    } else {
      r.pendingLeave = { returnDate: back, deadline, final: !!(through && semesterEnd && through >= semesterEnd) };
    }
  }
}

/** 畫面與報表上的一句話：轉曠課的、暫定的各自說明 */
export function missingNote(r) {
  if (r.overdue) return `原為「缺」，${md(r.overdue.returnDate)} 返校後超過一個月（${md(r.overdue.deadline)}）未請假，轉曠課`;
  if (!r.pendingLeave) return '';
  const { returnDate: back, deadline, final } = r.pendingLeave;
  const word = final ? '待補假' : '暫定';
  return back ? `${word}：${md(back)} 返校，${md(deadline)} 前可補請假` : `${word}：缺曠資料還看不出返校日`;
}
