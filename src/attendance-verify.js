// 缺曠驗算（路徑 B）：不使用匯入解析與彙總的結果，直接從工作表原始格子逐格重算，
// 再與路徑 A（src/import/attendance.js → src/attendance.js）的每一個數字比對。
// 另檢查路徑 A 自身的加總恆等式。任何一項不一致 → ok=false，畫面與報表不給計入數字。
//
// 與路徑 A 共用的只有「設定」：計入節次、計入假別（rules）與假別代碼表（classifyCode，另有測試逐一鎖定）。
// 欄位定位、去重、節次判讀、計數都是這裡獨立寫的。
import { classifyCode } from './attendance.js';

const PERIOD_HEADERS = new Map([
  ['o', 0], ['O', 0], ['0', 0], ['〇', 0], ['零', 0], ['早自習', 0], ['早修', 0],
  ['一', 1], ['二', 2], ['三', 3], ['四', 4], ['五', 5], ['六', 6], ['七', 7], ['八', 8], ['九', 9],
  ['1', 1], ['2', 2], ['3', 3], ['4', 4], ['5', 5], ['6', 6], ['7', 7], ['8', 8], ['9', 9],
]);

const txt = (v) => (v == null ? '' : String(v).trim());
const half = (s) => s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

function headerPeriod(h) {
  let t = half(txt(h));
  if (t.startsWith('第')) t = t.slice(1);
  if (t.endsWith('節')) t = t.slice(0, -1);
  return PERIOD_HEADERS.has(t.trim()) ? PERIOD_HEADERS.get(t.trim()) : null;
}

/** 路徑 B：逐格重算。回傳每生 { cells: Map('類別鍵|節次' → 數), total, counted } 與全檔格數 */
export function recountFromRows(rows, preview, rules) {
  let hi = -1;
  for (let i = 0; i < Math.min(rows.length, 30); i++) if ((rows[i] ?? []).some((c) => ['日期', '缺曠日期', '請假日期'].includes(txt(c)))) { hi = i; break; }
  if (hi < 0) return null;
  const head = (rows[hi] ?? []).map(txt);
  const col = (...names) => head.findIndex((c) => names.includes(c));
  const cNo = col('學號'), cSeat = col('座號'), cClass = col('班級', '班級代碼', '班級代號'), cClassName = col('班級名稱'), cDate = col('日期', '缺曠日期', '請假日期');
  const pcols = [];
  head.forEach((h, idx) => {
    const p = headerPeriod(h);
    if (p != null && !pcols.some((x) => x.p === p) && ![cNo, cSeat, cClass, cClassName, cDate].includes(idx)) pcols.push({ p, idx });
  });
  const invalid = new Set(preview.invalidRows ?? []);
  const seen = new Set();
  const per = new Map();
  let cellsAll = 0, cellsInInvalid = 0, dupCells = 0;
  for (let i = hi + 1; i < rows.length; i++) {
    const row = rows[i] ?? [];
    const filled = pcols.filter(({ idx }) => txt(row[idx]) !== '');
    cellsAll += filled.length;
    if (invalid.has(i + 1)) { cellsInInvalid += filled.length; continue; }
    if (!filled.length) continue;
    const no = txt(row[cNo] ?? '');
    const seat = txt(row[cSeat] ?? '');
    const key = no || `${txt(row[cClass] ?? '') || txt(row[cClassName] ?? '')}#${seat}`;
    const dateRaw = typeof row[cDate] === 'number' ? Math.floor(row[cDate]) : txt(row[cDate]);
    if (!per.has(key)) per.set(key, { cells: new Map(), total: 0, counted: 0 });
    const s = per.get(key);
    for (const { p, idx } of filled) {
      const k = `${key}|${dateRaw}|${p}`;
      if (seen.has(k)) { dupCells++; continue; }
      seen.add(k);
      const code = txt(row[idx]);
      const { type } = classifyCode(code);
      const tk = type ?? `?${code}`;
      const ck = `${tk}|${p}`;
      s.cells.set(ck, (s.cells.get(ck) ?? 0) + 1);
      s.total++;
      if (type && rules.countedPeriods.includes(p) && rules.countedTypes.includes(type)) s.counted++;
    }
  }
  return { per, cellsAll, cellsInInvalid, dupCells };
}

/**
 * 核對路徑 A 與路徑 B。
 * @returns {{ ok: boolean, checks: Array<{name, expected, actual, ok}>, mismatches: Array<{studentKey, item, expected, actual}>, studentOk: Record<string, boolean> }}
 */
