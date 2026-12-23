// 工作流程導覽（DESIGN.md §1 第 6 條、§3、§4）：六個步驟的完成狀態與一行摘要。純函式，不碰畫面。
import { overlayOf, rollAbsences } from './roll.js';
import { trackedStudents, schoolClassOf } from './model.js';
import { mergedAttendance } from './attendance.js';
import { localDate } from './dashboard.js';

export const STEPS = Object.freeze([
  { key: 'classes', num: 1, label: '班級與學生', route: '#/classes', phase: 'prep' },
  { key: 'timetable', num: 2, label: '課表', route: '#/timetable', phase: 'prep' },
  { key: 'calendar', num: 3, label: '學期與行事曆', route: '#/calendar', phase: 'prep' },
  { key: 'moves', num: 4, label: '調課單', route: '#/moves', phase: 'weekly' },
  { key: 'leave', num: 5, label: '請假與缺曠', route: '#/leave', phase: 'weekly' },
  { key: 'overview', num: 6, label: '檢核結果', route: '#/overview', phase: 'weekly' },
]);

/** 路由名稱 → 第幾步（學生頁、單科明細屬於檢核結果）；不在流程裡的回傳 null */
export function stepOfRoute(name) {
  if (name === 'student' || name === 'subject') return 'overview';
  if (name === 'roll') return 'leave';   // 週課表補登屬於「請假與缺曠」這一步
  return STEPS.some((s) => s.key === name) ? name : null;
}

const md = (iso) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}` : '');

/**
 * 各步驟狀態。
 * state：done 完成、attn 待確認（摘要寫原因）、todo 未開始、blocked 資料不足（只用在檢核結果）
 * @param {object} data 存檔資料
 * @param {{all?:number}|null} [verdicts] 檢核結果的已達科數（目前範圍）；沒有就不寫
 * @returns {{ steps: Array<{key,num,label,route,phase,state,summary}>, prepDone: boolean, prepCount: number, attention: number }}
 */
export function flowStatus(data, verdicts = null) {
  const classes = data.classes ?? [];
  const active = classes.filter((c) => (c.scope ?? 'class') !== 'none');
  const trackedN = active.reduce((n, c) => n + trackedStudents(c).length, 0);
  const emptyPick = active.filter((c) => c.scope === 'students' && !trackedStudents(c).length).length;
  const schoolN = Object.values(data.school?.classes ?? {}).filter((x) => x.timetableVersions?.length).length;
  const noTimetable = active.filter((c) => !schoolClassOf(data, c)?.timetableVersions?.length).length;
  const sem = data.semester ?? {};
  const semOk = !!(sem.startDate && sem.endDate && sem.startDate <= sem.endDate);
  const moves = active.flatMap((c) => schoolClassOf(data, c)?.moves ?? []);
  const pending = moves.filter((m) => m.pending).length;
  const noMoves = !!data.settings?.noMoves;
  const trackedIds = (c) => new Set(trackedStudents(c).map((s) => s.id));
  const absences = active.flatMap((c) => { const ids = trackedIds(c); return (c.absences ?? []).filter((a) => ids.has(a.studentId)); });
  const lastAbs = absences.reduce((m, a) => (a.date > m ? a.date : m), '');
  const rolled = active.reduce((n, c) => n + rollAbsences(overlayOf(c), trackedIds(c)).length, 0);

  const st = {};
  st.classes = trackedN
    ? { state: emptyPick ? 'attn' : 'done', summary: emptyPick ? `${emptyPick} 班還沒挑學生` : `統計 ${trackedN} 位學生` }
    : emptyPick ? { state: 'attn', summary: `${emptyPick} 班還沒挑學生` }
    : { state: 'todo', summary: classes.length ? '還沒有學生名單' : '尚未開始' };
  st.timetable = !schoolN ? { state: 'todo', summary: '尚未開始' }
    : noTimetable ? { state: 'attn', summary: `${noTimetable} 班沒有課表` }
    : { state: 'done', summary: `全校 ${schoolN} 班` };
  st.calendar = semOk ? { state: 'done', summary: `${md(sem.startDate)}～${md(sem.endDate)}` } : { state: 'todo', summary: '尚未開始' };
  st.moves = pending ? { state: 'attn', summary: `${pending} 筆待確認` }
    : moves.length ? { state: 'done', summary: `${moves.length} 筆調課` }
    : noMoves ? { state: 'done', summary: '本學期沒有調課' }
    : { state: 'todo', summary: '尚未開始' };
  const imports = data.attendance?.imports ?? [];
  const { sources, check } = mergedAttendance(data);
  const attBad = !check.ok || sources.some((s) => !s.analysis.verification.ok);
  const lastImp = imports.reduce((m, x) => (String(x.importedAt ?? '') > m ? String(x.importedAt) : m), '');
  st.leave = attBad ? { state: 'attn', summary: '缺曠驗算不一致' }
    : imports.length ? { state: 'done', summary: `缺曠匯入 ${md(localDate(lastImp))}` }
    : absences.length ? { state: 'done', summary: `最新請假 ${md(lastAbs)}` }
    : rolled ? { state: 'done', summary: `週課表補登 ${rolled} 節` } : { state: 'todo', summary: '尚未開始' };
  const missing = !trackedN ? '需要統計對象' : !semOk ? '需要學期日期' : !schoolN ? '需要課表' : '';
  st.overview = missing ? { state: 'blocked', summary: missing }
    : { state: 'done', summary: verdicts ? (verdicts.all ? `已達 ${verdicts.all} 科` : '沒有已達') : '可以檢核' };

  const steps = STEPS.map((s) => ({ ...s, ...st[s.key] }));
  const prep = steps.filter((s) => s.phase === 'prep');
  return {
    steps,
    prepDone: prep.every((s) => s.state !== 'todo'),
    prepCount: prep.filter((s) => s.state !== 'todo').length,
    attention: steps.filter((s) => s.state === 'attn').length,
  };
}

/** 第一次準備模式下，這一步完成了才能按「下一步」（請假與缺曠可以先跳過） */
export function canGoNext(step) {
  if (!step) return false;
  if (step.key === 'leave') return true;
  return step.state === 'done' || step.state === 'attn';
}
