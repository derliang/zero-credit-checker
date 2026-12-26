// 課表頁的還原（第二輪第 6 條）：記下每一步改到的欄位前後值，還原時寫回前值。只放記憶體，重新載入就清空。
const FIELDS = [['cls', 'dayMarks'], ['cls', 'periodMarks'], ['cls', 'calendarExcluded'], ['cls', 'subjectSettings'], ['school', 'timetableVersions']];
const json = (v) => (v === undefined ? undefined : JSON.stringify(v));

/** cls＝班級資料、school＝這班在全校資料裡的課表 */
export const ttSnapshot = (cls, school) => FIELDS.map(([at, key]) => json((at === 'cls' ? cls : school)[key]));

/** 前後沒有差異回傳 null */
export function ttEntry(label, before, after) {
  const changes = FIELDS.flatMap(([at, key], i) => (before[i] === after[i] ? [] : [{ at, key, before: before[i], after: after[i] }]));
  return changes.length ? { label, changes } : null;
}

/** 寫回前值。這些欄位在那一步之後又被別處改過就不動，回傳 false */
export function ttRevert(entry, cls, school) {
  const target = (at) => (at === 'cls' ? cls : school);
  if (entry.changes.some((c) => json(target(c.at)[c.key]) !== c.after)) return false;
  for (const c of entry.changes) {
    if (c.before === undefined) delete target(c.at)[c.key];
    else target(c.at)[c.key] = JSON.parse(c.before);
  }
  return true;
}
