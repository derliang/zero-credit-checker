// 原始檔核對（#310）：舊版規則讀的資料不會自己更新，拿原始檔用目前規則重讀一次，和存檔逐項比。只讀不寫。
import { isStaleParser } from '../src/import/rev.js';
import { applyTimetableFiles } from './school.js';
import { previewMoves, applyMovesBatch } from './importbatch.js';

/** 從檔案讀來的版本、調課（手動建立、複製、接回原課表的不算） */
const fileVersions = (sc) => (sc?.timetableVersions ?? []).filter((v) => v.source && !v.resumes);
const fileMoves = (sc) => (sc?.moves ?? []).filter((m) => m.sheetId !== '人工' && m.source && m.from && m.to);

/** 存檔裡舊版規則讀的資料。回傳 [{ kind, classKey?, id, fileName }] */
export function staleImports(data) {
  const out = [];
  for (const [classKey, sc] of Object.entries(data.school?.classes ?? {})) {
    for (const v of fileVersions(sc)) if (isStaleParser('timetable', v)) out.push({ kind: 'timetable', classKey, id: v.id, fileName: v.source });
    for (const m of fileMoves(sc)) if (isStaleParser('moves', m)) out.push({ kind: 'moves', classKey, id: m.id, fileName: m.source });
  }
  for (const imp of data.attendance?.imports ?? []) if (isStaleParser('attendance', imp)) out.push({ kind: 'attendance', id: imp.id, fileName: imp.fileName });
  return out;
}

const stable = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));

/** 兩個課表版本不一樣的格子 */
function cellDiffs(stored, original) {
  const out = [];
  const keys = (x) => Object.keys(x ?? {});
  for (const day of new Set([...keys(stored), ...keys(original)])) {
    for (const period of new Set([...keys(stored?.[day]), ...keys(original?.[day])])) {
      const a = stored?.[day]?.[period] ?? null;
      const b = original?.[day]?.[period] ?? null;
      if (stable(a) !== stable(b)) out.push({ day: Number(day), period, stored: a, original: b });
    }
  }
  return out;
}

/** 一班的版本配對：先找生效日相同的，再找內容相同（使用者改過生效日）的 */
function timetableDiffs(classKey, stored, original) {
  const out = [];
  const left = [...original];
  const rest = [];
  const take = (v, match) => { const i = left.findIndex(match); return i < 0 ? null : left.splice(i, 1)[0]; };
  for (const v of stored) {
    const hit = take(v, (x) => x.startDate === v.startDate && !cellDiffs(v.cells, x.cells).length) ?? take(v, (x) => x.startDate === v.startDate);
    if (!hit) { rest.push(v); continue; }
    const cells = cellDiffs(v.cells, hit.cells);
    if (cells.length) out.push({ kind: 'timetable', type: 'cells', classKey, id: v.id, startDate: v.startDate, fileName: hit.source, cells });
  }
  for (const v of rest) {
    const hit = take(v, (x) => !cellDiffs(v.cells, x.cells).length);
    if (hit) out.push({ kind: 'timetable', type: 'date', classKey, id: v.id, startDate: v.startDate, originalStart: hit.startDate, fileName: hit.source });
    else out.push({ kind: 'timetable', type: 'only-stored', classKey, id: v.id, startDate: v.startDate, fileName: v.source });
  }
  for (const v of left) out.push({ kind: 'timetable', type: 'only-original', classKey, startDate: v.startDate, fileName: v.source, version: v });
  return out;
}

const moveKey = (m) => `${m.subject ?? ''}|${m.from.date}#${m.from.period}|${m.to.date}#${m.to.period}`;
const statusOf = (rows) => (rows.some((m) => !m.pending && !m.cancelled) ? 'applied' : rows.some((m) => m.pending && !m.cancelled) ? 'pending' : 'cancelled');
const byKey = (moves) => moves.reduce((map, m) => map.set(moveKey(m), [...(map.get(moveKey(m)) ?? []), m]), new Map());

