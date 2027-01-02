// 學期最終定案（#328）：比「可出報告」更嚴的一關。任何一項看不出來就當沒過（寧可不定案）。
// 不含校務系統統計對帳與依據核定定版（使用者 2026-12-31 裁示）。
// 調課套不上、行事曆不齊、有曠課但課表沒課、學分差超過一成：平時照算，只有定案擋（使用者 2027-01-01）。
import { compute, marksOf, movesConfirmed, trackedClasses, trackedStudents, gradeEndDateOf } from './model.js';
import { calendarBasis, gradeOfClass } from './dashboard.js';
import { fixedRows } from './fixed.js';
import { isAcked } from './pending.js';
import { currentVerdicts, verdictChanges } from './verdicts.js';
import { addDays, localDay } from '../src/date.js';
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
 * 行事曆上該扣、卻看不到的固定行事（固定行事表，app/fixed.js）：國定假日沒有任何不上課標記、
 * 考試看不出日期。補行事曆、在固定行事表填日期或刪掉那一項就清掉。
 * @param {{ cls, marks }[]} list 檢核的班與它的不上課標記
 */
export function calendarGaps(data, list) {
  const out = [];
  const pending = calendarBasis(data).pending;
  if (pending) out.push(`行事曆還有 ${pending} 筆待確認`);
  const { startDate, endDate } = data.semester;
  if (!startDate || !endDate || !list.length) return out;
  const grades = new Set(list.map((x) => gradeOfClass(data, x.cls)));
  const marked = (d) => list.every((x) => x.marks.some((m) => (m.type ?? m.kind) !== 'makeup' && m.date <= d && d <= (m.endDate ?? m.date)));
  const md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
  for (const r of fixedRows(data)) {
    const it = r.item;
    if (it.user || !['day', 'periods', 'end'].includes(it.deduct) || ['start', 'end'].includes(it.id)) continue;
    if (it.grades && !grades.has(0) && !it.grades.some((g) => grades.has(g))) continue;
    if (r.source === 'miss') out.push(`${it.name}：行事曆看不出日期（到固定行事表填日期，沒有這一項就刪掉）`);
    else if (r.source === 'rule' && it.holiday) {
      const lost = r.dates.filter((d) => d >= startDate && d <= endDate && !marked(d));
      if (lost.length) out.push(`${it.name} ${lost.map(md).join('、')}：行事曆上沒有，目前算照常上課`);
    }
  }
  return out;
}

/** 有曠課（含缺）、那一節實際課表卻沒課（整段沒有課表的日子也算，課表缺漏不暫停判定）：待處理按過「確認」的不算 */
function noClassRows(data, cls, result) {
  return (result?.students ?? []).flatMap((st) => (st.anomalies ?? []).filter((a) => a.code === 'absence_no_class')
    .filter((a) => ['absent', 'missing'].includes(st.absences?.find((x) => x.id === a.absenceId && x.date === a.date && x.period === a.period)?.type))
    .filter((a) => !isAcked(data, { ...a, studentId: st.student.id, classId: cls.id }))
    .map((a) => `${cls.name} ${st.student.seat ?? ''} 號 ${st.student.name ?? ''}：${Number(a.date.slice(5, 7))}/${Number(a.date.slice(8))} 第 ${a.period} 節`));
}

/**
 * @param {{ classes: {name, lastDay, deadline, coveredTo, exportedOn, blocked, held, slips?, noClass?, credits?}[], movesOk, calendarTo, calendarGaps?, unseen, operator }} f
 * @returns {{ code, label, ok, detail: string[] }[]} detail＝缺什麼（哪幾班、差到哪天）
 */
