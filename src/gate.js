// 判定閘門（驗算機制 A、B、D）：有錯誤、第二套算法不一致、或判定前檢查沒過時，
// 受影響的科目「暫停判定」，畫面不顯示達標與否、不出證據報告與預警單。
//
// 範圍（寧可多擋，不可漏擋）：
// - 班級層級的錯誤：有指名科目的（學分無法確定、同節多課衝突）只擋那些科；請假記錄的學生不在名單中不影響任何被檢核的學生；
//   其餘（課表缺漏、調課資料錯誤、行事曆類別錯誤等）對不到單一科目，擋整班。
// - 學生層級的錯誤：能對到當天實際課表的節次，只擋那一科（同節多課衝突擋所有相關科目）；對不到的擋該生全部科目。
// - 第二套算法不一致：總節數不同擋該科全班；學生數字不同擋該生該科；科目清單不同擋整班。
// - 判定前檢查（app 端傳入 classIssues）沒過：有列出 subjects 的只擋那些科，否則擋整班。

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
    if (a.severity !== 'error' || HARMLESS.has(a.code)) continue;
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
  if (crosscheck && !crosscheck.ok) {
    for (const m of crosscheck.mismatches) {
      const r = { kind: 'crosscheck', message: `第二套算法驗算不一致：${m.message}` };
      if (m.kind === 'total') push(bySubject, m.subject, r);
      else if (m.kind === 'student') push(byCell, `${m.studentId}|${m.subject}`, r);
      else everyone.push(r);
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
      const reasons = [...everyone, ...(bySubject.get(sr.subject) ?? []), ...(byStudent.get(st.student.id) ?? []), ...(byCell.get(`${st.student.id}|${sr.subject}`) ?? [])];
      const seen = new Set();
      sr.hold = reasons.filter((r) => (seen.has(r.message) ? false : seen.add(r.message)));
      if (sr.hold.length) n++;
    }
    st.heldSubjects = n;
    held += n;
  }
  result.gate = { held, classReasons: everyone };
  return result.gate;
}

/** 這一科是否暫停判定 */
export const isHeld = (sr) => !!sr?.hold?.length;
