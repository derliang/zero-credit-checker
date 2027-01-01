// 檢核結果的圖（DESIGN.md §53.3）：風險熱度（列×科目）、每週已達／預警／提醒人數、節次明細。純函式，畫面與測試共用。
// 判定沿用檢核結果名單那一套：verdictView；缺曠待驗算的學生、暫停判定的科目不算。
import { verdictView, officialResult } from './ui.js';
import { judge } from '../src/engine.js';
import { remindFor } from '../src/constants.js';
import { compareSubjects } from '../src/subject-order.js';
import { weekMonday } from '../src/weeks.js';
import { addDays, weekdayOf } from '../src/date.js';
import { GRADE_NAMES, gradeOfClass } from './dashboard.js';

/**
 * 熱度圖的列：全校（兩個年級以上）＝年級列；年級、自選、只有一個年級＝班級列；單一班＝那一班。
 * @returns {{ key: string, label: string, ids: string[], grade?: number, classId?: string }[]}
 */
export function riskRows(data, { cross, cls, members = [], range = null }) {
  if (!cross) return [{ key: cls.id, label: cls.name, ids: [cls.id] }];
  const grades = [1, 2, 3, 0].map((g) => ({ g, list: members.filter((c) => gradeOfClass(data, c) === g) })).filter((x) => x.list.length);
  if (range?.grade == null && !range?.ids && grades.length > 1) {
    return grades.map(({ g, list }) => ({ key: `g${g}`, label: GRADE_NAMES[g], ids: list.map((c) => c.id), grade: g }));
  }
  return members.map((c) => ({ key: c.id, label: c.name, ids: [c.id], classId: c.id }));
}

/** 熱度格：每列每科的已達、預警學生。只列有人已達或預警的科目，依固定科目順序（單一班先照學分） */
export function riskGrid(rows, students, { variant, mode, fallbackId = '', creditsOf } = {}) {
  const out = rows.map((r) => ({ ...r, cells: new Map() }));
  const byClass = new Map(out.flatMap((r) => r.ids.map((id) => [id, r])));
  const subjects = new Set();
  for (const st of students) {
    const row = st.pendingVerify ? null : byClass.get(st.classId ?? fallbackId);
    if (!row) continue;
    for (const sr of st.subjects) {
      const v = verdictView(sr, variant, mode).cls;
      if (v !== 'all' && v !== 'near') continue;
      subjects.add(sr.subject);
      let cell = row.cells.get(sr.subject);
      if (!cell) row.cells.set(sr.subject, cell = { reached: [], near: [] });
      (v === 'all' ? cell.reached : cell.near).push(st);
    }
  }
  return { rows: out, subjects: [...subjects].sort((a, b) => compareSubjects(a, b, creditsOf)) };
}

const RANK = { all: 'reached', reached: 'reached', near: 'near', remind: 'remind' };

/**
 * 第 1 週到資料最後一週，每週結束時的人數（累計）：已達、預警（不含已達）、只到提醒。
 * 最後一週用目前的判定，和三張數字卡同一個數字。
 * @returns {{ week: number, reached: number, near: number, remind: number }[]}
 */
export function weeklyLevels(data, students, { variant, mode, near, lastWeek }) {
  const remind = remindFor(near);
  const tracks = students.filter((s) => !s.pendingVerify).map((st) => {
    const dateOf = new Map(st.absences.map((a) => [a.id, a.date]));
    return st.subjects.filter((sr) => !sr.hold?.length).map((sr) => {
      const r = officialResult(sr, variant, mode);
      return { total: r.total, dates: r.absenceIds.map((id) => dateOf.get(id)), now: verdictView(sr, variant, mode).cls };
    });
  });
  return Array.from({ length: Math.max(0, lastWeek) }, (_, i) => {
    const week = i + 1;
    const end = addDays(weekMonday(data, week), 6);
    const n = { week, reached: 0, near: 0, remind: 0 };
    for (const subjects of tracks) {
      const levels = new Set(subjects.map((s) => RANK[week === lastWeek ? s.now : judge(s.dates.filter((d) => d <= end).length, s.total, near, remind).level]));
      const top = ['reached', 'near', 'remind'].find((k) => levels.has(k));
      if (top) n[top]++;
    }
    return n;
  });
}

/** 節次熱度點一格：那一節是哪些學生、哪幾天（依節數多到少） */
export function slotDetail(leaves, weekday, period) {
  const by = new Map();
  for (const x of leaves) {
    if (x.period !== period || weekdayOf(x.date) !== weekday) continue;
    const key = `${x.classId}|${x.sid}`;
    if (!by.has(key)) by.set(key, { classId: x.classId, sid: x.sid, dates: [] });
    by.get(key).dates.push(x.date);
  }
  return [...by.values()].map((r) => ({ ...r, dates: r.dates.sort() })).sort((a, b) => b.dates.length - a.dates.length);
}
