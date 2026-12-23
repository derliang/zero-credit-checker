// 一次匯入多個檔案（調課單、缺曠 .xls）與拖放匯入的判斷。純函式，畫面與測試共用。
// 結果必須和「一個一個依序匯入」完全相同：這裡只負責排順序、合併預覽，實際寫入仍用單檔的函式。
import { importers } from '../src/index.js';
import { importSummary, applyAttendanceImport, matchStudents, fileRanges, staleOutside } from './attendance.js';
import { applyMovesImport } from './school.js';

/** 可以一次選多個檔的種類；課表、行事曆、備份檔一次只能一個 */
export const MULTI_KINDS = new Set(['mv', 'att']);
export const KIND_NAME = { tt: '課表', mv: '調課單', att: '缺曠檔', ics: '行事曆', backup: '備份檔' };

// ---------------------------------------------------------------- 缺曠

/**
 * 缺曠檔的匯入順序：最後日期早的先匯入，後匯入的取代同一段日期（和一週一週匯入相同）。
 * 最後日期相同時，檔案修改時間早的先；再相同依檔名，結果不受選檔順序影響。
 */
export function orderAttendance(reads) {
  const to = (r) => r.analysis.preview.dateRange?.to ?? '';
  return [...reads].sort((a, b) => to(a).localeCompare(to(b)) || (a.modified ?? 0) - (b.modified ?? 0) || String(a.imp.fileName).localeCompare(String(b.imp.fileName)));
}

/**
 * 多個缺曠檔的預覽。每一份都以「前面幾份已經匯入」的狀態計算，數字才會和實際匯入一致；不改動 data。
 * 名單上找不到任何人的檔標 skip，不會匯入。
 * 每份另附 stale：可能是更正檔漏掉的範圍外舊紀錄（staleOutside）；clearStale＝使用者勾了「一併清掉」。
 * @param {Array<{ imp, analysis, modified?: number }>} reads readAttendanceFile 的結果（或上一次的預覽項目）
 */
export function prepareAttendance(data, reads, { clearStale = false } = {}) {
  const sim = { ...data };   // applyAttendanceImport 只會換掉 sim.attendance，不影響原本的資料
  const ordered = orderAttendance(reads).map((r) => { const { clears, ...imp } = r.imp; return { ...r, imp }; });
  const usable = ordered.map((r) => matchStudents(data, r.analysis).size > 0);
  const ranges = ordered.map((r, i) => (usable[i] ? fileRanges(data, r.analysis, r.imp) : new Map()));
  const claimed = new Set();   // 班|日期：兩個檔都和同一份舊匯入重疊時，只算一次
  return ordered.map((r, i) => {
    const stale = !usable[i] ? [] : staleOutside(data, r.analysis, r.imp, ranges.filter((_, j) => j !== i))
      .filter((s) => s.recordDates.some((d) => !claimed.has(`${s.classId}|${d}`)));
    for (const s of stale) for (const d of s.recordDates) claimed.add(`${s.classId}|${d}`);
    const imp = clearStale && stale.length ? { ...r.imp, clears: Object.fromEntries(stale.map((s) => [s.classId, s.dates])) } : r.imp;
    const summary = importSummary(sim, r.analysis, imp);
    const skip = summary.matched ? null : '名單上找不到這個檔案裡的任何人';
    if (!skip) applyAttendanceImport(sim, imp, r.analysis);
    return { ...r, imp, summary, skip, stale };
  });
}

/** 依預覽的順序存入；回傳實際匯入的檔數與取代、移除的筆數（範圍外保留的筆數逐份相加會重複算，不提供） */
export function applyAttendanceBatch(data, items) {
  const n = { files: 0, replaced: 0, removed: 0 };
  for (const it of items) {
    if (it.skip) continue;
    const { records } = applyAttendanceImport(data, it.imp, it.analysis);
    n.files++; n.replaced += records.replaced; n.removed += records.removed;
  }
  return n;
}

// ---------------------------------------------------------------- 調課單