/** 同一筆調課（科目、原訂、改訂）在兩邊的狀態 */
function moveDiffs(classKey, stored, original) {
  const a = byKey(stored);
  const b = byKey(original);
  const out = [];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const mine = a.get(key);
    const theirs = b.get(key);
    const m = (mine ?? theirs)[0];
    const row = { kind: 'moves', classKey, subject: m.subject ?? '', from: m.from, to: m.to, fileName: m.source, stored: mine ? statusOf(mine) : null, original: theirs ? statusOf(theirs) : null };
    // 使用者自己按過確認、取消的：列出來讓人知道差異是決定造成的
    const log = mine?.flatMap((x) => x.log ?? []) ?? [];
    if (row.stored !== row.original) out.push({ ...row, ids: (mine ?? []).map((x) => x.id), ...(log.length ? { log } : {}) });
  }
  return out;
}

/** 缺曠工作表逐格比 */
function attendanceDiffs(data, reads) {
  const out = [];
  const stored = data.attendance?.imports ?? [];
  const sheet = (imp) => `${imp.fileName}\u0000${imp.sheetName ?? ''}`;
  const left = new Map(reads.map((r) => [sheet(r.imp), r.imp]));
  for (const imp of stored) {
    const hit = left.get(sheet(imp));
    if (!hit) { out.push({ kind: 'attendance', type: 'only-stored', id: imp.id, fileName: imp.fileName }); continue; }
    left.delete(sheet(imp));
    const cells = [];
    for (let r = 0; r < Math.max(imp.rows.length, hit.rows.length); r++) {
      const a = imp.rows[r] ?? [];
      const b = hit.rows[r] ?? [];
      for (let c = 0; c < Math.max(a.length, b.length); c++) {
        if (String(a[c] ?? '') !== String(b[c] ?? '')) cells.push({ row: r + 1, col: c + 1, stored: a[c] ?? null, original: b[c] ?? null });
      }
    }
    if (cells.length) out.push({ kind: 'attendance', type: 'cells', id: imp.id, fileName: imp.fileName, cells });
  }
  // 原始資料夾裡有、存檔沒有的缺曠檔不列：舊檔被較新的匯出蓋過是正常的
  return out;
}

/**
 * @param {object} data 存檔資料（不會改動）
 * @param {{ tt?: Array<{ tt, from? }>, mv?: Array<object>, att?: Array<{ imp }> }} reads 原始檔用目前規則解析的結果
 * @returns {{ diffs: object[], same: boolean }} same＝有給的那幾類全部和原始檔一致
 */
export function compareOriginals(data, { tt = [], mv = [], att = [] }) {
  const diffs = [];
  const semester = data.semester;
  // 副本上拿掉課表與調課，只用原始檔重匯；使用者刪過的調課、學到的簡稱照舊
  const shadow = structuredClone(data);
  for (const sc of Object.values(shadow.school?.classes ?? {})) sc.moves = [];
  if (tt.length) {
    for (const sc of Object.values(shadow.school?.classes ?? {})) sc.timetableVersions = [];
    applyTimetableFiles(shadow, tt, tt.flatMap((f) => f.tt.classes.map((c) => c.classKey)), { semester });
  }
  if (mv.length) applyMovesBatch(shadow, previewMoves(shadow, mv, [], semester));
  const keys = new Set([...Object.keys(data.school?.classes ?? {}), ...Object.keys(shadow.school?.classes ?? {})]);
  for (const k of keys) {
    const mine = data.school?.classes?.[k];
    const theirs = shadow.school?.classes?.[k];
    if (tt.length) diffs.push(...timetableDiffs(k, fileVersions(mine), fileVersions(theirs)));
    if (mv.length) diffs.push(...moveDiffs(k, fileMoves(mine), fileMoves(theirs)));
  }
  if (att.length) diffs.push(...attendanceDiffs(data, att));
  return { diffs, same: !diffs.length };
}
