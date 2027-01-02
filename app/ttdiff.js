// 匯入新版課表前，列出和前一版不同的格子、以及生效日之後落在這些格子上的調課（Issue #255）。
// 只讀資料、不改資料；畫面在匯入預覽。
import { planTimetableImport, applyTimetableImport, orderTimetableFiles } from './school.js';
import { autoSupersededOf, marksOf } from './model.js';
import { periodKey, periodOrder } from '../src/schedule.js';
import { addDaysIso } from '../src/import/common.js';
import { weekdayOf, weekIndex, mondayOf, isValidDate } from '../src/date.js';

const entry = (e) => {
  const subject = String(e?.subject ?? '').trim();
  return subject ? { subject, teacher: String(e.teacher ?? '').trim() } : null;
};

const isParity = (cell) => !!cell && (cell.odd !== undefined || cell.even !== undefined);

/** 一格的內容：平常課＝{ subject, teacher }；單雙週＝{ odd, even }；沒課＝null */
function normalize(cell) {
  if (!isParity(cell)) return entry(cell);
  const odd = entry(cell.odd);
  const even = entry(cell.even);
  return odd || even ? { odd, even } : null;
}

/** 某一週（odd／even）實際上的課 */
const onWeek = (value, parity) => (isParity(value) ? value[parity] : value);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const subjects = (value) => (isParity(value) ? [value.odd?.subject ?? null, value.even?.subject ?? null] : value?.subject ?? null);

/**
 * 兩份課表格子的差異，依星期、節次排序。
 * unread：新檔的這一格沒讀到（readIssues），不能當成「改成沒課」。
 * 整列看不出節次（timetable_row_unread）沒有節次可比：新檔整天都沒有那一節時，也算沒讀到。
 * @returns {Array<{ weekday: number, period: string, before: object|null, after: object|null, teacherOnly: boolean, unread: boolean }>}
 */
export function diffCells(before = {}, after = {}, readIssues = []) {
  const out = [];
  const rowLost = readIssues.some((i) => i.code === 'timetable_row_unread');
  const readPeriods = new Set(Object.values(after).flatMap((day) => Object.keys(day ?? {}).filter((p) => normalize(day[p])).map(periodKey)));
  const weekdays = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const wd of weekdays) {
    const periods = new Set([...Object.keys(before[wd] ?? {}), ...Object.keys(after[wd] ?? {})]);
    for (const period of periods) {
      const a = normalize(before[wd]?.[period]);
      const b = normalize(after[wd]?.[period]);
      if (same(a, b)) continue;
      const weekday = Number(wd);
      const unread = (rowLost && !readPeriods.has(periodKey(period))) || readIssues.some((i) => i.period != null
        && periodKey(i.period) === periodKey(period) && (i.weekday == null || i.weekday === weekday));
      out.push({ weekday, period, before: a, after: b, teacherOnly: !!a && !!b && same(subjects(a), subjects(b)), unread });
    }
  }
  return out.sort((x, y) => x.weekday - y.weekday || periodOrder(x.period) - periodOrder(y.period));
}

/** 生效期間 [at, until) 內、原訂或改訂落在改動格子上的調課（取消的不列） */
function movesOn(data, classKey, changes, at, until) {
  const sc = data.school?.classes?.[classKey];
  if (!sc?.moves?.length || !changes.length) return [];
  const cls = data.classes.find((c) => c.classKey === classKey);
  const dayMarks = cls ? marksOf(data, cls).dayMarks : data.school.calendar?.dayMarks ?? [];
  const follow = new Map(dayMarks.filter((m) => m.type === 'makeup').map((m) => [m.date, Number(m.followWeekday)]));
  const { startDate, endDate, weekOneMonday } = data.semester;
  const monday = weekOneMonday ?? (startDate ? mondayOf(startDate) : null);
  const changed = (slot) => {
    if (!isValidDate(slot?.date ?? '') || slot.period == null) return false;
    if (slot.date < at || (until && slot.date >= until) || (endDate && slot.date > endDate)) return false;
    const weekday = follow.get(slot.date) ?? weekdayOf(slot.date);
    const c = changes.find((x) => x.weekday === weekday && periodKey(x.period) === periodKey(slot.period));
    if (!c) return false;
    // 單雙週的格子：只看那一週實際上的課有沒有變；不知道是單週還是雙週就照列
    if (!monday) return true;
    const parity = weekIndex(slot.date, monday) % 2 === 0 ? 'even' : 'odd';
    return !same(onWeek(c.before, parity), onWeek(c.after, parity));
  };
  return autoSupersededOf(data, sc).moves
    .filter((m) => !m.cancelled && (m.slip !== 'cancel' || m.slipOff))
    .map((move) => ({ move, sides: ['from', 'to'].filter((side) => changed(move[side])) }))
    .filter((x) => x.sides.length)
    .sort((x, y) => String(x.move[x.sides[0]].date).localeCompare(String(y.move[y.sides[0]].date))
      || periodOrder(x.move[x.sides[0]].period) - periodOrder(y.move[y.sides[0]].period));
}

