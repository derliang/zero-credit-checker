// 最小 .xls（BIFF5／BIFF7＝Excel 95、BIFF8＝Excel 97～2003）讀取器，只取儲存格的值。
// 無相依套件：容器用 ./cfb.js，文字依 CODEPAGE 以瀏覽器與 Node 內建的 TextDecoder 解碼
// （學校系統匯出的 BIFF7 檔為 codepage 950＝Big5）。
// 支援的儲存格：LABEL、LABELSST、RSTRING、NUMBER、RK、MULRK、BOOLERR、FORMULA（取快取結果）。
import { openCfb, toBytes } from './cfb.js';
import { fromDayNumber, toDayNumber } from '../date.js';

function u16(b, o) { return b[o] | (b[o + 1] << 8); }
function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
function f64(b, o) { return new DataView(b.buffer, b.byteOffset + o, 8).getFloat64(0, true); }

const CODEPAGES = { 950: 'big5', 936: 'gbk', 932: 'shift_jis', 949: 'euc-kr', 1252: 'windows-1252', 1200: 'utf-16le', 65001: 'utf-8', 367: 'windows-1252', 10000: 'macintosh' };

function rkValue(rk) {
  let v;
  if (rk & 2) v = rk >> 2; // 30 位元有號整數
  else {
    const buf = new DataView(new ArrayBuffer(8));
    buf.setUint32(4, rk & 0xfffffffc, true);
    v = buf.getFloat64(0, true);
  }
  return rk & 1 ? v / 100 : v;
}

/**
 * Big5 位元組裡有沒有標準字集以外的擴充字／造字區（前導位元組 0x81～0xA0、0xC6A1～0xC8FE、0xFA～0xFE）。
 * 這一區各系統的對應不同，內建解碼器解出來的常是別的字或私用區字元，而且不會報錯。
 */
function hasExtendedBig5(b) {
  for (let i = 0; i + 1 < b.length; i++) {
    const lead = b[i];
    if (lead < 0x81) continue;
    if (lead <= 0xa0 || lead >= 0xfa || lead === 0xc7 || lead === 0xc8 || (lead === 0xc6 && b[i + 1] >= 0xa1)) return true;
    i++; // 雙位元組字：略過後位元組
  }
  return false;
}

const latin1 = (b) => { let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; };
const utf16 = (b) => { let s = ''; for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(u16(b, i)); return s; };

/** 逐筆讀出 BIFF 記錄 */
function records(stream, start = 0) {
  const out = [];
  let p = start;
  let depth = 0;   // 工作表裡可以再內嵌子資料流（圖表等），到最外層的 EOF 才算讀完
  while (p + 4 <= stream.length) {
    const id = u16(stream, p);
    const len = u16(stream, p + 2);
    out.push({ id, pos: p, data: stream.subarray(p + 4, p + 4 + len) });
    p += 4 + len;
    if (id === 0x0809) depth++;
    else if (id === 0x000a && --depth <= 0) break; // EOF
  }
  return out;
}

const sstBroken = () => new Error('.xls 檔案損毀（共用字串表讀不完整），請從學校系統重新匯出');

/** BIFF8 SST（含 CONTINUE 分段；字元跨段時新段開頭有一個旗標位元組） */
function parseSst(chunks) {
  const strings = [];
  let ci = 0;
  let p = 8; // 總數、不重複數
  if (chunks[0].length < 8) throw sstBroken();
  const total = u32(chunks[0], 4);
  // 目前這一段；讀完就換下一段。段用完了還要讀＝檔案損毀（#316）
  const chunk = () => {
    while (ci < chunks.length && p >= chunks[ci].length) { ci++; p = 0; }
    if (ci >= chunks.length) throw sstBroken();
    return chunks[ci];
  };
  const take = (n) => { const c = chunk(); if (p + n > c.length) throw sstBroken(); const o = p; p += n; return [c, o]; };
  const byte = () => { const [c, o] = take(1); return c[o]; };
  const word = () => { const [c, o] = take(2); return u16(c, o); };
  const dword = () => { const [c, o] = take(4); return u32(c, o); };
  const skip = (n) => { while (n > 0) { const k = Math.min(n, chunk().length - p); p += k; n -= k; } };
  for (let i = 0; i < total; i++) {
    const cch = word();
    let flags = byte();
    const runs = flags & 0x08 ? word() : 0;
    const ext = flags & 0x04 ? dword() : 0;
    let s = '';
    let left = cch;
    while (left > 0) {
      if (ci >= chunks.length || p >= chunks[ci].length) { ci++; p = 0; flags = (flags & ~1) | (byte() & 1); }
      const wide = flags & 1;
      const avail = Math.floor((chunks[ci].length - p) / (wide ? 2 : 1));
      const n = Math.min(left, avail);
      const bytes = chunks[ci].subarray(p, p + n * (wide ? 2 : 1));
      s += wide ? utf16(bytes) : latin1(bytes);
      p += bytes.length;
      left -= n;
      if (n === 0 && left > 0 && p < chunks[ci].length) throw sstBroken();
    }
    skip(runs * 4 + ext);
    strings.push(s);
  }
  return strings;
}

