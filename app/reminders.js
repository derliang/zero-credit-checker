// 智慧提醒（設計稿 docs/design/mockups/智慧提醒.html；使用者 2027-01-01 定案）：只提醒，不改任何節數與判定，也不算待處理。
// 純資料，畫面在 app/views/reminders.js。
import { officialResult, officialOf } from './ui.js';
import { classView, compute } from './model.js';
import { levelSnapshot } from './importbatch.js';
import { coverageModel } from './coverage.js';
import { gradeOfClass } from './dashboard.js';
import { weekNo, weekMonday } from '../src/weeks.js';
import { addDays, weekdayOf } from '../src/date.js';
import { compareSubjects } from '../src/subject-order.js';
import { Sheet, buildXlsx } from '../src/report/xlsx-writer.js';

export const FLIP_PERIODS = 2;          // 差幾節以內列入複核
export const PEER_DIFF = 4;             // 和同年級中位數差幾節以上
export const PEER_MIN_CLASSES = 3;
export const PATTERN_TOTAL = 8;         // 星期、節次型態至少缺幾節才看
export const PATTERN_DAY_SHARE = 0.5;
export const PATTERN_PERIOD_SHARE = 0.6;
export const PATTERN_SUBJECT_RATIO = 2;
export const PATTERN_SUBJECT_MIN = 6;

/**
 * 再多缺（未達）或少算（已達）幾節，達不達 1/3 就翻過來。
 * @returns {{ reached: boolean, periods: number } | null}
 */
export function flipDistance(numerator, total) {
  if (!(total > 0)) return null;
  const third = Math.ceil(total / 3);
  return numerator >= third ? { reached: true, periods: numerator - third + 1 } : { reached: false, periods: third - numerator };
}

/** 請複核清單：差 FLIP_PERIODS 節以內的學生科目（已達、未達兩邊）。暫停判定、待驗算、沒缺過課的不列 */
export function reviewRows(students, { variant, mode }) {
  const rows = [];
  for (const st of students) {
    if (st.pendingVerify) continue;
    for (const sr of st.subjects) {
      if (sr.hold?.length) continue;
      const r = officialResult(sr, variant, mode);
      const d = flipDistance(r.numerator, r.total);
      if (!d || !r.numerator || d.periods > FLIP_PERIODS) continue;
      rows.push({ st, subject: sr.subject, numerator: r.numerator, total: r.total, level: r.level, ...d });
    }
  }
  return rows.sort((a, b) => a.periods - b.periods || Number(a.reached) - Number(b.reached));
}

/**
 * 一位學生的缺曠型態（只算計入缺課的節次，公假等本來就不計入）。
 * @returns {{ kind: 'weekday'|'period'|'subject', key: string|number, count: number, total: number, rate?: number, others?: number }[]}
 */
export function studentPatterns(st, { variant, mode }) {
  if (st.pendingVerify) return [];
  const counted = (st.absences ?? []).filter((a) => a.status === 'counted' && a.counted?.[mode] && !(variant === 'majorExcluded' && a.majorEvent));
  const out = [];
  const total = counted.length;
  const top = (keyOf) => {
    const n = new Map();
    for (const a of counted) n.set(keyOf(a), (n.get(keyOf(a)) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1])[0];
  };
  if (total >= PATTERN_TOTAL) {
    const [day, days] = top((a) => weekdayOf(a.date));
    if (days / total >= PATTERN_DAY_SHARE) out.push({ kind: 'weekday', key: day, count: days, total });
    const [period, times] = top((a) => String(a.period));
    if (times / total >= PATTERN_PERIOD_SHARE) out.push({ kind: 'period', key: period, count: times, total });
  }
  const rates = st.subjects.filter((sr) => !sr.hold?.length).map((sr) => ({ subject: sr.subject, ...officialResult(sr, variant, mode) }))
    .filter((r) => r.total > 0).map((r) => ({ subject: r.subject, count: r.numerator, total: r.total, rate: r.numerator / r.total }));
  if (rates.length > 1) {
    const sum = rates.reduce((n, r) => n + r.rate, 0);
    for (const r of rates) {
      const others = (sum - r.rate) / (rates.length - 1);
      if (r.count >= PATTERN_SUBJECT_MIN && r.rate >= others * PATTERN_SUBJECT_RATIO) out.push({ kind: 'subject', key: r.subject, count: r.count, total: r.total, rate: r.rate, others });
    }
  }
  return out;
}