/** 多個調課單檔的預覽合併成一份。key＝第幾個檔＋單號：不同檔案的單號可能相同 */
export function combineMoves(files, failed = []) {
  const many = files.length > 1;
  // 「改訂節次原本有課」是逐檔判斷的；同一批的另一個檔把那節調走了，就不必提醒
  const slot = (r, x) => `${r.classKey}|${x?.date}#${x?.period}`;
  const movedOut = new Set(files.flatMap((f) => f.rows.filter((r) => r.status === 'ok').map((r) => slot(r, r.from))));
  const settle = (r) => (r.targetWarning && movedOut.has(slot(r, r.to)) ? { ...r, targetWarning: null } : r);
  return {
    fileName: many ? `${files.length} 個檔案` : files[0].fileName,
    files, failed, many,
    rows: files.flatMap((f, i) => f.rows.map(settle).map((r) => ({ ...r, key: `${i}|${r.moveId}`, fileName: f.fileName }))),
    unmatched: files.flatMap((f) => f.unmatched.map((u) => ({ ...u, fileName: f.fileName }))),
    warnings: files.flatMap((f) => f.preview.warnings.map((w) => (many ? { ...w, message: `${f.fileName}：${w.message}` } : w))),
  };
}

/** 依序套用每個檔；confirmedKeys、restoreKeys 是預覽裡勾選的 key */
export function applyMovesBatch(data, mv, confirmedKeys = [], restoreKeys = []) {
  const n = { applied: 0, pending: 0, cancelled: 0, cleaned: 0 };
  mv.files.forEach((f, i) => {
    const mine = `${i}|`;
    const idsOf = (keys) => keys.filter((k) => k.startsWith(mine)).map((k) => k.slice(mine.length));
    const one = applyMovesImport(data, f.preview, f.check, { confirmedIds: idsOf(confirmedKeys), restoreIds: idsOf(restoreKeys), fileName: f.fileName });
    for (const [k, v] of Object.entries(one)) n[k] = (n[k] ?? 0) + v;
  });
  return n;
}

// ---------------------------------------------------------------- 拖放

const extOf = (name) => (/\.([^.\\/]+)$/.exec(String(name ?? ''))?.[1] ?? '').toLowerCase();
/** 副檔名 → 種類。選錯的格式（.xlsx、.doc）也對到種類，讓檔案檢查給出「該怎麼改」的訊息 */
const BY_EXT = { xls: 'att', xlsx: 'att', ics: 'ics', json: 'backup', doc: 'mv' };

/** 拖進來的檔案是哪一種；Word 檔看內容分辨課表與調課單。看不出來回傳 null */
export async function kindOfFile(file) {
  const ext = extOf(file.name);
  if (ext !== 'docx' && ext !== 'docm') return BY_EXT[ext] ?? null;
  try { return importers.docxKindOf(await importers.readDocx(await file.arrayBuffer())); } catch { return null; }
}

/**
 * 一次拖進來的檔案能不能匯入。
 * @param {Array<{ name: string, kind: string|null }>} list
 * @returns {{ kind: string }|{ error: string }}
 */
export function planDrop(list) {
  const unknown = list.filter((f) => !f.kind);
  if (unknown.length) return { error: `看不出${unknown.map((f) => `「${f.name}」`).join('、')}是哪一種檔案，沒有匯入。請到對應的步驟按「匯入」按鈕選檔。` };
  const kinds = [...new Set(list.map((f) => f.kind))];
  if (!kinds.length) return { error: '沒有讀到檔案。' };
  if (kinds.length > 1) return { error: `一次只能放同一種檔案，這次有${kinds.map((k) => `${KIND_NAME[k]} ${list.filter((f) => f.kind === k).length} 個`).join('、')}，沒有匯入。請分開放。` };
  if (list.length > 1 && !MULTI_KINDS.has(kinds[0])) return { error: `${KIND_NAME[kinds[0]]}一次只能匯入一個檔案，這次有 ${list.length} 個，沒有匯入。` };
  return { kind: kinds[0] };
}