/**
 * 一份課表匯入後，各班和前一版的差異。只列會新增版本、而且前面有版本可比的班
 * （已經匯入過、第一份課表、要先填日期的班不列）。changes 是空的＝內容和前一版相同。
 * from 與 semester 和 planTimetableImport 一樣。
 * @returns {Array<{ classKey: string, className: string, at: string, until: string|null, prevId: string, changes: object[], moves: object[] }>}
 */
export function diffTimetableImport(data, tt, semester = null, from = '', twin = null) {
  const opening = semester?.startDate || '';
  const out = [];
  for (const p of planTimetableImport(data, tt, semester, from, twin)) {
    if (p.status !== 'new' && p.status !== 'conflict') continue;
    const { classKey, className } = p.tc;
    const moved = new Map(p.moved.map((m) => [m.id, m.to]));
    const stored = (data.school?.classes?.[classKey]?.timetableVersions ?? [])
      .map((v) => ({ v, start: moved.get(v.id) ?? (v.startDate || opening) }))
      .sort((a, b) => a.start.localeCompare(b.start));
    // 同一天已有版本：和要被取代的那一版比；否則和生效日當下正在用的那一版比
    const prev = p.old[0] ?? stored.filter((x) => x.start <= p.at).at(-1)?.v;
    if (!prev) continue;
    let until = stored.find((x) => x.start > p.at)?.start ?? null;
    // 補充課表寫明的結束日之後接回原課表：之後的調課不受這份影響
    const end = !p.usedFrom && p.tc.version.endsAtSemesterEnd === false ? p.tc.version.endDate : '';
    if (end && (!until || addDaysIso(end, 1) < until)) until = addDaysIso(end, 1);
    const changes = diffCells(prev.cells, p.tc.version.cells, p.tc.version.readIssues);
    out.push({ classKey, className, at: p.at, until, prevId: prev.id, changes, moves: movesOn(data, classKey, changes, p.at, until) });
  }
  return out;
}

/** 多份課表：依套用順序一份一份比（後面的和前面套完的比），回傳每份（照原順序）的差異 */
export function diffTimetableFiles(data, files, chosenKeys, options = {}) {
  const semester = options.semester ?? null;
  const copy = structuredClone(data);
  const out = [];
  for (const f of orderTimetableFiles(files, semester)) {
    out[f.i] = diffTimetableImport(copy, f.tt, semester, f.from, f.twin);
    applyTimetableImport(copy, f.tt, chosenKeys, { ...options, from: f.from, twin: f.twin });
  }
  return out;
}

/**
 * 套用這批課表之後另外會發生的事（在副本上試套，不改資料）：
 * resumes＝補充課表到期後接回哪一版（同樣期間的班併在一起）；released＝解除待確認的調課。
 */
export function timetableAftermath(data, files, chosenKeys, options = {}) {
  const semester = options.semester ?? null;
  const copy = structuredClone(data);
  for (const f of orderTimetableFiles(files, semester)) applyTimetableImport(copy, f.tt, chosenKeys, { ...options, from: f.from, twin: f.twin });
  const released = [];
  const groups = new Map();
  for (const [key, sc] of Object.entries(copy.school?.classes ?? {})) {
    const old = data.school?.classes?.[key];
    const pending = new Set((old?.moves ?? []).filter((m) => m.pending).map((m) => m.id));
    for (const m of sc.moves ?? []) if (pending.has(m.id) && !m.pending) released.push({ className: sc.className, subject: m.subject ?? '', date: m.from?.date ?? '' });
    const span = (v) => `${v.startDate}~${v.endDate}`;
    const had = new Set((old?.timetableVersions ?? []).filter((v) => v.resumes).map(span));
    for (const seg of (sc.timetableVersions ?? []).filter((v) => v.resumes && !had.has(span(v)))) {
      const temp = sc.timetableVersions.find((v) => `${v.id}~back` === seg.id);
      const base = sc.timetableVersions.find((v) => v.id === seg.resumes);
      if (!temp || !base) continue;
      const g = { from: temp.startDate, to: temp.endDate, back: seg.startDate, base: base.startDate, classNames: [] };
      const at = `${g.from}|${g.to}|${g.back}|${g.base}`;
      (groups.get(at) ?? groups.set(at, g).get(at)).classNames.push(sc.className);
    }
  }
  return { resumes: [...groups.values()], released };
}
