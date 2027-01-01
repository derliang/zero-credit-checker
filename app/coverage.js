// 資料覆蓋時間軸（DESIGN.md §53.3；模擬頁 ui-第二輪 V5）：每班一列、橫軸整個學期。純資料，畫面在 app/views/coverage.js。
// 缺曠涵蓋區間和缺口的門檻與 app/dashboard.js 的 findGaps 是同一份。
import { attendanceCoverage, attendanceGapRuns, schoolDays, uncoveredRuns, unappliedMoveIds, mergeIntervals, gradeOfClass, localDate } from './dashboard.js';
import { trackedStudents, timetableOf, schoolClassOf, autoSupersededOf } from './model.js';
import { rollAbsences, overlayOf } from './roll.js';
import { kindOf, hasSemester, gradeEntries } from './weekcal.js';
import { eachDay, addDays, toDayNumber, monthDay as md } from '../src/date.js';

const todayLocal = () => localDate(new Date().toISOString());
const min = (a, b) => (a < b ? a : b);
const max = (a, b) => (a > b ? a : b);

/** 起訖日（含）在學期軸上的位置（百分比） */
export function place(data, from, to = from) {
  const { startDate, endDate } = data.semester;
  const total = toDayNumber(endDate) - toDayNumber(startDate) + 1;
  const a = max(from, startDate);
  const left = ((toDayNumber(a) - toDayNumber(startDate)) / total) * 100;
  const width = ((toDayNumber(min(to, endDate)) - toDayNumber(a) + 1) / total) * 100;
  return { left: Number(left.toFixed(2)), width: Number(Math.max(0, width).toFixed(2)) };
}

/** 月份刻度：學期第一天，之後每個月 1 日 */
export function monthTicks(data) {
  const { startDate, endDate } = data.semester;
  const out = [{ date: startDate, month: Number(startDate.slice(5, 7)) }];
  let [y, m] = [Number(startDate.slice(0, 4)), Number(startDate.slice(5, 7))];
  for (;;) {
    m++;
    if (m > 12) { m = 1; y++; }
    const d = `${y}-${String(m).padStart(2, '0')}-01`;
    if (d > endDate) return out;
    // 開學日離下個月不到 10 天時，只留下個月的字，兩個字才不會疊在一起
    if (out.length === 1 && toDayNumber(d) - toDayNumber(startDate) < 10) out.length = 0;
    out.push({ date: d, month: m });
  }
}

/** 有放假、考試的日子併成區段；範圍裡任何一個年級扣節就算 */
export function calendarSegments(data, classes) {
  const grades = [...new Set(classes.map((c) => gradeOfClass(data, c)))];
  const days = { off: new Set(), exam: new Set() };
  for (const g of grades) {
    for (const e of gradeEntries(data, g)) {
      const kind = kindOf(data, e);
      if (kind !== 'off' && kind !== 'exam') continue;
      for (const d of eachDay(e.date, e.endDate || e.date)) if (d >= data.semester.startDate && d <= data.semester.endDate) days[kind].add(d);
    }
  }
  return Object.entries(days).flatMap(([kind, set]) => mergeIntervals([...set].map((d) => ({ from: d, to: d }))).map((r) => ({ kind, ...r })))
    .sort((a, b) => a.from.localeCompare(b.from));
}

/** 一班缺曠資料的區間與缺口 */
function attendanceRow(data, c, cov, { today, latest }) {
  const { startDate, endDate } = data.semester;
  const ids = new Set(trackedStudents(c).map((s) => s.id));
  const manual = [...(c.absences ?? []).filter((a) => ids.has(a.studentId)), ...rollAbsences(overlayOf(c), ids)].length;
  const ranges = (cov?.ranges ?? []).filter((r) => r.to >= startDate && r.from <= endDate);
  const until = min(today, endDate);
  if (!ranges.length) {
    const gaps = today < startDate ? [] : [{ kind: manual ? 'manual' : 'none', from: startDate, to: until,
      text: manual ? '沒有匯入缺曠檔，只有手動登記' : '沒有缺曠資料', days: schoolDays(data, c).filter((d) => d <= until).length }];
    return { ranges, gaps };
  }
  const gaps = attendanceGapRuns(data, c, ranges, { today, latest }).map((g) => {
    const tail = g.kind === 'stale' || g.kind === 'behind';
    const to = g.kind === 'stale' ? max(g.to, until) : g.to;
    return { kind: g.kind, from: g.from, to, days: g.days, text: tail ? `${md(g.from)} 起未匯入` : `${md(g.from)}～${md(g.to)} 沒有資料` };
  });
  return { ranges, gaps };
}

