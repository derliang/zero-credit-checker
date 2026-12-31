// 整個資料夾匯入：逐檔分辨種類、說明內容或不能匯入的原因，再排成依序預覽的佇列。畫面與測試共用。
import { importers } from '../src/index.js';
import { expandArchives } from '../src/import/archive.js';
import { importError } from '../src/import/common.js';
import { classifyFile } from './importbatch.js';

export const MAX_FOLDER_FILES = 500;
/** 系統與 Office 的暫存檔：不列出 */
const JUNK = /^(~\$|\._|\.DS_Store$|desktop\.ini$|Thumbs\.db$)/i;
const extOf = (name) => (/\.([^.\\/]+)$/.exec(name)?.[1] ?? '').toLowerCase();
const WHY_EXT = {
  doc: '舊版 Word 檔（.doc）。請用 Word「另存新檔」成 .docx',
  json: '資料檔不跟著資料夾匯入，請用「開啟資料檔…」',
};
for (const e of ['jpg', 'jpeg', 'png', 'heic', 'gif', 'bmp', 'webp', 'tif', 'tiff']) WHY_EXT[e] = '圖片。本工具不做文字辨識（OCR）';

/** 這個檔裡有什麼；讀不出可匯入的內容就回傳 { reason } */
async function describe(kind, file, blocks, semester, reading) {
  if (kind === 'tt') {
    const tt = importers.parseTimetableBlocks(blocks, { semester, fileName: file.name });
    if (tt.classes.length) return { detail: `高中部 ${tt.classes.length} 班的課表` };
    if (tt.skipped.some((s) => s.teacher)) return { reason: '教師個人課表（格子寫的是班級，不是任課老師），不是班級課表' };
    return { reason: '裡面沒有高中部的班級課表' };
  }
  if (kind === 'mv') {
    const mv = importers.parseMovesBlocks(blocks, { semester, classNames: [] });
    const n = mv.stats.moves;
    const sub = mv.stats.substitutes;
    if (!n && !sub) return { reason: mv.skipped.some((s) => s.reason === '非調課單格式，已略過') ? '非調課單格式，已略過' : '裡面沒有高中部的調課（可能只有國中部）' };
    return { detail: `${n} 筆調課${sub ? `、${sub} 筆代課（不影響課表）` : ''}` };
  }
  if (kind === 'ics') {
    const cal = importers.importCalendar(await file.text(), { fallbackSemester: semester });
    return cal.stats.events ? { detail: `${cal.stats.events} 個行事曆事件` } : { reason: '行事曆裡沒有事件' };
  }
  if (kind === 'roster') {
    const r = blocks ? importers.parseRosterBlocks(blocks, reading) : await importers.parseRosterFile(await file.arrayBuffer(), reading);
    if (!r.classes.length && !r.problems.length && r.unread.length) return { detail: '名單（有欄名認不出來，預覽時指定）' };
    return { detail: `名單 ${r.classes.length} 班 ${r.classes.reduce((n, c) => n + c.students.length, 0)} 人${r.problems.length ? `，另有 ${r.problems.length} 列無法辨識` : ''}` };
  }
  return { detail: '學校系統的缺曠紀錄' };
}

/** 一個檔 → { path, file, kind, detail } 或 { path, file, kind: null, reason } */
export async function scanFile({ file, path }, { semester, reading } = {}) {
  const no = (reason) => ({ path, file, kind: null, reason });
  const ext = extOf(file.name);
  if (WHY_EXT[ext]) return no(WHY_EXT[ext]);
  if (!file.size) return no('空檔案');
  try {
    const found = await classifyFile(file, reading);
    if (!found.kind) return no(found.reason ?? '看不出是哪一種檔案');
    const bad = await importers.checkFile(found.kind, file);
    if (bad) return no(bad);
    const info = await describe(found.kind, file, found.blocks, semester, reading);
    return info.reason ? no(info.reason) : { path, file, kind: found.kind, detail: info.detail };
  } catch (err) {
    console.error(err);
    return no(`無法讀取：${importError(err).message}`);
  }
}

