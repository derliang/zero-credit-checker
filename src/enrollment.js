// 在校期間（使用者 2026-12-26）：學期中轉入、休學、復學的學生，分母與分子都只算在校期間。
// 學生資料上的欄位：enrolledFrom（轉入日）、suspendFrom／suspendTo（休學起訖日，含當天）。都沒填＝全學期。
// 只填 suspendTo＝開學起休學到那一天；只填 suspendFrom＝休學到學期末。
// 第二套算法（crosscheck.js）刻意不引用本檔，自己另外寫一份同樣的規則。
import { isValidDate, addDays } from './date.js';

export const hasEnrollment = (st) => !!(st?.enrolledFrom || st?.suspendFrom || st?.suspendTo);

/** 日期欄位的錯誤說明；沒有問題回傳空字串 */
export function enrollmentError(st) {
  for (const [key, name] of [['enrolledFrom', '轉入日'], ['suspendFrom', '休學起日'], ['suspendTo', '休學迄日']]) {
    if (st?.[key] && !isValidDate(st[key])) return `${name}「${st[key]}」不是正確的日期`;
  }
  if (st?.suspendFrom && st?.suspendTo && st.suspendTo < st.suspendFrom) return '休學迄日早於起日';
  return '';
}

/** 這一天是否在校。日期填錯時當作全學期在校（另由 enrollmentError 擋下判定） */
export function isEnrolled(st, date) {
  if (!hasEnrollment(st) || enrollmentError(st)) return true;
  if (st.enrolledFrom && date < st.enrolledFrom) return false;
  const suspended = (st.suspendFrom || st.suspendTo)
    && (!st.suspendFrom || date >= st.suspendFrom) && (!st.suspendTo || date <= st.suspendTo);
  return !suspended;
}

/**
 * 一科的總節數裡，這位學生不在校期間要拿掉的節數（依週次）。
 * - 逐節算法：不在校期間、在該模式分母內的節次。
 * - 學分×週數：整週不在校就拿掉那一週的全部份額（含沒有實際排課的零星週）；部分在校的週只拿掉不在校期間有上的節次。
 *   週末補課節次在「不扣除」的模式沒有加進總節數，不重複拿掉。
 * @returns {Map<number, number>} 週次 → 拿掉的節數；全學期在校是空的
 */
export function removedByWeek(s, student, mode, { weekOneMonday, semester }) {
  const out = new Map();
  if (!hasEnrollment(student) || enrollmentError(student)) return out;
  const byCredits = s.basis === 'credits';
  const addedOn = !byCredits || (s.added?.[mode] ?? 0) > 0;
  const weeks = new Map();
  const of = (w) => (weeks.get(w) ?? weeks.set(w, { allot: 0, deducted: 0, added: 0, inside: 0, held: 0, outside: 0 }).get(w));
  if (byCredits) for (const w of s.weekAllotment) of(w.week).allot += w.periods;
  for (const x of s.sessions) {
    const r = of(x.week);
    const inside = isEnrolled(student, x.date);
    if (inside) r.inside++;
    if (x.makeup && addedOn) r.added++;
    if (!x.inMode[mode]) { r.deducted++; continue; }
    if (inside) continue;
    r.outside++;
    if (!x.makeup || addedOn) r.held++;
  }
  /** 這一週的上課日（週一到週五、在學期內） */
  const weekdays = (w) => Array.from({ length: 5 }, (_, i) => addDays(weekOneMonday, (w - 1) * 7 + i))
    .filter((d) => d >= semester.startDate && d <= semester.endDate);
  for (const [week, r] of weeks) {
    const days = weekdays(week);
    const away = days.length > 0 && !r.inside && !days.some((d) => isEnrolled(student, d));
    const n = !byCredits ? r.outside : away ? r.allot - r.deducted + r.added : r.held;
    if (n) out.set(week, n);
  }
  return out;
}

/** 「9/1 轉入」「10/1～11/15 休學」：畫面與報表上的在校期間說明；全學期在校回傳空字串 */
export function enrollmentText(student) {
  if (!hasEnrollment(student) || enrollmentError(student)) return '';
  const md = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
  const parts = [];
  if (student.enrolledFrom) parts.push(`${md(student.enrolledFrom)} 轉入`);
  const { suspendFrom: a, suspendTo: b } = student;
  if (a && b) parts.push(`${md(a)}～${md(b)} 休學`);
  else if (a) parts.push(`${md(a)} 起休學`);
  else if (b) parts.push(`休學到 ${md(b)}`);
  return parts.join('、');
}
