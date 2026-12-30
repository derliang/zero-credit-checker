// 缺曠紀錄清單的共用整理（使用者 2026-12-30：所有假別都列出，不計入的淡色）。只供顯示，不送進計算。
//   st.absences＝交給各科計算的紀錄（含手動登記、補登）；st.otherRecords＝缺曠檔裡病假、公假、遲到等只列出的紀錄（#130）。
const order = (a, b) => a.date.localeCompare(b.date) || Number(a.period) - Number(b.period);

/** 一位學生的全部缺曠紀錄，依日期、節次排序。listOnly＝只列出、沒有送進計算的那幾筆 */
export function allRecords(st) {
  return [...(st?.absences ?? []), ...(st?.otherRecords ?? []).map((r) => ({ ...r, listOnly: true }))].sort(order);
}

/** 某一科的全部缺曠紀錄（重複登記的不列，和每週表一致），countsTowardThird＝這次算法有沒有算進缺課 */
export function subjectRecords(st, subject, usedIds) {
  const used = new Set(usedIds);
  return allRecords(st).filter((a) => a.subject === subject && a.status !== 'duplicate')
    .map((a) => ({ ...a, countsTowardThird: used.has(a.id) }));
}

/** 「共 N 筆，其中計入 M 筆」 */
export const countNote = (total, counted) => `共 ${total} 筆，其中計入 ${counted} 筆`;
