// 測試用：合成 .xls（OLE 複合文件＋BIFF5／BIFF8），只放虛構資料。
// BIFF5：文字以 Big5（codepage 950）存在 LABEL，跟學校系統匯出的格式相同。
// BIFF8：文字放共用字串表（SST），可強制把 SST 切成多段 CONTINUE（含字元跨段）。

let big5Map = null;
/** 用內建 TextDecoder 反推 Big5 編碼表（測試用） */
function big5Encode(s) {
  if (!big5Map) {
    big5Map = new Map();
    const dec = new TextDecoder('big5');
    for (let lead = 0x81; lead <= 0xfe; lead++) {
      for (const [a, b] of [[0x40, 0x7e], [0xa1, 0xfe]]) {
        for (let t = a; t <= b; t++) {
          const ch = dec.decode(new Uint8Array([lead, t]));
          if (ch.length === 1 && ch !== '�' && !big5Map.has(ch)) big5Map.set(ch, [lead, t]);
        }
      }
    }
  }
  const out = [];
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else {
      const b = big5Map.get(ch);
      if (!b) throw new Error(`測試字元無法編成 Big5：${ch}`);
      out.push(...b);
    }
  }
  return out;
}

const u16 = (v) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
const f64 = (v) => { const b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, v, true); return [...new Uint8Array(b.buffer)]; };
const rec = (id, data) => [...u16(id), ...u16(data.length), ...data];
const utf16 = (s) => [...s].flatMap((ch) => u16(ch.charCodeAt(0)));

/**
 * 產生 BIFF 活頁簿資料流。
 * @param {Array<{name, rows: Array<Array<string|number|null>>}>} sheets
 * @param {{ biff?: 5|8, sstChunk?: number, rk?: boolean }} opts sstChunk：BIFF8 SST 每段最多位元組（測 CONTINUE）
 */
export function buildBiff(sheets, { biff = 5, sstChunk = 8000, rk = false } = {}) {
  const ver = biff === 8 ? 0x0600 : 0x0500;
  const bof = (type) => rec(0x0809, [...u16(ver), ...u16(type), ...u16(0x0dbb), ...u16(0x07cc), ...(biff === 8 ? [...u32(0), ...u32(0x06)] : [])]);
  const eof = rec(0x000a, []);
  // 共用字串表
  const sst = [];
  const sstIndex = new Map();
  if (biff === 8) for (const sh of sheets) for (const row of sh.rows) for (const v of row) if (typeof v === 'string' && v !== '' && !sstIndex.has(v)) { sstIndex.set(v, sst.length); sst.push(v); }

  const sheetStreams = sheets.map((sh) => {
    const out = [...bof(0x0010)];
    sh.rows.forEach((row, r) => row.forEach((v, c) => {
      if (v == null) return;
      if (typeof v === 'number') {
        if (rk && Number.isInteger(v) && Math.abs(v) < 2 ** 29) out.push(...rec(0x027e, [...u16(r), ...u16(c), ...u16(15), ...u32(((v << 2) | 2) >>> 0)]));
        else out.push(...rec(0x0203, [...u16(r), ...u16(c), ...u16(15), ...f64(v)]));
      } else if (biff === 8) {
        if (v === '') return;
        out.push(...rec(0x00fd, [...u16(r), ...u16(c), ...u16(15), ...u32(sstIndex.get(v))]));
      } else {
        const b = big5Encode(v);
        out.push(...rec(0x0204, [...u16(r), ...u16(c), ...u16(15), ...u16(b.length), ...b]));
      }
    }));
    out.push(...eof);
    return out;
  });

  const sheetName = (name) => (biff === 8 ? [name.length, 1, ...utf16(name)] : (() => { const b = big5Encode(name); return [b.length, ...b]; })());
  const boundsheetLen = (sh) => 4 + 6 + sheetName(sh.name).length;
  const head = [...bof(0x0005), ...rec(0x0042, u16(biff === 8 ? 1200 : 950)), ...rec(0x0022, u16(0))];
  // SST（BIFF8）：逐字串寫入，超過 sstChunk 時切 CONTINUE；寬字元字串跨段時新段開頭補旗標位元組
  const sstRecs = [];
  if (biff === 8) {
    const chunks = [[...u32(sst.length), ...u32(sst.length)]];
    const room = () => sstChunk - chunks[chunks.length - 1].length;
    for (const s of sst) {
      if (room() < 4) chunks.push([]);
      chunks[chunks.length - 1].push(...u16(s.length), 1);
      let chars = [...s];
      while (chars.length) {
        let n = Math.floor(room() / 2);
        if (n === 0) { chunks.push([1]); n = Math.floor(room() / 2); }
        chunks[chunks.length - 1].push(...utf16(chars.slice(0, n).join('')));
        chars = chars.slice(n);
      }
    }
    chunks.forEach((c, i) => sstRecs.push(...rec(i === 0 ? 0x00fc : 0x003c, c)));
  }
  const globalsLen = head.length + sheets.reduce((n, sh) => n + boundsheetLen(sh), 0) + sstRecs.length + eof.length;
  let pos = globalsLen;
  const bs = [];
  sheets.forEach((sh, i) => { bs.push(...rec(0x0085, [...u32(pos), sh.hidden ? 1 : 0, 0, ...sheetName(sh.name)])); pos += sheetStreams[i].length; });
  return new Uint8Array([...head, ...bs, ...sstRecs, ...eof, ...sheetStreams.flat()]);
}

