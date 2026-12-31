// 判定閘門（驗算機制 A、B、D）：有錯誤、第二套算法不一致、或判定前檢查沒過時，
// 受影響的科目「暫停判定」，畫面不顯示達標與否、不出缺課明細表與預警單。
//
// 範圍（寧可多擋，不可漏擋）：
// - 班級層級的錯誤：有指名科目的（學分無法確定、同節多課衝突）只擋那些科；請假記錄的學生不在名單中不影響任何被檢核的學生；
//   其餘（行事曆類別錯誤等）對不到單一科目，擋整班。
//     課表缺漏例外（2026-12-29）：照算不擋，app 端標「暫定」並擋正式文件（app/model.js 的 docBlock）。
// - 待確認事項（同節多課、調課、行事曆待確認）不直接擋：只有最好與最壞的結論不同才擋（見 src/uncertainty.js）。
// - 學生層級的錯誤：能對到當天實際課表的節次，只擋那一科（同節多課衝突擋所有相關科目）；對不到的擋該生全部科目。
// - 第二套算法不一致（規則 7）：只擋「正式判定的結論兩套不一樣」的學生×科目；結論一樣照常判定、加註。
//   只有應出席節數記錄、沒有逐生數字可比時擋該科全班；科目清單不同擋整班。
// - 判定前檢查（app 端傳入 classIssues）沒過：有列出 subjects 的只擋那些科，否則擋整班。

import { isMoveProblem } from './move-notices.js';

/** 不影響被檢核學生的錯誤 */
const HARMLESS = new Set(['absence_unknown_student']);

function slotSubjects(schedule, date, period) {
  const slot = schedule?.days?.get(date)?.get(String(period).trim());
  if (!slot) return [];
  return [slot.subject, ...(slot.displaced ?? []).map((d) => d.subject)];
}

/**
 * 依錯誤、驗算與判定前檢查，替每位學生的每一科加上 hold（暫停判定的原因）。會直接修改 result。
 * @param {object} result computeClass 的結果
 * @param {{ crosscheck?: object, classIssues?: {message:string}[] }} extra
 * @returns {{ held: number, classReasons: object[] }} held＝暫停判定的學生科目數
 */
export function applyHolds(result, { crosscheck = null, classIssues = [] } = {}) {
  const everyone = [];                 // 擋整班的原因
  const bySubject = new Map();         // 科目 → 原因（全班）
  const byStudent = new Map();         // 學生 → 原因（該生全部科目）
  const byCell = new Map();            // `學生|科目` → 原因
  const push = (map, key, r) => { if (!map.has(key)) map.set(key, []); map.get(key).push(r); };

  for (const a of result.anomalies ?? []) {
    // 調課問題只提示、不擋判定（src/move-notices.js，2026-12-27）
    // 課表缺漏也不擋（2026-12-29）：照算、標「暫定」，由 app 端擋正式文件
    if (a.severity !== 'error' || HARMLESS.has(a.code) || a.code === 'no_timetable_version' || isMoveProblem(a)) continue;
    const r = { kind: 'error', code: a.code, message: a.message };
    const subjects = a.subjects?.length ? a.subjects : a.subject ? [a.subject] : null;
    if (subjects) for (const s of subjects) push(bySubject, s, r);
    else everyone.push(r);
  }
  for (const st of result.students ?? []) {
    const id = st.student.id;
    for (const a of st.anomalies ?? []) {
      if (a.severity !== 'error') continue;
      const r = { kind: 'error', code: a.code, message: a.message };
      const subjects = !['absence_invalid', 'absence_period_unrecognized'].includes(a.code) && a.date && a.period != null ? slotSubjects(result.schedule, a.date, a.period) : null;
      if (subjects == null) push(byStudent, id, r);            // 日期或節次本身有問題：對不到科目
      else for (const s of subjects) push(byCell, `${id}|${s}`, r);
    }
  }
  const agreed = new Map();   // `學生|科目` → 兩套數字不同但結論相同的第一筆
  if (crosscheck && !crosscheck.ok) {
    const official = result.meta?.officialMode;
    const perStudent = new Set(crosscheck.mismatches.filter((m) => m.kind === 'student').map((m) => m.subject));
    for (const m of crosscheck.mismatches) {
      const r = { kind: 'crosscheck', message: `第二套算法驗算不一致：${m.message}` };
      if (m.kind === 'absentTotal') continue;   // 曠課累計不影響 1/3：列在待辦核對，不暫停任何科目
      if (m.kind === 'total') { if (!perStudent.has(m.subject)) push(bySubject, m.subject, r); }
      else if (m.kind === 'student') {
        const key = `${m.studentId}|${m.subject}`;
        const conclusionDiffers = !m.expected || !m.actual || (m.mode === official && m.expected.reached !== m.actual.reached);
        if (conclusionDiffers) push(byCell, key, r);
        else if (!agreed.has(key)) agreed.set(key, m);
      } else everyone.push(r);
    }
  }
  for (const i of classIssues) {
    const r = { kind: 'incomplete', code: i.code, message: `${i.label}：${i.message}` };
    if (i.subjects?.length) for (const s of i.subjects) push(bySubject, s, r);
    else everyone.push(r);
  }

  let held = 0;
  for (const st of result.students ?? []) {
    let n = 0;
    for (const sr of st.subjects) {
      const reasons = [...everyone, ...(bySubject.get(sr.subject) ?? []), ...(byStudent.get(st.student.id) ?? []), ...(byCell.get(`${st.student.id}|${sr.subject}`) ?? []), ...(sr.openRange ? [sr.openRange] : [])];
      const seen = new Set();
      sr.hold = reasons.filter((r) => (seen.has(r.message) ? false : seen.add(r.message)));
      if (sr.hold.length) n++;
      const same = !sr.hold.length && agreed.get(`${st.student.id}|${sr.subject}`);
      if (same) {
        const key = `crosscheck|${sr.subject}`;
        sr.uncertain = [...(sr.uncertain ?? []).filter((i) => i.key !== key), { key, title: `${sr.subject} 兩套算法的節數不同（結論相同）`, detail: same.message, href: '#/todo' }];
      }
    }
    st.heldSubjects = n;
    held += n;
  }
  result.gate = { held, classReasons: everyone };
  return result.gate;
}

/** 這一科是否暫停判定 */
export const isHeld = (sr) => !!sr?.hold?.length;
