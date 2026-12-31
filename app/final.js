// 學期最終定案（#328）：比「可定案」更嚴的一關。任何一項看不出來就當沒過（寧可不定案）。
// 不含校務系統統計對帳與依據核定定版（使用者 2026-12-31 裁示）。
import { compute, marksOf, movesConfirmed, trackedClasses, trackedStudents, gradeEndDateOf } from './model.js';
import { calendarBasis } from './dashboard.js';
import { currentVerdicts, verdictChanges } from './verdicts.js';
import { addDays } from '../src/date.js';
import { RULEBOOK_VERSION } from '../src/rulebook.js';

/** 缺曠定案等待期：預設最後上課日起 7 個上課日（使用者 2026-12-31），各校可改 */
export const DEFAULT_FINAL_WAIT = Object.freeze({ n: 7, unit: 'school' });
export const WAIT_UNITS = Object.freeze({ school: '上課日', day: '日曆天', month: '個月' });

export const waitOf = (settings) => {
  const w = settings?.finalWait;
  return Number.isInteger(w?.n) && w.n >= 0 && w.unit in WAIT_UNITS ? w : DEFAULT_FINAL_WAIT;
};

const weekdayOf = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();

/** 上課日：週一到週五或補課日，扣掉整天的假日與天災停課 */
export function isClassDay(iso, dayMarks = []) {
  const hits = dayMarks.filter((m) => m.date <= iso && iso <= (m.endDate ?? m.date)).map((m) => m.type ?? m.kind);
  if (hits.includes('makeup')) return true;
  if (hits.includes('holiday') || hits.includes('typhoon')) return false;
  const day = weekdayOf(iso);
  return day !== 0 && day !== 6;
}

/** 學期（或該年級）結束日往前找最後一個上課日 */
export function lastClassDay(start, end, dayMarks = []) {
  for (let d = end; d && d >= start; d = addDays(d, -1)) if (isClassDay(d, dayMarks)) return d;
  return end;
}

/** 等待期最後一天；匯出日要晚於這一天 */
export function waitDeadline(lastDay, wait, dayMarks = []) {
  if (wait.unit === 'day') return addDays(lastDay, wait.n);
  if (wait.unit === 'month') {
    const [y, m, d] = lastDay.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1 + wait.n, 1));
    const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
    t.setUTCDate(Math.min(d, last));
    return t.toISOString().slice(0, 10);
  }
  let d = lastDay;
  // 上限擋住「之後整年都標假日」的資料，不讓迴圈跑不完
  for (let left = wait.n, i = 0; left > 0 && i < 1000; i++) {
    d = addDays(d, 1);
    if (isClassDay(d, dayMarks)) left--;
  }
  return d;
}

/**
 * @param {{ classes: {name, lastDay, deadline, coveredTo, exportedOn, blocked, held}[], movesOk, calendarTo, unseen }} f
 * @returns {{ code, label, ok, detail: string[] }[]} detail＝缺什麼（哪幾班、差到哪天）
 */
export function finalChecks(f) {
  const md = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8))}` : '沒有資料');
  const out = [];
  const item = (code, label, detail) => out.push({ code, label, ok: !detail.length, detail });
  const each = (bad, text) => f.classes.filter(bad).map(text);
  const none = f.classes.length ? [] : ['還沒有任何班級的名單'];
  item('coverage', '缺曠涵蓋到最後上課日', [...none, ...each((c) => !c.coveredTo || c.coveredTo < c.lastDay, (c) => `${c.name}：${c.coveredTo ? `缺曠資料到 ${md(c.coveredTo)}` : '還沒有缺曠資料'}，最後上課日是 ${md(c.lastDay)}`)]);
  item('fresh', '缺曠是在補請假期限之後匯出的', [...none, ...each((c) => !c.exportedOn || c.exportedOn <= c.deadline, (c) => `${c.name}：${c.exportedOn ? `缺曠檔匯出於 ${md(c.exportedOn)}，要晚於 ${md(c.deadline)}` : `還沒有缺曠檔，要在 ${md(c.deadline)} 之後匯出`}`)]);
  item('moves', '調課單確認已全部匯入', f.movesOk ? [] : ['還沒確認調課單都已匯入']);
  const end = f.classes.reduce((m, c) => (c.lastDay > m ? c.lastDay : m), '');
  item('calendar', '行事曆涵蓋到學期末', f.calendarTo && f.calendarTo >= end ? [] : [f.calendarTo ? `行事曆檔案只到 ${md(f.calendarTo)}` : '看不出行事曆涵蓋到哪天，請匯入學期行事曆']);
  item('held', '沒有暫停判定的學生', [...each((c) => c.blocked, (c) => `${c.name}：${c.blocked}`), ...each((c) => c.held > 0, (c) => `${c.name}：${c.held} 位學生暫停判定`)]);
  item('seen', '判定改變都看過了', f.unseen ? ['檢核結果還有沒按「知道了」的判定改變'] : []);
  return out;
}

export const canFinalize = (checks) => checks.every((c) => c.ok);

/** 從存檔資料算出 finalChecks 要的事實 */
export function finalFacts(data, rev = 0) {
  const wait = waitOf(data.settings);
  const results = trackedClasses(data).filter((c) => trackedStudents(c).length).map((cls) => ({ cls, result: compute(data, cls, rev) }));
  const classes = results.map(({ cls, result }) => {
    const marks = marksOf(data, cls).dayMarks;
    const lastDay = lastClassDay(data.semester.startDate, gradeEndDateOf(data, cls) || data.semester.endDate, marks);
    const blocked = result ? (result.readiness ?? []).find((x) => !x.ok && x.blocking && !x.subjects?.length)?.label ?? result.blocked ?? '' : '學期起訖日還沒設定';
    return {
      name: cls.name, lastDay, deadline: waitDeadline(lastDay, wait, marks),
      coveredTo: result?.attendance?.coveredTo ?? '', exportedOn: result?.attendance?.exportedOn ?? '',
      blocked,
      held: (result?.students ?? []).filter((s) => s.pendingVerify || s.subjects.some((x) => x.hold?.length)).length,
    };
  });
  return {
    classes,
    movesOk: movesConfirmed(data, results[0]?.result?.attendance?.stamps),
    calendarTo: calendarBasis(data).covers?.to ?? '',
    unseen: !!verdictChanges(data, currentVerdicts(data, rev)),
  };
}

// ---- 定案與解除：data.finals＝[{ id, at, unlocked?: { at, reason } }]，最後一筆沒解除＝鎖定中

export const finalsOf = (data) => data.finals ?? [];
export const lockedFinal = (data) => { const last = finalsOf(data).at(-1); return last && !last.unlocked ? last : null; };

/** 定案。條件沒全過丟中文訊息 */
export function finalize(data, checks, at = new Date().toISOString()) {
  if (lockedFinal(data)) throw new Error('這學期已經定案了。');
  const bad = checks.filter((c) => !c.ok);
  if (!checks.length || bad.length) throw new Error(`還不能最終定案：${bad.map((c) => c.label).join('、')}。`);
  const rec = { id: `f${finalsOf(data).length + 1}`, at, rulebook: RULEBOOK_VERSION };   // #327
  data.finals = [...finalsOf(data), rec];
  return rec;
}

/** 解除定案，一定要寫原因 */
export function unfinalize(data, reason, at = new Date().toISOString()) {
  const last = lockedFinal(data);
  if (!last) return false;
  if (!String(reason ?? '').trim()) throw new Error('解除定案要寫原因。');
  data.finals = finalsOf(data).map((x) => (x === last ? { ...x, unlocked: { at, reason: String(reason).trim() } } : x));
  return true;
}