/**
 * 掃一個資料夾。
 * @param {Array<{ file: File, path: string }>} list
 * @param {(done: number, total: number, path: string) => Promise<void>} [options.onProgress] 讀每個檔之前呼叫
 * @returns {Promise<{ name: string, items: Array<{ id, path, file, kind, detail?, reason? }> }>}
 */
export async function scanFolder(list, { onProgress, ...options } = {}) {
  // 資料夾裡的 .zip 解開來一起分辨；略過與重複的檔照樣列出原因
  const ex = await expandArchives(list);
  const asItem = (path, reason) => ({ path, reason, file: new File([], path.split('/').at(-1)) });
  list = [...ex.list, ...ex.skipped.map((s) => asItem(s.path, s.reason)), ...ex.duplicates.map((d) => asItem(d.path, `和「${d.sameAs}」內容相同，只算一次`))];
  const files = list.filter((x) => !JUNK.test(x.file.name)).sort((a, b) => a.path.localeCompare(b.path, 'zh-Hant', { numeric: true }));
  const tops = new Set(files.map((x) => (x.path.includes('/') ? x.path.split('/')[0] : '')));
  const name = tops.size === 1 && [...tops][0] ? [...tops][0] : `${files.length} 個檔案`;
  const items = [];
  for (const x of files.slice(0, MAX_FOLDER_FILES)) {
    await onProgress?.(items.length + 1, Math.min(files.length, MAX_FOLDER_FILES), x.path);
    // 壓縮檔裡略過的檔、重複的檔：expandArchives 已寫好原因
    items.push({ ...(x.reason ? { path: x.path, file: x.file, kind: null, reason: x.reason } : await scanFile(x, options)), id: String(items.length) });
  }
  for (const x of files.slice(MAX_FOLDER_FILES)) items.push({ ...x, id: String(items.length), kind: null, reason: `一次最多讀 ${MAX_FOLDER_FILES} 個檔，請分資料夾匯入` });
  return { name, items };
}

/** 預設勾選：認得的全勾；行事曆有好幾份時只勾最新修改的一份（舊的會蓋掉新的） */
export function defaultFolderChoice(items) {
  const ics = items.filter((i) => i.kind === 'ics');
  const newest = ics.reduce((a, b) => (!a || (b.file.lastModified ?? 0) >= (a.file.lastModified ?? 0) ? b : a), null);
  return items.filter((i) => i.kind && (i.kind !== 'ics' || i === newest)).map((i) => i.id);
}

/**
 * 勾選的檔排成佇列：行事曆、名單一個檔一步；課表、調課單、缺曠檔各併成一步。
 * @returns {{ kind, files, next }|null}
 */
export function folderQueue(items) {
  const of = (kind) => items.filter((i) => i.kind === kind).map((i) => i.file);
  const steps = [];
  if (of('tt').length) steps.push({ kind: 'tt', files: of('tt') });
  for (const kind of ['ics', 'roster']) for (const file of of(kind)) steps.push({ kind, files: [file] });
  for (const kind of ['mv', 'att']) if (of(kind).length) steps.push({ kind, files: of(kind) });
  return steps.reduceRight((next, step) => ({ ...step, next }), null);
}

/** 拖進來的資料夾 → 檔案清單（瀏覽器的 FileSystemEntry；readEntries 一次只給一批，要讀到空為止） */
export async function filesFromEntries(entries) {
  const out = [];
  const walk = async (entry, path) => {
    if (out.length > MAX_FOLDER_FILES * 2) return;
    if (entry.isFile) {
      out.push({ file: await new Promise((ok, fail) => entry.file(ok, fail)), path });
      return;
    }
    const reader = entry.createReader();
    for (;;) {
      const batch = await new Promise((ok, fail) => reader.readEntries(ok, fail));
      if (!batch.length) break;
      for (const child of batch) await walk(child, `${path}/${child.name}`);
    }
  };
  for (const entry of entries) await walk(entry, entry.name);
  return out;
}
