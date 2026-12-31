// 班級名稱旁的「（導師○○○）」（使用者 2026-12-30）。只用匯入或使用者填的資料，沒有就不顯示、不猜。
//   1. 班級設定的「導師」欄（課表匯入帶入，或使用者自己填）
//   2. 缺曠匯出檔的「導師」欄：由新到舊找第一份寫到這班的檔（含確認過的班名對應）；那一份寫了不只一位就不顯示
import { analysisOf, classFinder } from './attendance.js';
import { schoolClassOf } from './model.js';

const memo = new WeakMap();
/** 一份缺曠檔裡出現過的（班級寫法, 導師）組合 */
function pairsOf(imp) {
  const analysis = analysisOf(imp);
  let pairs = memo.get(analysis);
  if (!pairs) {
    const seen = new Map();
    for (const { student: s } of analysis.attendance.students) {
      const teacher = String(s.homeroomTeacher ?? '').trim();
      if (teacher) seen.set(JSON.stringify([s.className, s.classCode, teacher]), { className: s.className, classCode: s.classCode, teacher });
    }
    memo.set(analysis, pairs = [...seen.values()]);
  }
  return pairs;
}

export function homeroomOf(data, cls) {
  if (!cls) return '';
  const set = String(cls.homeroomTeacher || schoolClassOf(data, cls)?.homeroomTeacher || '').trim();
  if (set) return set;
  const imports = data.attendance?.imports ?? [];
  for (let i = imports.length - 1; i >= 0; i--) {
    const find = classFinder(data, analysisOf(imports[i]));
    const names = new Set(pairsOf(imports[i]).filter((p) => {
      const hit = find(p);
      return hit.length === 1 && hit[0].id === cls.id;
    }).map((p) => p.teacher));
    if (names.size) return names.size === 1 ? [...names][0] : '';
  }
  return '';
}

/** 接在班級名稱後面的字；沒有導師資料是空字串 */
export function homeroomTag(data, cls) {
  const t = homeroomOf(data, cls);
  return t ? `（導師${t}）` : '';
}
