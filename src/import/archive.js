// 匯入時直接選 .zip：在瀏覽器裡解開，取出裡面（含子資料夾）的 Word／PDF，其他檔列名說明略過。
// 一樣用 zip.js 的上限（項目數、單檔與總量）。同內容的檔（同一個檔放兩個資料夾、同一包選兩次）只算一次。
import { openZip } from './zip.js';
import { importError } from './common.js';

const extOf = (name) => (/\.([^.\\/]+)$/.exec(name)?.[1] ?? '').toLowerCase();
const baseOf = (path) => path.split('/').filter(Boolean).at(-1) ?? path;
/** 壓縮軟體與系統自己加的：不列出 */
const JUNK = /(^|\/)(__MACOSX\/|\._|\.DS_Store$|desktop\.ini$|Thumbs\.db$|~\$)/i;
export const ARCHIVE_EXTS = new Set(['zip', 'rar', '7z']);
export const isArchiveName = (name) => ARCHIVE_EXTS.has(extOf(name));

async function digest(bytes) {
  const h = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/**
 * 解開一個壓縮檔。
 * @param {Uint8Array|ArrayBuffer} data
 * @param {{ name: string, accept?: string[] }} options accept＝要取出的副檔名
 * @returns {Promise<{ files: Array<{ path, name, data: Uint8Array }>, skipped: Array<{ path, reason }> }>}
 *   壓縮檔本身不能讀（RAR、7z、加密、損毀、太大）就丟出白話錯誤
 */
export async function extractArchive(data, { name = '壓縮檔', accept = ['docx', 'pdf'] } = {}) {
  const ext = extOf(name);
  if (ext === 'rar' || ext === '7z') throw new Error(`「${name}」是 ${ext.toUpperCase()} 壓縮檔，不能直接讀。請先解壓縮，或改存成 .zip`);
  let zip;
  try { zip = openZip(data); } catch (err) {
    throw new Error(/找不到目錄|目錄損毀/.test(err.message) ? '壓縮檔損毀或不是真的 .zip，請重新下載或重新壓縮' : err.message, { cause: err });
  }
  const listed = zip.entries.filter((e) => !e.name.endsWith('/') && !JUNK.test(e.name));
  const wanted = listed.filter((e) => accept.includes(extOf(e.name)));
  if (wanted.length && wanted.every((e) => e.encrypted)) throw new Error(`「${name}」有設密碼，請先用密碼解壓縮，再匯入解開的檔案`);
  const files = [];
  const skipped = [];
  for (const e of listed) {
    const inner = extOf(e.name);
    if (!accept.includes(inner)) {
      skipped.push({ path: e.name, reason: ARCHIVE_EXTS.has(inner) ? '壓縮檔裡的壓縮檔，請先解開' : inner === 'doc' ? '舊版 Word 檔（.doc），請另存成 .docx' : '不是 Word 或 PDF' });
      continue;
    }
    if (e.encrypted) { skipped.push({ path: e.name, reason: '這個檔設了密碼' }); continue; }
    if (!e.size) { skipped.push({ path: e.name, reason: '空檔案' }); continue; }
    files.push({ path: e.name, name: baseOf(e.name), data: await zip.read(e.name) });
  }
  return { files, skipped };
}

/**
 * 選檔、拖放、資料夾匯入共用：把清單裡的 .zip 換成裡面的 Word／PDF（路徑接在壓縮檔名後面），
 * 讀不了的壓縮檔與略過的檔放 skipped，內容重複的放 duplicates（一起選的一般檔優先保留，和選檔順序無關）。其他檔照原樣。
 * @param {Array<{ file: File, path?: string }>} list
 * @returns {Promise<{ list: Array<{ file: File, path: string }>, skipped: Array<{ path, reason }>, duplicates: Array<{ path, sameAs }>, archives: number }>}
 */
export async function expandArchives(list, { accept = ['docx', 'pdf'] } = {}) {
  const out = [];
  const skipped = [];
  const duplicates = [];
  let archives = 0;
  for (const { file, path = file.name } of list) {
    if (!isArchiveName(file.name)) { out.push({ file, path, plain: true }); continue; }
    archives++;
    try {
      const got = await extractArchive(new Uint8Array(await file.arrayBuffer()), { name: file.name, accept });
      for (const s of got.skipped) skipped.push({ path: `${path}/${s.path}`, reason: s.reason });
      for (const f of got.files) {
        const inner = new File([f.data], f.name, { lastModified: file.lastModified });
        inner.archive = file.name;   // 同檔名的課表靠它分辨（#485）
        out.push({ file: inner, path: `${path}/${f.path}` });
      }
      if (!got.files.length && !got.skipped.length) skipped.push({ path, reason: '壓縮檔裡沒有檔案' });
      else if (!got.files.length) skipped.push({ path, reason: '壓縮檔裡沒有 Word 或 PDF' });
    } catch (err) {
      skipped.push({ path, reason: importError(err).message.replace(/^「[^」]*」/, '').replace(/^是 /, '') || '讀不了這個壓縮檔' });
    }
  }
  if (!archives) return { list: list.map(({ file, path = file.name }) => ({ file, path })), skipped, duplicates, archives };
  // 同內容只算一次：解出來的檔和一起選的一般檔都比
  const seen = new Map();
  const kept = [];
  // 一般檔之間照舊不比（以前就是一檔一筆）；壓縮檔解出來的才比，先和全部一般檔比，再和前面的壓縮檔比
  const sizes = new Set(out.filter((x) => !x.plain).map((x) => x.file.size));
  const keyOf = async (x) => (sizes.has(x.file.size) ? `${x.file.size}:${await digest(new Uint8Array(await x.file.arrayBuffer()))}` : null);
  for (const x of out.filter((y) => y.plain)) {
    const key = await keyOf(x);
    if (key && !seen.has(key)) seen.set(key, x.path);
  }
  for (const x of out) {
    if (!x.plain) {
      const key = await keyOf(x);
      if (seen.has(key)) { duplicates.push({ path: x.path, sameAs: seen.get(key) }); continue; }
      seen.set(key, x.path);
    }
    kept.push({ file: x.file, path: x.path });
  }
  return { list: kept, skipped, duplicates, archives };
}