export function finalChecks(f) {
  const md = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8))}` : '沒有資料');
  const out = [];
  const item = (code, label, detail) => out.push({ code, label, ok: !detail.length, detail });
  const each = (bad, text) => f.classes.filter(bad).map(text);
  const none = f.classes.length ? [] : ['還沒有任何班級的名單'];
  // #529：日子還沒到的班每班都一定「沒過」，不逐班列，只寫一行什麼時候之後
  const perClass = (bad, day, text, later) => {
    const early = (c) => Boolean(f.today) && f.today <= c[day];
    const waiting = f.classes.filter((c) => bad(c) && early(c)).map((c) => c[day]).sort();
    return [...each((c) => bad(c) && !early(c), text), ...(waiting.length ? [`${md(waiting.at(-1))} ${later}`] : [])];
  };
  item('coverage', '缺曠涵蓋到最後上課日', [...none, ...perClass((c) => !c.coveredTo || c.coveredTo < c.lastDay, 'lastDay', (c) => `${c.name}：${c.coveredTo ? `缺曠資料到 ${md(c.coveredTo)}` : '還沒有缺曠資料'}，最後上課日是 ${md(c.lastDay)}`, '最後上課日之後才能核對')]);
  item('fresh', '缺曠是在補請假期限之後匯出的', [...none, ...perClass((c) => !c.exportedOn || c.exportedOn <= c.deadline, 'deadline', (c) => `${c.name}：請在 ${md(c.deadline)} 之後重新匯出缺曠檔（${c.exportedOn ? `目前的匯出於 ${md(c.exportedOn)}` : '目前沒有缺曠檔'}）`, '之後才能定案')]);
  item('moves', '調課單確認已全部匯入', f.movesOk ? [] : ['還沒確認調課單都已匯入']);
  const all = (key) => f.classes.flatMap((c) => c[key] ?? []);
  item('slips', '調課單都套得上', all('slips'));
  const end = f.classes.reduce((m, c) => (c.lastDay > m ? c.lastDay : m), '');
  item('calendar', '行事曆齊全、涵蓋到學期末', [...(f.calendarTo && f.calendarTo >= end ? [] : [f.calendarTo ? `行事曆檔案只到 ${md(f.calendarTo)}` : '看不出行事曆涵蓋到哪天，請匯入學期行事曆']), ...(f.calendarGaps ?? [])]);
  item('noclass', '有曠課的節次，課表上都有課', all('noClass'));
  item('credits', '學分和課表節數差不超過一成', all('credits'));
  item('held', '沒有暫停判定的學生', [...each((c) => c.blocked, (c) => `${c.name}：${c.blocked}`), ...each((c) => c.held > 0, (c) => `${c.name}：${c.held} 位學生暫停判定`)]);
  item('seen', '判定改變都看過了', f.unseen ? ['檢核結果還有沒按「知道了」的判定改變'] : []);
  item('operator', '已填定案人姓名', String(f.operator ?? '').trim() ? [] : ['定案人（操作者姓名）還沒填']);
  return out;
}

export const canFinalize = (checks) => checks.every((c) => c.ok);

/** 從存檔資料算出 finalChecks 要的事實 */
export function finalFacts(data, rev = 0, today = localDay()) {
  const wait = waitOf(data.settings);
  const results = trackedClasses(data).filter((c) => trackedStudents(c).length).map((cls) => ({ cls, result: compute(data, cls, rev) }));
  const classes = results.map(({ cls, result }) => {
    const marks = marksOf(data, cls).dayMarks;
    const lastDay = lastClassDay(data.semester.startDate, gradeEndDateOf(data, cls) || data.semester.endDate, marks);
    const blocked = result ? (result.readiness ?? []).find((x) => !x.ok && x.blocking && !x.subjects?.length)?.label ?? result.blocked ?? '' : '學期起訖日還沒設定';
    return {
      cls, marks,
      slips: (result?.moveNotices ?? []).map((n) => `${cls.name}：${n.title.replace(/^請再確認 | 的調課$/g, '')}`),
      noClass: noClassRows(data, cls, result),
      credits: (result?.subjects ?? []).filter((s) => s.totalDoubt).map((s) => `${cls.name} ${s.subject}：${s.totalDoubt}`),   // 改學分或改課表才清得掉
      name: cls.name, lastDay, deadline: waitDeadline(lastDay, wait, marks),
      coveredTo: result?.attendance?.coveredTo ?? '', exportedOn: result?.attendance?.exportedOn ?? '',
      blocked,
      held: (result?.students ?? []).filter((s) => s.pendingVerify || s.subjects.some((x) => x.hold?.length)).length,
    };
  });
  return {
    today,
    classes,
    calendarGaps: calendarGaps(data, classes),
    operator: data.operator ?? '',
    movesOk: movesConfirmed(data, results[0]?.result?.attendance?.stamps),
    calendarTo: calendarBasis(data).covers?.to ?? '',
    unseen: !!verdictChanges(data, currentVerdicts(data, rev)),
  };
}

// ---- 定案與解除：data.finals＝[{ id, at, unlocked?: { at, reason } }]，最後一筆沒解除＝鎖定中

export const finalsOf = (data) => data.finals ?? [];
export const lockedFinal = (data) => { const last = finalsOf(data).at(-1); return last && !last.unlocked ? last : null; };

/** 定案。條件沒全過、沒有定案人丟中文訊息。extra：定案快照的檢查碼等（app/finalsnap.js） */
export function finalize(data, checks, at = new Date().toISOString(), extra = {}) {
  if (lockedFinal(data)) throw new Error('這學期已經定案了。');
  const by = String(data.operator ?? '').trim();
  if (!by) throw new Error('定案前要先填定案人（操作者姓名）。');
  const bad = checks.filter((c) => !c.ok);
  if (!checks.length || bad.length) throw new Error(`還不能最終定案：${bad.map((c) => c.label).join('、')}。`);
  const rec = { id: `f${finalsOf(data).length + 1}`, at, by, rulebook: RULEBOOK_VERSION, ...extra };   // #327
  data.finals = [...finalsOf(data), rec];
  return rec;
}

/** 解除定案，一定要寫原因。by：解除的人 */
export function unfinalize(data, reason, at = new Date().toISOString(), by = String(data.operator ?? '').trim()) {
  const last = lockedFinal(data);
  if (!last) return false;
  if (!String(reason ?? '').trim()) throw new Error('解除定案要寫原因。');
  data.finals = finalsOf(data).map((x) => (x === last ? { ...x, unlocked: { at, reason: String(reason).trim(), ...(by ? { by } : {}) } } : x));
  return true;
}
