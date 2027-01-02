// 工作流程導覽（DESIGN.md §1 第 6 條、§3、§4、§61）：五個步驟的完成狀態與一行摘要；檢核結果就是首頁。純函式，不碰畫面。
import { monthDay as md, localDay } from '../src/date.js';
import { overlayOf, rollAbsences } from './roll.js';
import { creditStats, creditCheck } from './credits.js';
import { trackedStudents, schoolClassOf, pendingMovesOf } from './model.js';
import { mergedAttendance } from './attendance.js';
import { localDate, attendanceCoverage, calendarBasis } from './dashboard.js';
import { fixedRows } from './fixed.js';

export const STEPS = Object.freeze([
  { key: 'classes', num: 1, label: '班級與學生', route: '#/classes', phase: 'prep' },
  { key: 'timetable', num: 2, label: '課表', route: '#/timetable', phase: 'prep' },
  { key: 'calendar', num: 3, label: '學期與行事曆', route: '#/calendar', phase: 'prep' },
  { key: 'moves', num: 4, label: '調課單', route: '#/moves', phase: 'weekly' },
  { key: 'leave', num: 5, label: '請假與缺曠', route: '#/leave', phase: 'weekly' },
]);

/** 五步做完看到的結果（首頁，#505）：不是步驟，但待處理清單仍有一組歸在這裡 */
export const RESULT = Object.freeze({ key: 'overview', num: '⌂', label: '檢核結果', route: '#/home' });

/** 五步都有資料了沒（沒開始的才擋；待確認、缺一部分照樣看得到結果） */
export const stepsReady = (flow) => flow.steps.every((s) => s.state !== 'todo');

/** 路由名稱 → 第幾步（學生頁、單科明細屬於檢核結果）；不在流程裡的回傳 null */
export function stepOfRoute(name) {
  if (name === 'student' || name === 'subject') return 'overview';
  if (name === 'roll') return 'leave';   // 週課表補登屬於「請假與缺曠」這一步
  return name === 'overview' || STEPS.some((s) => s.key === name) ? name : null;
}

const trackedIds = (c) => new Set(trackedStudents(c).map((s) => s.id));

/** 一件待處理屬於哪一步：由 app/issues.js 設定（避免互相 import）；沒設定時依分組 */
let stepOfIssue = (it) => ({ slip: 'moves', crosscheck: 'leave', attendance: 'leave', enroll: 'classes' })[it.group] ?? 'overview';
export function setIssueStep(fn) { stepOfIssue = fn; }

/**
 * 這些班有沒有任何缺曠資料（缺曠檔涵蓋、手動登記、貼上或補登）。
 * 沒有資料不代表沒有缺課：畫面上不能寫成「0 人」「沒有已達」。
 */
export function hasAbsenceData(data, classes) {
  const cov = attendanceCoverage(data);
  return classes.some((c) => {
    if (cov.get(c.id)?.ranges.length) return true;
    const ids = trackedIds(c);
    return (c.absences ?? []).some((a) => ids.has(a.studentId)) || rollAbsences(overlayOf(c), ids).length > 0;
  });
}

/**
 * 各步驟狀態。
 * state：done 完成（沒有阻擋問題才打 ✓）、info 有資料但不代表完成（中性）、attn 待確認、todo 未開始、blocked 資料不足
 * @param {object} data 存檔資料
 * @param {{students?:number, heldSubjects?:number, classHeld?:boolean}|null} [verdicts] 檢核結果（目前範圍）：已達人數、暫停判定科數、是否整班暫停；沒有就不寫
 * @param {{ok: boolean}|null} [final] 能不能出報告（app/issues.js 的 finalStatus）：首頁那一列的摘要和結論卡一致
 * @param {{open: object[]}|null} [issues] 待處理清單（app/issues.js）：第 4、5 步的待確認數字讀這一份，和待處理頁一致
 * @returns {{ steps: Array<{key,num,label,route,phase,state,summary}>, prepDone: boolean, guide: boolean, prepCount: number, attention: number }}
 */
