// 最小 ZIP 讀取器（docx 用）。無相依套件：解壓縮用瀏覽器與 Node 18+ 內建的 DecompressionStream('deflate-raw')。
// 只支援 stored(0) 與 deflate(8)，不支援加密與 ZIP64（docx 不需要）。

function u16(b, o) { return b[o] | (b[o + 1] << 8); }
function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }

function toBytes(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  throw new TypeError('ZIP 資料必須是 ArrayBuffer 或 Uint8Array');
}

/** 解壓縮上限：docx 本體都在數 MB 內；超過視為異常檔案（壓縮炸彈），不解壓 */
export const MAX_ENTRIES = 5000;
export const MAX_ENTRY_BYTES = 100 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 300 * 1024 * 1024;

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') throw new Error('此瀏覽器不支援 DecompressionStream，無法讀取 docx');
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch (cause) {
    throw new Error('檔案內容損毀，無法解壓縮。請重新下載或另存一份再試', { cause });
  }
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
  if (eocd < 0) throw new Error('不是有效的 docx/zip 檔（找不到目錄）');
  const count = u16(b, eocd + 10);
  if (count > MAX_ENTRIES) throw new Error(`檔案內容太多（${count} 個項目），不像是一般的 Word 文件`);
  let p = u32(b, eocd + 16);
  const entries = new Map();
  let total = 0;
  const dec = new TextDecoder('utf-8');
  for (let i = 0; i < count; i++) {
    if (u32(b, p) !== 0x02014b50) throw new Error('zip 目錄損毀');
    const method = u16(b, p + 10);
    const csize = u32(b, p + 20);
    const usize = u32(b, p + 24);
    const nameLen = u16(b, p + 28);
    const extraLen = u16(b, p + 30);
    const commentLen = u16(b, p + 32);
    const localOff = u32(b, p + 42);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
    if (usize > MAX_ENTRY_BYTES) throw new Error(`檔案內的 ${name} 解壓後超過 ${MAX_ENTRY_BYTES / 1048576} MB，不像是一般的 Word 文件`);
    total += usize;
    if (total > MAX_TOTAL_BYTES) throw new Error(`檔案解壓後總量超過 ${MAX_TOTAL_BYTES / 1048576} MB，不像是一般的 Word 文件`);
    entries.set(name, { method, csize, usize, localOff });
    p += 46 + nameLen + extraLen + commentLen;
  }
  async function read(name) {
    const e = entries.get(name);
    if (!e) return null;
    const lo = e.localOff;
    if (u32(b, lo) !== 0x04034b50) throw new Error(`zip 檔內 ${name} 損毀`);
    const start = lo + 30 + u16(b, lo + 26) + u16(b, lo + 28);
    const raw = b.subarray(start, start + e.csize);
    if (e.method === 0) return raw;
    if (e.method === 8) {
      const out = await inflateRaw(raw);
      if (out.length > MAX_ENTRY_BYTES) throw new Error(`檔案內的 ${name} 解壓後超過 ${MAX_ENTRY_BYTES / 1048576} MB，不像是一般的 Word 文件`);
      return out;
    }
    throw new Error(`不支援的壓縮方式 ${e.method}（${name}）`);
  }
  return {
    names: [...entries.keys()],
    read,
    async readText(name) {
      const r = await read(name);
      return r == null ? null : dec.decode(r);
    },
  };
}