/** 把一個資料流包成 OLE 複合文件（512 位元組磁區；資料流補到 4096 以上，不用迷你資料流） */
export function buildCfb(streamName, data) {
  const S = 512;
  const padded = new Uint8Array(Math.max(4096, Math.ceil(data.length / S) * S));
  padded.set(data);
  const nData = padded.length / S;
  let nFat = 1;
  while (nFat * 128 < nFat + 1 + nData) nFat++;
  // FAT 超過檔頭放得下的 109 筆（約 7 MB 以上）時用 DIFAT 磁區，放在資料後面
  let nDifat = 0;
  while (nFat > 109) {
    nDifat = Math.ceil((nFat - 109) / 127);
    if (nFat * 128 >= nFat + 1 + nData + nDifat) break;
    nFat++;
  }
  const total = nFat + 1 + nData + nDifat;
  const difatStart = nFat + 1 + nData;
  const fat = new Array(nFat * 128).fill(0xffffffff);
  for (let i = 0; i < nFat; i++) fat[i] = 0xfffffffd;
  const dirSec = nFat;
  fat[dirSec] = 0xfffffffe;
  for (let i = 0; i < nData; i++) fat[dirSec + 1 + i] = i === nData - 1 ? 0xfffffffe : dirSec + 2 + i;
  for (let i = 0; i < nDifat; i++) fat[difatStart + i] = 0xfffffffc;
  const header = new Uint8Array(S);
  header.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  const put = (o, bytes) => header.set(bytes, o);
  put(0x18, u16(0x3e)); put(0x1a, u16(3)); put(0x1c, u16(0xfffe)); put(0x1e, u16(9)); put(0x20, u16(6));
  put(0x2c, u32(nFat)); put(0x30, u32(dirSec)); put(0x38, u32(4096)); put(0x3c, u32(0xfffffffe)); put(0x40, u32(0));
  put(0x44, u32(nDifat ? difatStart : 0xfffffffe)); put(0x48, u32(nDifat));
  for (let i = 0; i < 109; i++) put(0x4c + i * 4, u32(i < nFat ? i : 0xffffffff));
  const dir = new Uint8Array(S);
  const entry = (i, name, type, child, start, size) => {
    const o = i * 128;
    dir.set(utf16(name), o);
    dir.set(u16((name.length + 1) * 2), o + 64);
    dir[o + 66] = type; dir[o + 67] = 1;
    dir.set(u32(0xffffffff), o + 68); dir.set(u32(0xffffffff), o + 72); dir.set(u32(child), o + 76);
    dir.set(u32(start), o + 116); dir.set(u32(size), o + 120);
  };
  entry(0, 'Root Entry', 5, 1, 0xfffffffe, 0);
  entry(1, streamName, 2, 0xffffffff, dirSec + 1, padded.length);
  const out = new Uint8Array(S * (1 + total));
  out.set(header, 0);
  const fatBytes = new Uint8Array(fat.flatMap(u32));
  out.set(fatBytes, S);
  out.set(dir, S * (1 + dirSec));
  out.set(padded, S * (2 + dirSec));
  for (let d = 0; d < nDifat; d++) {
    const list = Array.from({ length: 127 }, (_, j) => (109 + d * 127 + j < nFat ? 109 + d * 127 + j : 0xffffffff));
    list.push(d === nDifat - 1 ? 0xfffffffe : difatStart + d + 1);
    out.set(new Uint8Array(list.flatMap(u32)), S * (1 + difatStart + d));
  }
  return out;
}

/** 一步產生 .xls */
export function buildXls(sheets, opts = {}) {
  return buildCfb(opts.biff === 8 ? 'Workbook' : 'Book', buildBiff(sheets, opts));
}

/** ISO 日期 → Excel 序號（1900 制） */
export function isoToSerial(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000;
}

export const ATTENDANCE_HEADER = ['班級', '班級名稱', '座號', '學號', '姓名', '導師姓名', '日期', '週別', '星期', 'o', '一', '二', '三', '四', '五', '六', '七', '八', '九', '登錄日期'];

/**
 * 虛構缺曠列：{ seat, no, name, date, cells: { 節次: 假別字 }, weekday?, week? }
 * 空白格以 '' 表示（與學校匯出檔一致）。
 */
export function attendanceRow({ cls = '301', clsName = '高三虛構班', seat, no, name, teacher = '虛構導師', date, week = '1', weekday, cells = {}, registered }) {
  const wd = weekday ?? '一二三四五六日'[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7];
  const periods = Array.from({ length: 10 }, (_, p) => cells[p] ?? '');
  return [cls, clsName, seat, no, name, teacher, isoToSerial(date), week, wd, ...periods, isoToSerial(registered ?? date) + 0.5];
}