export function flowStatus(data, verdicts = null, issues = null, final = null) {
  const classes = data.classes ?? [];
  const active = classes;
  const trackedN = active.reduce((n, c) => n + trackedStudents(c).length, 0);
  const schoolN = Object.values(data.school?.classes ?? {}).filter((x) => x.timetableVersions?.length).length;
  const noTimetable = active.filter((c) => !schoolClassOf(data, c)?.timetableVersions?.length).length;
  const sem = data.semester ?? {};
  const semOk = !!(sem.startDate && sem.endDate && sem.startDate <= sem.endDate);
  const moves = active.flatMap((c) => schoolClassOf(data, c)?.moves ?? []);
  // 待確認含「舊單只失效一部分」扣下的列（沒有存進資料，要用 pendingMovesOf 取）
  const pending = active.flatMap((c) => pendingMovesOf(data, c)).length;
  const noMoves = !!data.settings?.noMoves;
  const absences = active.flatMap((c) => { const ids = trackedIds(c); return (c.absences ?? []).filter((a) => ids.has(a.studentId)); });
  const today = localDay();
  const lastAbs = absences.reduce((m, a) => (a.date > m && a.date <= today ? a.date : m), '');   // 預排的未來請假不算「登記到」
  const rolled = active.reduce((n, c) => n + rollAbsences(overlayOf(c), trackedIds(c)).length, 0);

  const creditMismatch = active.some((c) => schoolClassOf(data, c)?.timetableVersions?.length && ['over', 'under', 'unfilled'].includes(creditCheck(creditStats(data, c)).state));

  const st = {};
  const noRoster = active.filter((c) => !(c.students ?? []).length);
  const noRosterText = noRoster.length === 1 ? `${noRoster[0].name}名單是空的` : `${noRoster.length} 班名單是空的`;
  st.classes = trackedN ? (noRoster.length ? { state: 'attn', summary: noRosterText } : { state: 'done', summary: `檢核 ${trackedN} 位學生` })
    : { state: 'todo', summary: noRoster.length ? noRosterText : classes.length ? noRosterText : '尚未開始' };
  st.timetable = !schoolN ? { state: 'todo', summary: '尚未開始' }
    : noTimetable ? { state: 'info', summary: `${noTimetable} 班沒有課表` }   // 缺資料不算待處理（2026-12-29）
    : creditMismatch ? { state: 'attn', summary: '學分合計不符' }   // ✓ 只代表完成而且沒有會擋判定的問題
    : { state: 'done', summary: `全校 ${schoolN} 班` };
  const calPending = semOk ? calendarBasis(data).pending : 0;
  // 固定行事缺日期：只算會影響應出席節數的（模擬考不扣節，只在固定行事表提醒）
  const fxMissing = semOk ? fixedRows(data).filter((r) => r.source === 'miss' && r.item.deduct !== 'none').length : 0;
  st.calendar = !semOk ? { state: 'todo', summary: '尚未開始' }
    : calPending ? { state: 'attn', summary: `${calPending} 筆待確認` }
    : fxMissing ? { state: 'attn', summary: `固定行事缺 ${fxMissing} 項日期` }
    : { state: 'done', summary: `${md(sem.startDate)}～${md(sem.endDate)}` };
  st.moves = pending ? { state: 'attn', summary: `${pending} 件待處理` }
    : moves.length ? { state: 'done', summary: `${moves.length} 筆調課` }
    : noMoves ? { state: 'done', summary: '本學期沒有調課' }
    : { state: 'todo', summary: '尚未開始' };
  const imports = data.attendance?.imports ?? [];
  const { sources, check } = mergedAttendance(data);
  const attBad = !check.ok || sources.some((s) => !s.analysis.verification.ok);
  const lastImp = imports.reduce((m, x) => (String(x.importedAt ?? '') > m ? String(x.importedAt) : m), '');
  st.leave = attBad ? { state: 'attn', summary: '缺曠驗算不一致' }
    : imports.length ? { state: 'done', summary: `缺曠匯入 ${md(localDate(lastImp))}` }
    // 只有手動資料：不打 ✓，寫明來源與日期（第三批回饋規則 20）
    : absences.length ? { state: 'info', summary: `缺曠檔未匯入，手動登記到 ${md(lastAbs)}`, detail: `目前是手動登記與補登的資料，登記到 ${md(lastAbs)}` }
    : rolled ? { state: 'info', summary: `缺曠檔未匯入，週課表補登 ${rolled} 節`, detail: `目前是週課表補登的資料，共 ${rolled} 節` } : { state: 'todo', summary: '尚未開始' };
  const missing = !trackedN ? '需要 0 學分檢核對象' : !semOk ? '需要學期日期' : !schoolN ? '需要課表' : '';
  const hasAtt = hasAbsenceData(data, active);
  st.overview = missing ? { state: 'blocked', summary: missing }
    : !hasAtt ? { state: 'info', summary: '尚未匯入缺曠' }
    : verdicts?.classHeld ? { state: 'attn', summary: '整班暫停判定' }
    : verdicts?.heldSubjects ? { state: 'attn', summary: `${verdicts.heldSubjects} 科暫停判定` }
    : { state: 'info', summary: verdicts ? (verdicts.students ? `已達 ${verdicts.students} 人` : '沒有已達') : '可以檢核' };   // 結果類資訊用中性樣式

  // 第 10 項（通案）：步驟狀態反映這一步所有未處理項目，和待處理頁讀同一份清單；有未處理就標「! N」，不打 ✓
  const byStep = new Map();
  for (const it of issues?.open ?? []) { const k = stepOfIssue(it); byStep.set(k, (byStep.get(k) ?? 0) + 1); }
  for (const [k, n] of byStep) {
    if (!st[k] || k === 'overview') continue;
    st[k] = { state: 'attn', summary: `${n} 件待處理` };
  }

  if (final && st.overview.state !== 'blocked' && hasAtt && ['temp', 'none'].includes(final.key) && !issues?.open.length) st.overview = { state: 'info', summary: final.key === 'none' ? '還沒有課表' : '暫定' };
  else if (final && st.overview.state !== 'blocked' && hasAtt) st.overview = final.ok && !byStep.get('overview') ? { state: 'done', summary: '可出報告' } : { state: 'attn', summary: final.ok ? `${byStep.get('overview')} 件待核對` : `${issues.open.length} 件待處理` };

  const steps = STEPS.map((s) => ({ ...s, ...st[s.key], open: byStep.get(s.key) ?? 0 }));
  const prep = steps.filter((s) => s.phase === 'prep');
  const prepDone = prep.every((s) => s.state !== 'todo');
  return {
    steps,
    result: { ...RESULT, ...st.overview, open: byStep.get('overview') ?? 0 },
    prepDone,
    guide: !prepDone || !hasAtt,   // 第一次匯入缺曠前，底部保留「上一步／下一步」列帶著走
    prepCount: prep.filter((s) => s.state !== 'todo').length,
    attention: steps.filter((s) => s.state === 'attn').length,
    open: issues?.open.length ?? 0,
  };
}

/** 第一次準備模式下，這一步完成了才能按「下一步」（請假與缺曠可以先跳過） */
export function canGoNext(step) {
  if (!step) return false;
  if (step.key === 'leave') return true;
  return step.state === 'done' || step.state === 'info' || step.state === 'attn';
}
