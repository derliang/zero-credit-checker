// 合併後的驗算（路徑 B）：不用 merge.js 的結果與各份的解析紀錄，直接從每份的工作表原始格子，
// 照匯入先後一份一份重放（先清掉新檔日期範圍內、同一個匯出班級的舊格，再放入新檔的格），再和路徑 A 逐格比對。
// 與路徑 A 共用的只有：規則、假別代碼表、對名單結果（who）、解析出的無效列清單。
import { classifyCode } from './engine.js';
import { parseAttendanceDate } from './import.js';

const HEADERS = new Map([
  ['o', 0], ['O', 0], ['0', 0], ['〇', 0], ['零', 0], ['早自習', 0], ['早修', 0],
  ['一', 1], ['二', 2], ['三', 3], ['四', 4], ['五', 5], ['六', 6], ['七', 7], ['八', 8], ['九', 9],
  ['1', 1], ['2', 2], ['3', 3], ['4', 4], ['5', 5], ['6', 6], ['7', 7], ['8', 8], ['9', 9],
]);

const txt = (v) => (v == null ? '' : String(v).trim());
const half = (s) => s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

/** 年月日 → ISO；不存在的日期回傳 null */
function ymd(y, m, d) {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
}

/** 數字日期 → ISO（自己算：7 位整數＝民國 yyymmdd、8 位＝西元 yyyymmdd，其餘為 Excel 序號且限 1912～2199 年）；文字日期才借匯入的判讀 */
function isoOf(v, date1904) {
  if (typeof v === 'number') {
    if (Number.isInteger(v) && v >= 1e6 && v < 1e8) {
      const y = Math.floor(v / 10000), m = Math.floor(v / 100) % 100, d = v % 100;
      return ymd(v < 1e7 ? y + 1911 : y, m, d);
    }
    const t = new Date(Date.UTC(1899, 11, 30) + (Math.floor(v) + (date1904 ? 1462 : 0)) * 86400000);
    const y = t.getUTCFullYear();
    return y >= 1912 && y <= 2199 ? t.toISOString().slice(0, 10) : null;
  }
  return parseAttendanceDate(v, date1904);
}

/** 一份原始工作表 → [{ key, date, cells: [{ period, code }] }] */
function rawRows(source) {
  const rows = source.rows;
  let hi = -1;
  for (let i = 0; i < Math.min(rows.length, 30); i++) if ((rows[i] ?? []).some((c) => ['日期', '缺曠日期', '請假日期'].includes(txt(c)))) { hi = i; break; }
  if (hi < 0) return null;
  const head = (rows[hi] ?? []).map(txt);
  const col = (...names) => head.findIndex((c) => names.includes(c));
  const cNo = col('學號'), cSeat = col('座號'), cClass = col('班級', '班級代碼', '班級代號'), cName = col('班級名稱'), cDate = col('日期', '缺曠日期', '請假日期');
  const pcols = [];
  head.forEach((h, idx) => {
    let t = half(h);
    if (t.startsWith('第')) t = t.slice(1);
    if (t.endsWith('節')) t = t.slice(0, -1);
    const p = HEADERS.get(t.trim());
    if (p != null && !pcols.some((x) => x.p === p) && ![cNo, cSeat, cClass, cName, cDate].includes(idx)) pcols.push({ p, idx });
  });
  const invalid = new Set(source.preview.invalidRows ?? []);
  const out = [];
  for (let i = hi + 1; i < rows.length; i++) {
    const row = rows[i] ?? [];
    if (invalid.has(i + 1) || row.every((v) => txt(v) === '')) continue;
    const no = txt(row[cNo]);
    const key = no || `${txt(row[cClass]) || txt(row[cName])}#${txt(row[cSeat])}`;
    out.push({
      key, date: isoOf(row[cDate], source.date1904),
      cells: pcols.filter(({ idx }) => txt(row[idx]) !== '').map(({ p, idx }) => ({ period: p, code: txt(row[idx]) })),
    });
  }
  return out;
}

/**
 * @param {Array} sources 依匯入先後排列；每份要有 rows、date1904、preview、who
 * @param {{ records: Map }} merged 路徑 A（mergeSources）的結果
 * @returns {{ ok: boolean, studentOk: Map<string, boolean>, countedB: Map<string, number>, mismatches: Array<{sid, item, expected, actual}> }}
 */
export function verifyMerged(sources, merged, rules) {
  const state = new Map();   // sid|date|period → { sid, date, period, code, classId }
  const mismatches = [];
  for (const src of sources) {
    const rows = rawRows(src);
    if (!rows) { mismatches.push({ sid: null, item: '驗算路徑找不到標頭列', expected: true, actual: false }); continue; }
    const span = new Map();
    for (const r of rows) {
      const cls = src.who.get(r.key)?.coverClass;
      if (!cls || !r.date) continue;
      const s = span.get(cls) ?? [r.date, r.date];
      span.set(cls, [r.date < s[0] ? r.date : s[0], r.date > s[1] ? r.date : s[1]]);
    }
    for (const [k, v] of state) {
      const s = span.get(v.fileClass);
      if (s && v.date >= s[0] && v.date <= s[1]) state.delete(k);
    }
    const seen = new Set();
    for (const r of rows) {
      const w = src.who.get(r.key);
      if (!w?.sid) continue;
      for (const { period, code } of r.cells) {
        const k = `${w.sid}|${r.date}|${period}`;
        if (seen.has(k)) continue;
        seen.add(k);
        state.set(k, { sid: w.sid, date: r.date, period, code, fileClass: w.coverClass });   // 記下匯出檔所屬班：之後只有同班的檔案範圍能清掉它
      }
    }
  }

  const countedB = new Map();
  const countedA = new Map();
  const studentOk = new Map();
  const counts = (map, sid, period, code) => {
    const { type } = classifyCode(code);
    const hit = type && rules.countedPeriods.includes(period) && rules.countedTypes.includes(type);
    map.set(sid, (map.get(sid) ?? 0) + (hit ? 1 : 0));
    studentOk.set(sid, true);
  };
  for (const v of state.values()) counts(countedB, v.sid, v.period, v.code);
  for (const r of merged.records.values()) counts(countedA, r.sid, r.period, r.code);
  const fail = (sid, item, expected, actual) => { mismatches.push({ sid, item, expected, actual }); if (sid) studentOk.set(sid, false); };
  for (const k of new Set([...state.keys(), ...merged.records.keys()])) {
    const b = state.get(k), a = merged.records.get(k);
    if (b?.code !== a?.code) {
      const x = a ?? b;
      fail(x.sid ?? b.sid, `${x.date} 第${x.period}節`, b?.code ?? '（沒有）', a?.code ?? '（沒有）');
    }
  }
  for (const sid of studentOk.keys()) {
    const a = countedA.get(sid) ?? 0, b = countedB.get(sid) ?? 0;
    if (a !== b) fail(sid, '計入 1/3（合併後逐份重放）', b, a);
  }
  return { ok: mismatches.length === 0, studentOk, countedB, mismatches };
}
