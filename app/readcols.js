// 指定欄位畫面的狀態（#319）：要問哪些欄、什麼時候可以讀、指定完變成什麼讀法。純函式，畫面與測試共用。
import { freeColumns } from '../src/import/clean.js';

/** 這種檔案可以指定的欄；名單沒有日期欄 */
export const columnFields = (kind) => (kind === 'att' ? ['date', 'studentNo', 'seat', 'name', 'cls'] : ['studentNo', 'seat', 'name', 'cls']);

/** 解析器回報的 needColumns → 畫面狀態 */
export function columnsState(kind, fileName, need) {
  const rows = need.sample ?? [];
  const used = Object.values(need.cols);
  const known = Object.fromEntries(columnFields(kind).map((f) => {
    const index = f === 'cls' ? need.cols.classCode ?? need.cols.className : need.cols[f];
    // 已認出的欄照同一個格式取欄名與範例
    const col = index == null ? null : freeColumns(rows, need.headerRow, used.filter((i) => i !== index)).find((c) => c.index === index);
    return [f, col ?? null];
  }));
  return { kind, fileName, headerRow: need.headerRow, free: need.free, known, chosen: {}, keep: {} };
}

/** 這個欄位現在指到哪一欄（內建認得的，或使用者剛指定的）；沒有回傳 null */
export const recognizedColumn = (state, field) => state.known[field] ?? null;

const has = (state, field) => state.known[field] != null || !!state.chosen[field];

/** 必填欄都有了：缺曠要日期、名單要姓名，兩者都要學號或座號 */
export const columnsReady = (state) => has(state, state.kind === 'att' ? 'date' : 'name') && (has(state, 'studentNo') || has(state, 'seat'));

/** 指定完併進這次的讀法（app/rulepicks.js 的 cols） */
export function columnsPicked(state, picks) {
  const cols = { ...picks.cols };
  for (const [field, title] of Object.entries(state.chosen)) if (title) cols[title] = { to: field, keep: state.keep[field] !== false };
  return { ...picks, cols };
}
