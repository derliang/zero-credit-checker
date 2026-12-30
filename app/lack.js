// 資料不足（2026-12-29 第五批第 3 項）：課表、缺曠紀錄、調課單缺了不算待處理，有多少資料做多少檢核；
// 檢核結果與缺曠頁逐班寫缺什麼、影響什麼、去哪匯入。
import { movesConfirmed, movesOf, timetableGaps, timetableOf } from './model.js';
import { hasAbsenceData } from './flow.js';

/**
 * 一班缺哪些資料。順序＝對結果影響大的在前。
 * @returns {{ code: string, short: string, title: string, effect: string, banner: string, href: string, go: string }[]}
 */
export function classLacks(data, cls, result) {
  const real = data.classes.find((c) => c.id === cls.id) ?? cls;
  const out = [];
  const gaps = timetableGaps(result).join('、');
  if (!timetableOf(data, real).length) {
    out.push({ code: 'timetable_none', short: '缺課表', title: '還沒匯入課表', effect: '沒有節數可算，這班不列入人數。', banner: '這一班還沒有課表。缺曠可以先匯入，有課表後才會算到各科。', href: '#/timetable', go: '到課表匯入' });
  } else if (gaps) {
    out.push({ code: 'timetable_partial', short: '暫定', title: `課表缺 ${gaps}`, effect: `缺 ${gaps} 的課表。應出席節數偏少，結果標「暫定」，不能下載缺課明細表、預警單與總表。`, banner: `這一班的課表缺 ${gaps}。那段期間的缺曠算不到科目。`, href: '#/timetable', go: '到課表匯入' });
  }
  if (!hasAbsenceData(data, [real])) {
    out.push({ code: 'absence', short: '缺缺曠', title: '沒有請假或缺曠紀錄', effect: '應出席節數算得出來，缺課不知道，不代表沒有缺課。', banner: '這一班還沒有請假或缺曠紀錄，匯入後才會有檢核結果。', href: '#/leave', go: '到請假與缺曠' });
  }
  if (!data.settings.noMoves && !movesConfirmed(data, result?.attendance?.stamps) && !movesOf(data, real, { withPending: true }).length) {
    out.push({ code: 'moves', short: '缺調課單', title: '沒有任何調課紀錄', effect: '照原課表計算。如果這班本來就沒有調課，不用理會。', banner: '這一班沒有任何調課紀錄，缺曠照原課表對到科目。', href: '#/moves', go: '到調課單' });
  }
  return out;
}

/** 範圍內缺資料的班：[{ cls, items }]。result 是單班或跨班合併的計算結果 */
export function lackingClasses(data, cls, result) {
  const parts = result.classes ?? [{ cls, result }];
  return parts.map((p) => ({ cls: p.cls, items: classLacks(data, p.cls, p.result) })).filter((x) => x.items.length);
}
