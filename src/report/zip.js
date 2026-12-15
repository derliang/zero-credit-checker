// 最小 ZIP 寫出器：瀏覽器與 Node 皆可用，無相依套件。
// 預設以 DEFLATE 壓縮（壓縮後沒有變小的檔案改用 STORE 原樣存放，例如已壓縮過的 .docx）。

import { deflateRaw, inflateRaw } from './deflate.js';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const enc = new TextEncoder();

/**
 * @param {{ name: string, data: string | Uint8Array }[]} files
 * @param {Date} [date] 檔案時間（固定時間可讓輸出可重現）。ZIP 的 DOS 時間沒有時區，一律寫台灣時間（固定 UTC+8，
 *   不看執行環境的時區）；預設為台灣時間 2026-01-01 00:00。
 * @param {{ compress?: boolean }} [opts] compress 預設 true
 * @returns {Uint8Array}
 */
export function createZip(files, date = new Date(Date.UTC(2025, 11, 31, 16)), opts = {}) {
  const compress = opts.compress ?? true;
  const tw = new Date(date.getTime() + 8 * 3600 * 1000); // 以 getUTC* 讀出的就是台灣時間
  const dosTime = ((tw.getUTCHours() << 11) | (tw.getUTCMinutes() << 5) | (tw.getUTCSeconds() >> 1)) & 0xffff;
  const dosDate = (((tw.getUTCFullYear() - 1980) << 9) | ((tw.getUTCMonth() + 1) << 5) | tw.getUTCDate()) & 0xffff;
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const raw = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(raw);
    const packed = compress && raw.length > 64 ? deflateRaw(raw) : null;
    const method = packed && packed.length < raw.length ? 8 : 0;
    const data = method === 8 ? packed : raw;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint16(4, 20, true);
    lh.setUint16(6, 0x0800, true); // UTF-8 檔名
    lh.setUint16(8, method, true); // 0＝STORE，8＝DEFLATE
    lh.setUint16(10, dosTime, true);
    lh.setUint16(12, dosDate, true);
    lh.setUint32(14, crc, true);
    lh.setUint32(18, data.length, true);
    lh.setUint32(22, raw.length, true);
    lh.setUint16(26, name.length, true);
    lh.setUint16(28, 0, true);
    locals.push(new Uint8Array(lh.buffer), name, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true);
    ch.setUint16(4, 20, true);
    ch.setUint16(6, 20, true);
    ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, method, true);
    ch.setUint16(12, dosTime, true);
    ch.setUint16(14, dosDate, true);
    ch.setUint32(16, crc, true);
    ch.setUint32(20, data.length, true);
    ch.setUint32(24, raw.length, true);
    ch.setUint16(28, name.length, true);
    ch.setUint32(42, offset, true);
    centrals.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = centrals.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const parts = [...locals, ...centrals, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((a, b) => a + b.length, 0));
  let p = 0;
  for (const part of parts) { out.set(part, p); p += part.length; }
  return out;
}

/** 讀回 ZIP（STORE 或 DEFLATE；測試與核對用） */
export function readZip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder();
  const files = new Map();
  let p = 0;
  while (p + 4 <= bytes.length && dv.getUint32(p, true) === 0x04034b50) {
    const method = dv.getUint16(p + 8, true);
    const crc = dv.getUint32(p + 14, true);
    const size = dv.getUint32(p + 18, true);
    const nlen = dv.getUint16(p + 26, true);
    const xlen = dv.getUint16(p + 28, true);
    const name = dec.decode(bytes.subarray(p + 30, p + 30 + nlen));
    const stored = bytes.subarray(p + 30 + nlen + xlen, p + 30 + nlen + xlen + size);
    if (method !== 0 && method !== 8) throw new Error(`不支援壓縮格式：${name}`);
    const data = method === 8 ? inflateRaw(stored) : stored;
    if (crc32(data) !== crc) throw new Error(`CRC 錯誤：${name}`);
    files.set(name, data);
    p += 30 + nlen + xlen + size;
  }
  return files;
}
