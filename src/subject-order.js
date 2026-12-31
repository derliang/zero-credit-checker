// 科目排序（DESIGN.md §53.1，畫面與報表共用）：單一班先依學分由多到少，同學分照固定順序；
// 跨班的表各班學分不同時只照固定順序。名稱用前綴對應；對不到的歸「其他」，其他依名稱。
const GROUPS = [
  ['國'], ['英'], ['數'], ['物理'], ['化學'], ['生物'], ['地科', '地球科學'], ['歷史'], ['地理'], ['公社', '公民'],
];

export function subjectRank(name) {
  const i = GROUPS.findIndex((keys) => keys.some((k) => String(name).startsWith(k)));
  return i < 0 ? GROUPS.length : i;
}

/** 兩個科目名。creditsOf(name) 給了就先依學分由多到少（沒有學分的排最後）；不給就只照固定順序 */
export function compareSubjects(a, b, creditsOf = null) {
  // 直接丟給 .sort() 時第三個參數不會傳入
  if (creditsOf) {
    const d = (creditsOf(b) ?? -1) - (creditsOf(a) ?? -1);
    if (d) return d;
  }
  return subjectRank(a) - subjectRank(b) || String(a).localeCompare(String(b), 'zh-Hant');
}

/** 兩列 { subject, credits }（引擎的科目結果）：先學分、再固定順序 */
export const compareSubjectRows = (a, b) => (b.credits ?? -1) - (a.credits ?? -1) || compareSubjects(a.subject, b.subject);