const median = (list) => {
  const s = [...list].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/**
 * 同年級、同科名、同學分的應出席節數互比。
 * @param {{ classId: string, className: string, grade: number, subjects: { subject: string, credits: number, total: number }[] }[]} classes
 */
export function peerOutliers(classes) {
  const groups = new Map();
  for (const c of classes) {
    if (!c.grade) continue;
    for (const s of c.subjects) {
      if (s.credits == null || !(s.total > 0)) continue;
      const key = `${c.grade}|${s.subject}|${s.credits}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ classId: c.classId, className: c.className, grade: c.grade, subject: s.subject, credits: s.credits, total: s.total });
    }
  }
  const out = [];
  for (const list of groups.values()) {
    if (list.length < PEER_MIN_CLASSES) continue;
    const mid = median(list.map((x) => x.total));
    for (const x of list) if (Math.abs(x.total - mid) >= PEER_DIFF) out.push({ ...x, median: mid, diff: x.total - mid });
  }
  return out.sort((a, b) => a.grade - b.grade || compareSubjects(a.subject, b.subject) || a.diff - b.diff);
}

/** 某年級各班算出來的節數，交給 peerOutliers。整班暫停判定的不比 */
export function gradePeers(data, rev, grade) {
  const mode = officialOf(data);
  const classes = [];
  for (const c of data.classes) {
    if (gradeOfClass(data, c) !== grade) continue;
    const r = compute(data, classView(data, c), rev);
    if (!r || r.error || r.blocked) continue;
    classes.push({ classId: c.id, className: c.name, grade, subjects: r.subjects.map((s) => ({ subject: s.subject, credits: s.credits, total: s.totals[mode] })) });
  }
  return peerOutliers(classes);
}

/**
 * 缺曠資料缺哪幾週。missing＝沒匯入到的週；blank＝匯入範圍內、別班那週有紀錄而本班整週一筆都沒有。
 * 完全沒有缺曠資料的班不列（「各班資料還缺什麼」已經寫缺缺曠）。
 * @param {{ classId: string, students: { absences: { date: string }[] }[] }[]} parts 各班的計算結果
 * @returns {{ classId: string, name: string, missing: number[], blank: number[] }[]}
 */
export function weekGaps(data, parts, { today } = {}) {
  const ids = new Set(parts.map((p) => p.classId));
  const model = coverageModel(data, data.classes.filter((c) => ids.has(c.id)), today ? { today } : {});
  if (!model || !model.latest) return [];
  const weeksWith = new Map(parts.map((p) => [p.classId, new Set(p.students.flatMap((s) => (s.absences ?? []).map((a) => weekNo(data, a.date))))]));
  const anyWeek = new Set([...weeksWith.values()].flatMap((s) => [...s]));
  const out = [];
  for (const row of model.rows) {
    if (!row.ranges.length) continue;
    const missing = new Set();
    for (const g of row.gaps) for (let w = weekNo(data, g.from); w <= weekNo(data, g.to); w++) missing.add(w);
    const blank = [...anyWeek].filter((w) => {
      if (missing.has(w) || weeksWith.get(row.classId)?.has(w)) return false;
      const monday = weekMonday(data, w);
      const friday = addDays(monday, 4);
      return row.ranges.some((r) => r.from <= monday && r.to >= friday);   // 整週都在匯入範圍裡才算「整週空白」
    }).sort((a, b) => a - b);
    if (missing.size || blank.length) out.push({ classId: row.classId, name: row.name, missing: [...missing].sort((a, b) => a - b), blank });
  }
  return out;
}

const RANK = { safe: 0, remind: 1, near: 2, all: 3 };

/** 兩份判定快照之間等級升降的學生科目 */
export function levelDiff(before, after) {
  const up = [];
  const down = [];
  for (const [key, now] of after) {
    const was = before.get(key);
    if (!was || !(was.level in RANK) || !(now.level in RANK) || was.level === now.level) continue;
    (RANK[now.level] > RANK[was.level] ? up : down).push({ ...now, classId: key.split('|')[0], was, now });
  }
  return { up, down, lost: down.filter((x) => x.was.level === 'all').length, held: [...after.values()].filter((x) => x.held).length };
}

let previewRev = 0;
/** 缺曠檔「套用前」的判定升降：在副本上試套。apply＝把預覽的內容套到副本 */
export function previewLevels(data, rev, variant, apply) {
  const after = { ...data, classes: data.classes.map((c) => ({ ...c })) };
  apply(after);
  previewRev++;
  return levelDiff(levelSnapshot(data, rev, variant), levelSnapshot(after, `reminder-${previewRev}`, variant));
}

/** 複核清單的 Excel（只是給人逐筆核對的清單，不是正式文件） */
export function renderReviewXlsx({ title, sub, rows }) {
  const sh = new Sheet('複核清單');
  [12, 16, 18, 12, 14, 24].forEach((w, i) => sh.width(i + 1, w));
  sh.merge(1, 1, 1, 6, { v: title, s: 'title' });
  sh.merge(2, 1, 2, 6, { v: sub, s: 'sub' });
  sh.row(4, ['班級', '學生', '科目', '判定', '缺課／應出席', '差幾節'], 'th');
  sh.freeze = { row: 5, col: 1 };
  sh.printTitleRows = [4, 4];
  rows.forEach((r, i) => sh.row(5 + i, [r.className, r.name, r.subject, r.reached ? '已達 1/3' : '未達', `${r.numerator}／${r.total}`, flipText(r)], 'td'));
  sh.layout();
  return buildXlsx([sh], { title });
}

export const flipText = (d) => (d.reached ? `少算 ${d.periods} 節就未達` : `再缺 ${d.periods} 節就達 1/3`);
