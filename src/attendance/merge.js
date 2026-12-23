// 多份缺曠匯入的合併（路徑 A）：依日期範圍取代（使用者 2026-12-14 裁示）。
//   後匯入的檔案對它包含的每個班，取代「該班在新檔的最早日～最晚日（含端點）」內的舊紀錄；範圍外的舊紀錄保留。
//   範圍內沒出現在新檔的學生，他們範圍內的舊紀錄一樣移除。
// 不改存下來的資料：每次由各份的解析結果推導。對名單由呼叫端給（who），這裡不碰名單。
//
// 使用者匯入時勾了「一併清掉範圍外舊紀錄」：imp.clears[班] 列出額外清掉的日期，和範圍內一樣處理。
// source：{ preview（含 rowDates）, attendance, who: Map<缺曠檔學生鍵, { sid, ownerClass, coverClass }>, imp?: { clears? } }
//   sid：名單上的學生 id（對不到＝null，不匯入）；ownerClass：學生目前在名單上的班（顯示用）；
//   coverClass：這筆紀錄當初匯出檔所屬的班。新檔蓋掉哪一班的日期範圍、舊紀錄會被哪一班的範圍蓋掉，都看 coverClass
//   （轉班生：甲班檔裡的舊紀錄只會被之後的甲班檔取代，不會被乙班檔取代；與匯入先後無關）。

export const inRange = (range, date) => !!range && ((date >= range.from && date <= range.to) || !!range.extra?.has(date));

/** 一份匯入對每班涵蓋的日期範圍（含沒有任何假別的列） */
export function coverRanges(source) {
  const out = new Map();
  for (const { studentKey, date } of source.preview.rowDates) {
    const cls = source.who.get(studentKey)?.coverClass;
    if (!cls) continue;
    const r = out.get(cls);
    if (!r) out.set(cls, { from: date, to: date });
    else {
      if (date < r.from) r.from = date;
      if (date > r.to) r.to = date;
    }
  }
  for (const [cls, r] of out) if (source.imp?.clears?.[cls]?.length) r.extra = new Set(source.imp.clears[cls]);
  return out;
}

export const cellKey = (sid, date, period) => `${sid}|${date}|${period}`;

/**
 * @param {Array} sources 依匯入先後排列
 * @returns {{
 *   records: Map<string, object>,   // cellKey → 生效的紀錄（原紀錄＋sid、sourceIndex）
 *   removed: Array<object>,         // 被取代掉的紀錄（＋sid、classId、sourceIndex、coveredBy）
 *   ranges: Array<Map>,             // 每份的 coverRanges
 * }}
 */
export function mergeSources(sources) {
  const ranges = sources.map(coverRanges);
  const records = new Map();
  const removed = [];
  sources.forEach((src, i) => {
    const mine = src.attendance.students.flatMap((s) => s.records).sort((a, b) => a.row - b.row || a.period - b.period);
    for (const r of mine) {
      const w = src.who.get(r.studentKey);
      if (!w?.sid) continue;
      const coveredBy = [];
      for (let j = i + 1; j < sources.length; j++) if (inRange(ranges[j].get(w.coverClass), r.date)) coveredBy.push(j);
      const rec = { ...r, sid: w.sid, classId: w.ownerClass, coverClass: w.coverClass, sourceIndex: i };
      if (coveredBy.length) { removed.push({ ...rec, coveredBy }); continue; }
      const k = cellKey(w.sid, r.date, r.period);
      const had = records.get(k);
      if (!had || had.sourceIndex < i) records.set(k, rec);   // 同一份裡先出現的列為準
    }
  });
  return { records, removed, ranges };
}