/** BIFF8 XLUnicodeString（長度為 2 位元組） */
function unicode16(b, o) {
  const cch = u16(b, o);
  const flags = b[o + 2];
  let p = o + 3;
  if (flags & 0x08) p += 2;
  if (flags & 0x04) p += 4;
  return flags & 1 ? utf16(b.subarray(p, p + cch * 2)) : latin1(b.subarray(p, p + cch));
}

/** BIFF8 ShortXLUnicodeString（長度為 1 位元組） */
function unicode8(b, o) {
  const cch = b[o];
  const flags = b[o + 1];
  return flags & 1 ? utf16(b.subarray(o + 2, o + 2 + cch * 2)) : latin1(b.subarray(o + 2, o + 2 + cch));
}

/**
 * 讀取 .xls 活頁簿。
 * @param {ArrayBuffer|Uint8Array} data
 * @param {{ encoding?: string }} [opts] encoding：強制指定 BIFF5／7 文字編碼（預設依 CODEPAGE）
 * @returns {{ biff: 5|8, codepage: number|null, encoding: string, date1904: boolean,
 *            sheets: Array<{ name: string, rows: Array<Array<string|number|boolean|null>>, hiddenRows: number[], hidden: boolean }>, extendedText: Set<string> }}
 */
export function readXls(data, opts = {}) {
  const cfb = openCfb(toBytes(data));
  const stream = cfb.read('Workbook') ?? cfb.read('Book');
  if (!stream) throw new Error('.xls 檔裡找不到活頁簿資料（Workbook／Book）');
  const glob = records(stream);
  if (!glob.length || glob[0].id !== 0x0809) throw new Error('不支援的 .xls 版本（只支援 Excel 95 以後的 BIFF5／BIFF8 格式）');
  const version = u16(glob[0].data, 0);
  const biff = version === 0x0600 ? 8 : version === 0x0500 ? 5 : null;
  if (!biff) throw new Error(`不支援的 .xls 版本（BIFF 0x${version.toString(16)}）`);

  let codepage = null;
  let date1904 = false;
  const sheetsMeta = [];
  let sst = [];
  for (let i = 0; i < glob.length; i++) {
    const r = glob[i];
    if (r.id === 0x0042) codepage = u16(r.data, 0);
    else if (r.id === 0x0022) date1904 = u16(r.data, 0) === 1;
    else if (r.id === 0x00fc) {
      const chunks = [r.data];
      while (glob[i + 1]?.id === 0x003c) chunks.push(glob[++i].data);
      sst = parseSst(chunks);
    }
  }
  const encoding = opts.encoding ?? CODEPAGES[codepage] ?? 'windows-1252';
  let dec;
  try { dec = new TextDecoder(encoding); } catch { throw new Error(`這個環境不支援 .xls 的文字編碼 ${encoding}（codepage ${codepage}）`); }
  const extendedText = new Set(); // 解出來可能不對的字串（含 Big5 擴充字／造字）
  const bytes8 = (b, o, n) => {
    const part = b.subarray(o, o + n);
    const text = dec.decode(part);
    if (encoding === 'big5' && hasExtendedBig5(part)) extendedText.add(text.trim());
    return text;
  };
  const str16 = (b, o) => (biff === 8 ? unicode16(b, o) : bytes8(b, o + 2, u16(b, o)));

  for (const r of glob) {
    if (r.id !== 0x0085) continue;
    const pos = u32(r.data, 0);
    const hidden = (r.data[4] & 0x03) !== 0; // 0 顯示、1 隱藏、2 深層隱藏
    const kind = r.data[5]; // 0 工作表
    const name = biff === 8 ? unicode8(r.data, 6) : bytes8(r.data, 7, r.data[6]);
    sheetsMeta.push({ name, pos, kind, hidden });
  }

  const sheets = [];
  for (const meta of sheetsMeta) {
    if (meta.kind !== 0) continue;
    const recs = records(stream, meta.pos);
    if (recs[0]?.id !== 0x0809) throw new Error(`工作表「${meta.name}」位置錯誤`);
    const rows = [];
    const hiddenRows = [];
    const put = (r, c, v) => {
      while (rows.length <= r) rows.push([]);
      const row = rows[r];
      while (row.length < c) row.push(null);
      row[c] = v;
    };
    let pendingFormula = null;
    for (let i = 1; i < recs.length; i++) {
      const { id, data: d } = recs[i];
      if (id === 0x000a) break;
      if (id === 0x0809) { // 內嵌子資料流（圖表等）：略到對應 EOF
        let depth = 1;
        while (depth > 0 && ++i < recs.length) { if (recs[i].id === 0x0809) depth++; else if (recs[i].id === 0x000a) depth--; }
        continue;
      }
      const row = u16(d, 0), col = u16(d, 2);
      switch (id) {
        case 0x0204: case 0x00d6: put(row, col, str16(d, 6)); break; // LABEL、RSTRING
        case 0x00fd: { // LABELSST
          const i2 = u32(d, 6);
          if (i2 >= sst.length) throw sstBroken();   // 指到不存在的字串：不能當成空白（#316）
          put(row, col, sst[i2]);
          break;
        }
        case 0x0203: put(row, col, f64(d, 6)); break; // NUMBER
        case 0x027e: put(row, col, rkValue(u32(d, 6))); break; // RK
        case 0x00bd: { // MULRK
          const last = u16(d, d.length - 2);
          for (let c = col, o = 4; c <= last; c++, o += 6) put(row, c, rkValue(u32(d, o + 2)));
          break;
        }
        case 0x0208: if (d[12] & 0x20) hiddenRows.push(row); break; // ROW：高度為零＝隱藏
        case 0x0205: put(row, col, d[7] ? null : !!d[6]); break; // BOOLERR（錯誤值當空白）
        case 0x0006: { // FORMULA：取快取結果
          if (u16(d, 12) === 0xffff) {
            const t = d[6];
            if (t === 0) pendingFormula = { row, col };
            else if (t === 1) put(row, col, !!d[8]);
            else put(row, col, null);
          } else put(row, col, f64(d, 6));
          break;
        }
        case 0x0207: // STRING（公式字串結果）
          if (pendingFormula) { put(pendingFormula.row, pendingFormula.col, str16(d, 0)); pendingFormula = null; }
          break;
        default: break;
      }
    }
    sheets.push({ name: meta.name, rows, hiddenRows, hidden: meta.hidden });
  }
  return { biff, codepage, encoding, date1904, sheets, extendedText };
}

const EPOCH_1900 = toDayNumber('1899-12-30');
const EPOCH_1904 = toDayNumber('1904-01-01');

/** 日期序號換算後可接受的年份（學校資料不會超出；超出多半是把 1150907、20260908 這類數字誤當序號） */
export const SERIAL_YEAR_MIN = 1912;
export const SERIAL_YEAR_MAX = 2199;

/** Excel 日期序號 → 'YYYY-MM-DD'（只取日期部分）；不合理（含年份不在 1912～2199）時回傳 null */
export function excelSerialToIso(serial, date1904 = false) {
  if (typeof serial !== 'number' || !Number.isFinite(serial) || serial < 1) return null;
  const n = Math.floor(serial + 1e-9);
  if (!date1904 && n < 61) return null; // 1900-03-01 以前（含 Excel 虛構的 1900-02-29），學校資料不會出現
  const iso = fromDayNumber((date1904 ? EPOCH_1904 : EPOCH_1900) + n);
  const y = Number(iso.slice(0, 4));
  return y >= SERIAL_YEAR_MIN && y <= SERIAL_YEAR_MAX ? iso : null;
}