export function verifyAttendance(rows, preview, attendance, rules) {
  const checks = [];
  const mismatches = [];
  const studentOk = {};
  const check = (name, expected, actual) => { const ok = expected === actual; checks.push({ name, expected, actual, ok }); return ok; };
  const B = recountFromRows(rows, preview, rules);
  if (!B) {
    check('驗算路徑找得到標頭列', true, false);
    return { ok: false, checks, mismatches, studentOk };
  }

  // 1. 全檔格數守恆：原始非空格數 ＝ 採用記錄 ＋ 重複格 ＋ 無效列的格
  check('原始非空格數＝採用記錄＋重複＋無效列', B.cellsAll, attendance.totals.records + attendance.totals.duplicates + (preview.stats?.droppedCells ?? 0));
  check('重複格數（兩條路徑）', B.dupCells, attendance.totals.duplicates);
  check('無效列的格數（兩條路徑）', B.cellsInInvalid, preview.stats?.droppedCells ?? 0);

  // 2. 學生名單一致
  const aKeys = new Set(attendance.students.filter((s) => s.total > 0).map((s) => s.student.key));
  const bKeys = new Set([...B.per.keys()].filter((k) => B.per.get(k).total > 0));
  check('有缺曠記錄的學生人數（兩條路徑）', bKeys.size, aKeys.size);
  for (const k of new Set([...aKeys, ...bKeys])) {
    if (!aKeys.has(k) || !bKeys.has(k)) mismatches.push({ studentKey: k, item: '學生只出現在其中一條路徑', expected: bKeys.has(k), actual: aKeys.has(k) });
  }

  // 3. 每生逐格比對＋路徑 A 自身加總恆等式
  let sumTotal = 0, sumCounted = 0;
  for (const s of attendance.students) {
    const key = s.student.key;
    const b = B.per.get(key) ?? { cells: new Map(), total: 0, counted: 0 };
    let ok = true;
    const cmp = (item, expected, actual) => { if (expected !== actual) { ok = false; mismatches.push({ studentKey: key, item, expected, actual }); } };
    const aCells = new Map();
    let typeSum = 0, periodSum = 0, countedRecalc = 0;
    for (const t of s.types) {
      let perSum = 0;
      for (const [p, n] of Object.entries(t.periods)) {
        if (n) aCells.set(`${t.key}|${p}`, n);
        perSum += n;
        if (t.countedType && rules.countedPeriods.includes(Number(p))) countedRecalc += n;
      }
      cmp(`${t.label}：各節加總＝合計`, perSum, t.total);
      cmp(`${t.label}：計入數＝計入節次格數`, t.countedType ? Object.entries(t.periods).filter(([p]) => rules.countedPeriods.includes(Number(p))).reduce((n, [, v]) => n + v, 0) : 0, t.countedTotal);
      typeSum += t.total;
    }
    for (const n of Object.values(s.byPeriod)) periodSum += n;
    cmp('各假別合計＝總數', typeSum, s.total);
    cmp('各節合計＝總數', periodSum, s.total);
    cmp('明細筆數＝總數', s.records.length, s.total);
    cmp('明細中計入筆數＝計入數', s.records.filter((r) => r.counted).length, s.counted);
    cmp('計入數＝第計入節次中計入假別格數', countedRecalc, s.counted);
    // 與路徑 B 逐格
    for (const k of new Set([...aCells.keys(), ...b.cells.keys()])) cmp(`假別×節次 ${k}`, b.cells.get(k) ?? 0, aCells.get(k) ?? 0);
    cmp('總數（逐格重算）', b.total, s.total);
    cmp('計入 1/3（逐格重算）', b.counted, s.counted);
    studentOk[key] = ok;
    sumTotal += s.total;
    sumCounted += s.counted;
  }
  check('全班總數＝各生加總', sumTotal, attendance.totals.records);
  check('全班計入數＝各生加總', sumCounted, attendance.totals.counted);
  let bTotal = 0, bCounted = 0;
  for (const v of B.per.values()) { bTotal += v.total; bCounted += v.counted; }
  check('全班總數（逐格重算）', bTotal, attendance.totals.records);
  check('全班計入 1/3（逐格重算）', bCounted, attendance.totals.counted);
  check('逐生核對全部一致', 0, mismatches.length);
  return { ok: checks.every((c) => c.ok) && mismatches.length === 0, checks, mismatches, studentOk };
}