/**
 * @param {object[]} classes data.classes 裡的班
 * @returns {null | { today: string, calendar: object[], rows: object[] }} 學期起訖還沒填＝null
 */
export function coverageModel(data, classes, { today = todayLocal() } = {}) {
  if (!hasSemester(data) || !classes.length) return null;
  const { startDate, endDate } = data.semester;
  const coverage = attendanceCoverage(data);
  const latest = classes.reduce((m, c) => max(coverage.get(c.id)?.ranges.at(-1)?.to ?? '', m), '');
  const unapplied = unappliedMoveIds(data);
  const rows = classes.map((c) => {
    const versions = [...timetableOf(data, c)].sort((a, b) => a.startDate.localeCompare(b.startDate));
    const changes = versions.map((v, i) => ({ date: v.startDate, label: `v${i + 1}` })).filter((v, i) => i && v.date > startDate && v.date <= endDate);
    const moves = new Map();
    for (const m of autoSupersededOf(data, schoolClassOf(data, c)).moves) {
      if (m.cancelled || unapplied.has(m.id)) continue;
      for (const d of [m.from?.date, m.to?.date]) if (d && d >= startDate && d <= endDate) moves.set(d, moves.get(d) || !!m.pending);
    }
    const noTimetable = versions.length ? uncoveredRuns(schoolDays(data, c), (d) => versions.some((v) => v.startDate <= d && d <= v.endDate)) : null;
    return {
      classId: c.id, name: c.name, versions: versions.length, noTimetable, changes,
      moves: [...moves].sort(([a], [b]) => a.localeCompare(b)).map(([date, pending]) => ({ date, pending })),
      ...attendanceRow(data, c, coverage.get(c.id), { today, latest }),
    };
  });
  return { today: today >= startDate && today <= endDate ? today : '', latest, calendar: calendarSegments(data, classes), rows };
}

/** 缺口多（超過一半的班有缺口）：檢核結果的圖表卡預設開資料覆蓋。只用手動登記是正常用法，不算在內 */
export const manyGaps = (model) => !!model && model.rows.filter((r) => r.gaps.some((g) => g.kind !== 'manual')).length * 2 > model.rows.length;

const names = (rows) => (rows.length > 3 ? `${rows.length} 班` : rows.map((r) => r.name).join('、'));

/** 重點那一句 */
export function coveragePoint(model) {
  const withGaps = model.rows.filter((r) => r.gaps.length);
  if (!withGaps.length) return model.latest ? `目前沒有超過一週的缺口，缺曠紀錄到 ${md(model.latest)}。` : '學期還沒開始，還沒有缺口。';
  const out = [];
  const none = withGaps.filter((r) => r.gaps[0].kind === 'none');
  const manual = withGaps.filter((r) => r.gaps[0].kind === 'manual');
  for (const r of withGaps) for (const g of r.gaps.filter((x) => x.kind === 'head' || x.kind === 'inner')) out.push(`${r.name} ${g.text.replace('沒有資料', '沒有缺曠資料')}`);
  const tails = new Map();
  for (const r of withGaps) for (const g of r.gaps.filter((x) => x.kind === 'stale' || x.kind === 'behind')) tails.set(g.from, [...(tails.get(g.from) ?? []), r]);
  for (const [from, rows] of [...tails].sort(([a], [b]) => a.localeCompare(b))) out.push(`${names(rows)} ${md(from)} 起還沒匯入`);
  if (manual.length) out.push(`${names(manual)}只有手動登記`);
  if (none.length) out.push(`${names(none)}完全沒有缺曠資料`);
  const shown = out.slice(0, 3);
  return `${shown.join('；')}${out.length > shown.length ? `；另有 ${out.length - shown.length} 項` : ''}。`;
}

/** 學生視角多標的不在校期間：轉入前、休學 */
export function awaySegments(data, student) {
  const { startDate, endDate } = data.semester;
  const out = [];
  if (student?.enrolledFrom && student.enrolledFrom > startDate) out.push({ from: startDate, to: min(addDays(student.enrolledFrom, -1), endDate), label: '轉入前', at: student.enrolledFrom, atLabel: '轉入' });
  if (student?.suspendFrom || student?.suspendTo) {
    const from = max(student.suspendFrom || startDate, startDate);
    const to = min(student.suspendTo || endDate, endDate);
    if (from <= to) out.push({ from, to, label: '休學', at: from, atLabel: '休學' });
  }
  return out;
}
