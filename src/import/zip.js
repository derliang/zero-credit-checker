// 最小 ZIP 讀取器（docx、xlsx 與匯入用的 .zip 壓縮檔）。無相依套件：解壓縮用瀏覽器與 Node 18+ 內建的 DecompressionStream('deflate-raw')。
// 只支援 stored(0) 與 deflate(8)，不支援加密與 ZIP64（加密的項目在目錄裡標 encrypted，讀取時說明）。
// 檔名：有標 UTF-8（旗標第 11 位）或 Info-ZIP 萬國碼欄位就照用；沒標的先試 UTF-8，不合法再當 Big5（Windows 中文版壓的檔）。

import { crc32 } from '../report/zip.js';

function u16(b, o) { return b[o] | (b[o + 1] << 8); }
function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }

function toBytes(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  throw new TypeError('ZIP 資料必須是 ArrayBuffer 或 Uint8Array');
}

const isRar = (b) => b[0] === 0x52 && b[1] === 0x61 && b[2] === 0x72 && b[3] === 0x21;   // Rar!
const is7z = (b) => b[0] === 0x37 && b[1] === 0x7a && b[2] === 0xbc && b[3] === 0xaf;    // 7z¼¯

const utf8Strict = new TextDecoder('utf-8', { fatal: true });
let big5 = null;
/** 項目名稱的編碼：UTF-8 旗標 → Info-ZIP 萬國碼欄位（0x7075）→ 合法 UTF-8 → Big5 */
export function entryName(raw, flags = 0, extra = new Uint8Array(0)) {
  if (flags & 0x800) return new TextDecoder('utf-8').decode(raw);
  for (let o = 0; o + 4 <= extra.length;) {
    const id = u16(extra, o); const len = u16(extra, o + 2);
    if (id === 0x7075 && len > 5 && extra[o + 4] === 1) return new TextDecoder('utf-8').decode(extra.subarray(o + 9, o + 4 + len));
    o += 4 + len;
  }
  try { return utf8Strict.decode(raw); } catch { /* 不是 UTF-8 */ }
  try { big5 ??= new TextDecoder('big5'); return big5.decode(raw); } catch { return new TextDecoder('utf-8').decode(raw); }
}

/** 解壓縮上限：docx 本體都在數 MB 內；超過視為異常檔案（壓縮炸彈），不解壓 */
export const MAX_ENTRIES = 5000;
export const MAX_ENTRY_BYTES = 100 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 300 * 1024 * 1024;

/** 邊解邊數：超過 limit 就停止讀取並回傳 null，不等全部解完（壓縮炸彈不能先吃光記憶體） */
export async function inflateRaw(bytes, limit = MAX_ENTRY_BYTES) {
  if (typeof DecompressionStream === 'undefined') throw new Error('此瀏覽器不支援 DecompressionStream，無法讀取 docx');
  const chunks = [];
  let size = 0;
  try {
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) { reader.cancel().catch(() => {}); return null; }
      chunks.push(value);
    }
  } catch (cause) {
    throw new Error('檔案內容損毀，無法解壓縮。請重新下載或另存一份再試', { cause });
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/**
 * 讀取 ZIP 目錄。
 * @returns {{ names: string[], read: (name: string) => Promise<Uint8Array|null>, readText: (name: string) => Promise<string|null> }}
 */
export function openZip(data) {
  const b = toBytes(data);
  // 找 End of Central Directory（簽章 0x06054b50），從尾端往前找
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 0xffff); i--) {
    if (u32(b, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error(isRar(b) ? 'RAR 壓縮檔不能直接讀，請先解壓縮，或改存成 .zip' : is7z(b) ? '7z 壓縮檔不能直接讀，請先解壓縮，或改存成 .zip' : '不是有效的 docx/zip 檔（找不到目錄）');
  const count = u16(b, eocd + 10);
  if (count > MAX_ENTRIES) throw new Error(`檔案內容太多（${count} 個項目），不像是一般的文件`);
  let p = u32(b, eocd + 16);
  const entries = new Map();
  let total = 0;
  const dec = new TextDecoder('utf-8');
  for (let i = 0; i < count; i++) {
    if (u32(b, p) !== 0x02014b50) throw new Error('zip 目錄損毀');
    const flags = u16(b, p + 8);
    const method = u16(b, p + 10);
    const crc = u32(b, p + 16);
    const csize = u32(b, p + 20);
    const usize = u32(b, p + 24);
    const nameLen = u16(b, p + 28);
    const extraLen = u16(b, p + 30);
    const commentLen = u16(b, p + 32);
    const localOff = u32(b, p + 42);
    const name = entryName(b.subarray(p + 46, p + 46 + nameLen), flags, b.subarray(p + 46 + nameLen, p + 46 + nameLen + extraLen));
    if (usize > MAX_ENTRY_BYTES) throw new Error(`檔案內的 ${name} 解壓後超過 ${MAX_ENTRY_BYTES / 1048576} MB，不像是一般的文件`);
    total += usize;
    if (total > MAX_TOTAL_BYTES) throw new Error(`檔案解壓後總量超過 ${MAX_TOTAL_BYTES / 1048576} MB，不像是一般的文件`);
    entries.set(name, { method, crc, csize, usize, localOff, encrypted: (flags & 1) === 1 });
    p += 46 + nameLen + extraLen + commentLen;
  }
  async function read(name) {
    const e = entries.get(name);
    if (!e) return null;
    if (e.encrypted) throw new Error(`壓縮檔有設密碼（${name}），請先用密碼解壓縮，再匯入解開的檔案`);
    const lo = e.localOff;
    if (u32(b, lo) !== 0x04034b50) throw new Error(`zip 檔內 ${name} 損毀`);
    const start = lo + 30 + u16(b, lo + 26) + u16(b, lo + 28);
    const raw = b.subarray(start, start + e.csize);
    // deflate 本身沒有檢查碼，損壞的檔可能解得開、內容卻變了：一律比對長度與 CRC-32（#316）
    const checked = (out) => {
      if (out.length !== e.usize || crc32(out) !== e.crc) throw new Error(`檔案內容損毀（${name} 的檢查碼不符），請重新下載或另存一份再試`);
      return out;
    };
    if (e.method === 0) return checked(raw);
    if (e.method === 8) {
      const out = await inflateRaw(raw);
      if (out === null) throw new Error(`檔案內的 ${name} 解壓後超過 ${MAX_ENTRY_BYTES / 1048576} MB，不像是一般的文件`);
      return checked(out);
    }
    throw new Error(`不支援的壓縮方式 ${e.method}（${name}）`);
  }
  return {
    names: [...entries.keys()],
    /** 目錄資訊：{ name, size（解壓後）, encrypted } */
    entries: [...entries].map(([name, e]) => ({ name, size: e.usize, encrypted: e.encrypted })),
    read,
    async readText(name) {
      const r = await read(name);
      return r == null ? null : dec.decode(r);
    },
  };
}
