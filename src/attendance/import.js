// 缺曠記錄匯入：學校系統匯出的 .xls，或同格式的 .xlsx／.xlsm（一列＝某生某天，第 0～9 節各一格放假別字）。
// 欄位：班級、班級名稱、座號、學號、姓名、導師姓名、日期（Excel 序號）、週別、星期、o（第0節）、一～九、登錄日期。
// 結果是「待確認預覽」：每筆記錄附來源列號，所有異常列在 anomalies，不會靜默丟掉任何一格。
import { readXls, excelSerialToIso } from './xls.js';
import { isCfb, openCfb, toBytes } from './cfb.js';
import { readXlsx } from '../import/xlsx.js';
import { toHalfWidth, parseWeekday } from '../import/common.js';
import { HEADERS as COLUMN_ALIASES, cleanHeader, cleanStudentNo, cleanDateText, cleanText, cleanClassName, isFooterRow, leadText, freeColumns, tally, noteClean as note } from '../import/clean.js';
import { isValidDate, toDayNumber } from '../date.js';
import { classifyCode, buildAttendance, normalizeRules } from './engine.js';
import { verifyAttendance, countLeaveCells } from './verify.js';

const CN = '一二三四五六七八九';

/** 欄名 → 節次 0～9；不是節次欄回傳 null */
export function periodFromHeader(h) {
  const t = toHalfWidth(h).trim().replace(/^第/, '').replace(/節$/, '').trim();
  if (/^[oO0〇零]$/.test(t) || t === '早自習' || t === '早修') return 0;
  if (/^[1-9]$/.test(t)) return Number(t);
  if (t.length === 1 && CN.includes(t)) return CN.indexOf(t) + 1;
  return null;
}

/** 儲存格 → 文字（數字去掉 .0） */
export function cellText(v) {
  if (v == null) return '';
  if (typeof v === 'number') return String(v);
  return String(v).trim();
}

/**
 * 日期儲存格 → 'YYYY-MM-DD'；支援 Excel 序號、西元、民國（115/8/31、1150831）。
 * 數字儲存格：7 位整數＝民國 yyymmdd、8 位整數＝西元 yyyymmdd，其餘才當 Excel 序號（年份 1912～2199，超出＝看不懂）。
 */
export function parseAttendanceDate(v, date1904 = false) {
  if (typeof v === 'number') {
    if (Number.isInteger(v) && v >= 1000000 && v <= 99999999) return parseAttendanceDate(String(v), date1904);
    return excelSerialToIso(v, date1904);
  }
  const t = cleanDateText(v).replace(/[年月.\-]/g, '/').replace(/日$/, '');
  let m = t.match(/^(\d{2,4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!m) {
    const r = t.match(/^(\d{3})(\d{2})(\d{2})$/) ?? t.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (r) m = r;
  }
  if (!m) return null;
  let y = Number(m[1]);
  if (y < 1000) y += 1911;
  const iso = `${y}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  return isValidDate(iso) ? iso : null;
}

/** ISO 日期 → 1（週一）～7（週日） */
export function weekdayOf(iso) {
  return ((toDayNumber(iso) + 3) % 7 + 7) % 7 + 1; // 1970-01-01 是週四
}

/** 使用者指定的欄（USER_FIELDS 的代號）→ 缺曠檔的欄 */
const USER_COLUMN = { date: 'date', studentNo: 'studentNo', seat: 'seat', name: 'name', cls: 'classCode' };

/**
 * 一列標題認得哪些欄。headers＝欄名規則 { 欄名: 欄位代號 }（#319）：內建名稱先認，認不到的欄位才用它；節次欄不受影響。
 * used＝實際用到的 { 欄名: 欄位代號 }。
 */
function columnsOf(row, headers) {
  const raw = (row ?? []).map(cellText);
  const cells = raw.map(cleanHeader);
  const cols = {};
  for (const [field, names] of Object.entries(COLUMN_ALIASES)) {
    // 完全同名的欄優先（「日期」和「日期(備註)」同時有時）
    const exact = raw.findIndex((c) => names.includes(c));
    const idx = exact >= 0 ? exact : cells.findIndex((c) => names.includes(c));
    if (idx >= 0) cols[field] = idx;
  }
  const used = {};
  for (const [title, field] of Object.entries(headers ?? {})) {
    const target = USER_COLUMN[field];
    if (!target || cols[target] != null || periodFromHeader(title) != null) continue;
    const taken = new Set(Object.values(cols));
    const idx = cells.findIndex((c, i) => c === title && !taken.has(i));
    if (idx >= 0) { cols[target] = idx; used[title] = field; }
  }
  const periodCols = {};
  cells.forEach((c, idx) => {
    const p = periodFromHeader(c);
    if (p != null && !(p in periodCols) && !Object.values(cols).includes(idx)) periodCols[p] = idx;
  });
  return { cols, periodCols, used };
}

/** 找標頭列：含「日期」且至少一個節次欄、且有學號或座號 */
export function findHeader(rows, headers = {}) {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const found = columnsOf(rows[i], headers);
    const { cols, periodCols } = found;
    if (cols.date != null && Object.keys(periodCols).length && (cols.studentNo != null || cols.seat != null)) return { headerRow: i, ...found };
  }
  return null;
}

/**
 * 像缺曠檔、但有欄名認不出來（#319）：回傳節次欄最多的那一列與可指定的欄，給使用者指定哪一欄是什麼。
 * min＝節次欄至少幾個才算（自動分辨檔案種類時要嚴一點）。不是缺曠檔的樣子回傳 null。
 * @returns {{ headerRow: number, cols: object, periodCols: object, free: object[] } | null}
 */
export function headerCandidate(rows, { headers = {}, min = 1 } = {}) {
  let best = null;
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const found = columnsOf(rows[i], headers);
    const n = Object.keys(found.periodCols).length;
    if (n >= min && n > (best?.n ?? 0)) best = { n, headerRow: i, ...found };
  }
  if (!best) return null;
  const { headerRow, cols, periodCols } = best;
  const free = freeColumns(rows, headerRow, [...Object.values(cols), ...Object.values(periodCols)]).filter((c) => periodFromHeader(c.title) == null);
  return { headerRow, cols, periodCols, free };
}

/** 目前讀法裡和這份列有關的部分：實際用到的欄名、有列符合的開頭字樣（存進匯入的那一份） */
export function relevantRead(rows, { headers = {}, skips = [] } = {}) {
  return {
    headers: findHeader(rows, headers)?.used ?? headers,
    skips: skips.filter((m) => rows.some((r) => leadText(r).startsWith(m))),
  };
}

/** 讀不出欄位時的錯誤：candidate 有值時畫面改成讓使用者指定欄位 */
function columnsError(message, candidate, rows) {
  const err = new Error(message);
  if (candidate) err.needColumns = { ...candidate, sample: rows };
  return err;
}

/**
 * 解析缺曠工作表的列。
 * @param {Array<Array<any>>} rows 工作表儲存格（第一維為列）
 * @param {{ date1904?: boolean, fileName?: string, sheetName?: string, fillDown?: boolean, headers?: object, skips?: string[] }} [opts]
 *   fillDown＝學號、座號、姓名都空白的列沿用上一列（合併儲存格；要使用者勾了才做，#318）
 *   headers＝欄名規則、skips＝略過開頭是這些字的列（#319）
 */
export function parseAttendanceRows(rows, opts = {}) {
  const h = findHeader(rows, opts.headers);
  if (!h) throw columnsError('看不出缺曠記錄的欄位：需要「日期」「學號或座號」與節次欄（o、一～九）', headerCandidate(rows, { headers: opts.headers }), rows);
  const { headerRow, cols, periodCols, used } = h;
  const skips = opts.skips ?? [];
  const ruleSkipped = [];   // 照略過列規則略過的：{ row, match }
  const ruleKept = [];      // 開頭符合、但看起來是缺曠資料而沒有略過：{ row, match, why: 'leave'|'data' }
  const headDate = cleanHeader(rows[headerRow][cols.date]);
  const anomalies = [];
  const add = (a) => anomalies.push(a);
  const rules = normalizeRules();
  const missingPeriods = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((p) => !(p in periodCols));
  if (missingPeriods.length) add({ code: 'missing_period_columns', severity: missingPeriods.some((p) => rules.countedPeriods.includes(p)) ? 'error' : 'warning', message: `檔案沒有第 ${missingPeriods.join('、')} 節欄位` });
  /** 會影響 1/3 判定的格：計入節次裡，計入的假別或不認得的代碼 */
  const matters = ({ period, text }) => { const { type } = classifyCode(text); return rules.countedPeriods.includes(period) && (!type || rules.countedTypes.includes(type)); };

  const students = new Map();
  const records = [];
  const firstCell = new Map(); // 學生|日期|節次 → 第一筆
  const firstRowOfDay = new Map(); // 學生|日期 → 第一列
  const invalidRows = [];
  const lostRows = []; // 無效列裡會影響判定的格：[{ row, date（看不懂＝null）, student（看不出是誰＝null）, className, cells }]
  const rowDates = []; // 每個可採用的資料列（含沒有任何假別的列）：多份匯入依日期範圍合併時用
  let blankRows = 0, droppedCells = 0, dataRows = 0, rawCells = 0, skippedCells = 0;
  const get = (row, f) => (cols[f] == null ? '' : cellText(row[cols[f]]));
  const cleaned = { header: tally(), value: tally(), date: tally(), skipped: { n: 0, rows: [] } };
  for (const c of Object.values(cols)) { const from = cellText(rows[headerRow][c]); if (cleanHeader(from) !== from) note(cleaned.header, from, cleanHeader(from)); }
  const merged = [];   // 學號、座號、姓名都空白、可以沿用上一列的列：{ row, from }
  let previous = null;   // 上一筆讀得出是誰的列

  for (let i = headerRow + 1; i < rows.length; i++) {
    const row = rows[i] ?? [];
    const excelRow = i + 1;
    const leaveCells = Object.entries(periodCols)
      .map(([p, c]) => ({ period: Number(p), text: cellText(row[c]) }))
      .filter((x) => x.text !== '');
    if (row.every((v) => cellText(v) === '')) { blankRows++; continue; }
    const rawDate = cols.date == null ? null : row[cols.date];
    const date = rawDate == null || rawDate === '' ? null : parseAttendanceDate(rawDate, opts.date1904);
    // 換頁重複的標題列、頁尾（合計、製表、列印）：不是資料
    if (!date && (COLUMN_ALIASES.date.includes(cleanHeader(rawDate)) || (headDate && cleanHeader(rawDate) === headDate) || isFooterRow(row))) {
      skippedCells += leaveCells.length;
      if (previous?.last === excelRow - 1) previous.last = excelRow;
      cleaned.skipped.n++;
      cleaned.skipped.rows.push(excelRow);
      continue;
    }
    // 使用者的略過列規則（#319）：節次欄有假別的列一律不略過；有學號（座號）又有日期的列是資料，也不略過
    const lead = skips.length ? leadText(row) : '';
    const match = lead ? skips.find((m) => lead.startsWith(m)) : null;
    if (match) {
      const data = !!date && !!(cleanStudentNo(get(row, 'studentNo')) || cleanText(get(row, 'seat')));
      if (leaveCells.length || data) ruleKept.push({ row: excelRow, match, why: leaveCells.length ? 'leave' : 'data' });
      else {
        if (previous?.last === excelRow - 1) previous.last = excelRow;
        ruleSkipped.push({ row: excelRow, match });
        continue;
      }
    }
    dataRows++;
    rawCells += leaveCells.length;
    let studentNo = cleanStudentNo(get(row, 'studentNo'));
    if (studentNo !== get(row, 'studentNo')) note(cleaned.value, get(row, 'studentNo'), studentNo);
    let seat = cleanText(get(row, 'seat'));
    if (seat !== get(row, 'seat')) note(cleaned.value, get(row, 'seat'), seat);
    let classCode = get(row, 'classCode');
    let className = get(row, 'className');
    let name = get(row, 'name');
    // 班名「高１甲」對名單時才換（src/import/clean.js），這裡只記下來給預覽看
    const shownClass = className || classCode;
    if (cleanClassName(cleanText(shownClass)) !== shownClass) note(cleaned.value, shownClass, cleanClassName(cleanText(shownClass)));
    if (date && typeof rawDate === 'string') { const t = cleanDateText(rawDate); if (t !== cleanText(rawDate)) note(cleaned.date, rawDate.trim(), t); }
    let carried = null;   // 這一列空白、上一列是誰
    // 合併儲存格只會是緊接著的列，班級欄有寫就要和上一列相同
    if (!studentNo && !seat && !name && previous?.last === excelRow - 1 && (!classCode || classCode === previous.classCode) && (!className || className === previous.className)) {
      previous.last = excelRow;
      if (leaveCells.length) {
        merged.push({ row: excelRow, from: previous });
        if (opts.fillDown) ({ studentNo, seat, name } = previous), (classCode ||= previous.classCode), (className ||= previous.className);
        else carried = previous;
      }
    }
    const key = studentNo || (seat ? `${classCode || className}#${seat}` : '');
    if (key) previous = { key, classCode, className, seat, studentNo, name, last: excelRow };
    const problems = [];
    if (!key) problems.push(carried ? '學號、座號、姓名空白（可能是合併儲存格），沒有勾「沿用上一列」' : '沒有學號也沒有座號');
    if (!date) problems.push(`日期「${cellText(rawDate)}」看不懂`);
    if (problems.length) {
      invalidRows.push(excelRow);
      droppedCells += leaveCells.length;
      const cells = leaveCells.filter(matters).map(({ period, text }) => ({ period, code: text }));
      const { last: _, ...above } = carried ?? {};
      const owner = key ? { key, classCode, className, seat, studentNo, name } : carried ? above : null;
      if (cells.length) lostRows.push({ row: excelRow, date, className: className || classCode, cells, student: owner, ...(!key && carried ? { why: 'merged' } : {}) });
      // 沒有假別的無法採用列可以記成「頁尾，略過」
      const footer = !leaveCells.length && leadText(row).length >= 2 ? { footer: leadText(row) } : {};
      add({ code: !key ? 'missing_student' : 'invalid_date', severity: 'error', row: excelRow, ...footer, ...(!owner && cells.length ? { ask: true } : {}), message: `第 ${excelRow} 列：${problems.join('；')}，這列的 ${leaveCells.length} 格假別無法採用${cells.length ? (owner ? '；這位學生的各科會暫停判定' : '；不知道要算給誰') : ''}` });
      continue;
    }
    rowDates.push({ studentKey: key, date, row: excelRow, registered: cols.registered == null ? null : parseAttendanceDate(row[cols.registered], opts.date1904) });
    const info = { key, classCode, className, seat, studentNo, name, homeroomTeacher: get(row, 'teacher') };
    const known = students.get(key);
    if (!known) students.set(key, { ...info, rows: 1 });
    else {
      known.rows++;
      const diff = ['name', 'seat', 'classCode', 'className'].filter((f) => info[f] && known[f] && info[f] !== known[f]);
      if (diff.length) add({ code: 'student_info_conflict', severity: 'warning', row: excelRow, studentKey: key, message: `第 ${excelRow} 列：學號 ${key} 的${diff.map((f) => ({ name: '姓名', seat: '座號', classCode: '班級', className: '班級名稱' })[f]).join('、')}與前面的列不同` });
    }

    const wdText = get(row, 'weekday');
    const wd = weekdayOf(date);
    if (wdText && parseWeekday(wdText) !== wd) add({ code: 'weekday_mismatch', severity: 'warning', row: excelRow, studentKey: key, date, message: `第 ${excelRow} 列：${date} 是星期${'一二三四五六日'[wd - 1]}，檔案寫「${wdText}」` });
    if (wd >= 6) add({ code: 'weekend_date', severity: 'warning', row: excelRow, studentKey: key, date, message: `第 ${excelRow} 列：${date} 是週末` });
    const dayKey = `${key}|${date}`;
    if (firstRowOfDay.has(dayKey)) add({ code: 'duplicate_row', severity: 'info', row: excelRow, studentKey: key, date, message: `第 ${excelRow} 列：同一位學生 ${date} 已在第 ${firstRowOfDay.get(dayKey)} 列出現` });
    else firstRowOfDay.set(dayKey, excelRow);
    if (!leaveCells.length) add({ code: 'empty_row', severity: 'info', row: excelRow, studentKey: key, date, message: `第 ${excelRow} 列：${date} 沒有任何假別` });

    for (const { period, text } of leaveCells) {
      const { type, label } = classifyCode(text);
      const rec = {
        id: `${excelRow}-${period}`, row: excelRow, studentKey: key, date, weekday: wd, week: get(row, 'week'),
        period, code: text, type, typeLabel: label, registered: cols.registered == null ? null : (parseAttendanceDate(row[cols.registered], opts.date1904) ?? cellText(row[cols.registered])),
        duplicate: false, duplicateOfRow: null,
      };
      if (!type) add({ code: 'unknown_code', severity: 'error', row: excelRow, studentKey: key, date, period, message: `第 ${excelRow} 列 ${date} 第${period}節：假別「${text}」無法辨識（已完整記錄，不計入）` });
      const ck = `${key}|${date}|${period}`;
      const first = firstCell.get(ck);
      if (first) {
        rec.duplicate = true;
        rec.duplicateOfRow = first.row;
        const same = first.code === text;
        add({ code: same ? 'duplicate_cell' : 'conflicting_cell', severity: same ? 'warning' : 'error', row: excelRow, studentKey: key, date, period,
          message: `第 ${excelRow} 列 ${date} 第${period}節：與第 ${first.row} 列重複（${first.code}／${text}），以第 ${first.row} 列為準` });
      } else firstCell.set(ck, rec);
      records.push(rec);
    }
  }
  if (cols.studentNo == null) add({ code: 'no_student_no_column', severity: 'warning', message: '沒有認到「學號」欄，改用班級＋座號對名單，無法核對學號' });
  if (blankRows) add({ code: 'blank_rows', severity: 'info', message: `略過 ${blankRows} 列空白列` });
  const classes = [...new Set([...students.values()].map((s) => s.className || s.classCode).filter(Boolean))];
  if (classes.length > 1) add({ code: 'multiple_classes', severity: 'info', message: `檔案含 ${classes.length} 個班級：${classes.join('、')}` });
  const dates = records.map((r) => r.date).sort();
  return {
    format: 'attendance-xls',
    fileName: opts.fileName ?? null,
    sheetName: opts.sheetName ?? null,
    headerRow: headerRow + 1,
    columns: cols,
    periodColumns: periodCols,
    classes,
    students: [...students.values()],
    records,
    rowDates,
    dateRange: dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null,
    stats: { dataRows, blankRows, invalidRows: invalidRows.length, rawCells, droppedCells, skippedCells, records: records.length, duplicates: records.filter((r) => r.duplicate).length },
    cleaned,
    usedHeaders: used,
    ruleSkipped,
    ruleKept,
    merged,
    invalidRows,
    lostRows,
    anomalies,
  };
}

/**
 * 第一張工作表補上「只有後面的工作表才有」的欄（例如第一張寫「班級」、第二張寫「班級名稱」），接起來時才不會遺失。
 * 補在最右邊，標題列寫欄名：存檔只留原始格子，之後重新解析、路徑 B 都照標題列讀。
 */
function widenFirst(sheets) {
  const [first, ...rest] = sheets;
  const extra = [...new Set(rest.flatMap((sh) => Object.keys(sh.header.cols)))].filter((f) => !(f in first.header.cols));
  if (!extra.length) return first;
  const { headerRow } = first.header;
  const width = first.rows.reduce((n, row) => Math.max(n, row?.length ?? 0), 0);
  const head = Array.from({ length: width }, (_, c) => first.rows[headerRow][c] ?? null);
  const cols = { ...first.header.cols };
  extra.forEach((f, i) => { cols[f] = width + i; head[width + i] = COLUMN_ALIASES[f][0]; });
  return { ...first, rows: first.rows.map((row, i) => (i === headerRow ? head : row)), header: { ...first.header, cols } };
}

/** 隱藏的列、有刪除線的格：照樣計入，但要使用者確認（可能是篩選，也可能是已作廢的紀錄） */
function doubtfulCells(sheets, startOf) {
  const hidden = [];
  const struck = [];
  sheets.forEach((sh, i) => {
    const cols = Object.values(sh.header.periodCols);
    const filled = (r) => cols.filter((c) => cellText(sh.rows[r]?.[c]) !== '');
    const at = (r) => startOf[i] + r - sh.header.headerRow - 1;
    for (const r of sh.hiddenRows ?? []) if (r > sh.header.headerRow && filled(r).length) hidden.push(at(r));
    const rows = new Set([...(sh.struck ?? [])].map((k) => Number(k.split(',')[0])));
    for (const r of rows) if (r > sh.header.headerRow && filled(r).some((c) => sh.struck.has(`${r},${c}`))) struck.push(at(r));
  });
  const list = (rows) => `第 ${rows.sort((a, b) => a - b).slice(0, 10).join('、')} 列${rows.length > 10 ? `等 ${rows.length} 列` : ''}`;
  return [
    ...(hidden.length ? [{ code: 'hidden_row', severity: 'warning', ask: true, message: `${list(hidden)}在 Excel 裡是隱藏的（可能只是篩選過），裡面的假別照樣計入` }] : []),
    ...(struck.length ? [{ code: 'struck_cell', severity: 'warning', ask: true, message: `${list(struck)}有劃刪除線的假別（可能已作廢），照樣計入；已作廢的請先從檔案刪掉再匯入` }] : []),
  ];
}

/** 第二張以後的工作表接到第一張後面：依欄名對到第一張的欄位位置；少了日期、學號、座號或節次欄就回傳 null */
function alignSheet(first, sh) {
  const need = { ...first.cols, ...Object.fromEntries(Object.entries(first.periodCols).map(([p, c]) => [`p${p}`, c])) };
  const have = { ...sh.header.cols, ...Object.fromEntries(Object.entries(sh.header.periodCols).map(([p, c]) => [`p${p}`, c])) };
  const key = (f) => /^p\d$/.test(f) || ['date', 'studentNo', 'seat'].includes(f);
  if ([...Object.keys(need), ...Object.keys(have)].some((f) => key(f) && !(f in need && f in have))) return null;
  return sh.rows.slice(sh.header.headerRow + 1).map((row) => {
    const out = [];
    for (const [f, c] of Object.entries(need)) out[c] = f in have ? (row ?? [])[have[f]] ?? null : null;
    return Array.from(out, (v) => v ?? null);
  });
}

/** 活頁簿裡有沒有缺曠格式的工作表（分辨檔案種類用） */
export const hasAttendanceSheet = (wb, headers = {}) => wb.sheets.some((s) => findHeader(s.rows, headers));
/** 欄名認不出來、但節次欄很完整（o、一～九）：也當缺曠檔，預覽時讓使用者指定欄位。七節起算，避免把只有星期一～五的表當成缺曠 */
export const looksLikeAttendance = (wb) => wb.sheets.some((s) => headerCandidate(s.rows, { min: 7 }));

/** 依內容分辨 .xls 與 .xlsx／.xlsm，讀成同一種形狀的活頁簿（只有原始格子，和任何設定無關）；讀不了就丟出錯誤 */
export async function readAttendanceWorkbook(data, opts = {}) {
  const bytes = toBytes(data);
  if (isZip(bytes)) return readAttendanceXlsx(bytes);
  // 設了密碼的 .xlsx 外層是舊版 Office 的容器，裡面沒有活頁簿
  if (isCfb(bytes) && openCfb(bytes).names.includes('EncryptedPackage')) throw new Error('這個 Excel 檔設了密碼。請用 Excel 開啟、移除密碼後存檔，再匯入');
  return readXls(bytes, opts);
}

const isZip = (b) => b[0] === 0x50 && b[1] === 0x4b;

/** 缺曠 .xlsx 一張工作表最多幾列：超過就說明，不默默少讀 */
const MAX_XLSX_ROWS = 200000;

/** 讀 .xls 檔並解析缺曠工作表 */
export function parseAttendanceXls(data, opts = {}) {
  return parseAttendanceWorkbook(readXls(data, opts), opts);
}

/** .xlsx／.xlsm → 和 readXls 相同形狀的活頁簿 */
async function readAttendanceXlsx(bytes) {
  const { date1904, sheets } = await readXlsx(bytes, { typed: true, maxRows: MAX_XLSX_ROWS });
  // Excel 把 Big5 造字存成私用區字元：和 .xls 一樣提醒逐字核對
  const extendedText = new Set(sheets.flatMap((s) => s.rows.flat()).filter((v) => typeof v === 'string' && /[\uE000-\uF8FF\uFFFD]/.test(v)).map((v) => v.trim()));
  return { biff: null, codepage: null, date1904, sheets, extendedText };
}

/**
 * 讀缺曠檔（.xls、.xlsx、.xlsm；依內容分辨，不看副檔名）。同一份內容存成哪一種，解析結果相同。
 * @param {ArrayBuffer|Uint8Array} data
 */
export async function parseAttendanceFile(data, opts = {}) {
  return parseAttendanceWorkbook(await readAttendanceWorkbook(data, opts), opts);
}

/**
 * 有好幾張缺曠工作表時全部接成一張讀（只讀第一張會漏掉其他班或後半段）；欄位對不起來的不猜，整份不匯入並說明原因。
 */
export function parseAttendanceWorkbook(wb, opts = {}) {
  const found = wb.sheets.map((sh) => ({ ...sh, header: findHeader(sh.rows, opts.headers) })).filter((sh) => sh.header);
  if (!found.length) {
    const sheet = wb.sheets.find((s) => !s.hidden && headerCandidate(s.rows, { headers: opts.headers }));
    throw columnsError('檔案裡沒有缺曠記錄格式的工作表（需要「日期」「學號或座號」與節次欄）', sheet && headerCandidate(sheet.rows, { headers: opts.headers }), sheet?.rows);
  }
  // 隱藏的工作表多半是舊稿或備份：和名單匯入一樣不讀，並寫明
  const hiddenSheets = found.filter((sh) => sh.hidden).map((sh) => `「${sh.name}」`).join('、');
  const sheets = found.filter((sh) => !sh.hidden);
  if (!sheets.length) throw new Error(`缺曠記錄都在隱藏的工作表（${hiddenSheets}）。請在 Excel 取消隱藏、存檔後再匯入`);
  const sheetCells = sheets.length > 1 ? sheets.reduce((n, sh) => n + countLeaveCells(sh.rows, opts), 0) : null;
  const used = Object.assign({}, ...sheets.map((sh) => sh.header.used));
  sheets[0] = widenFirst(sheets);
  let rows = sheets[0].rows;
  const parts = [];
  const startOf = [sheets[0].header.headerRow + 2];   // 各工作表第一筆資料在接好後的列號
  for (const sh of sheets.slice(1)) {
    const more = alignSheet(sheets[0].header, sh);
    if (!more) throw new Error(`工作表「${sheets[0].name}」和「${sh.name}」都是缺曠記錄，但欄位不同，無法一起讀。請刪掉不要的工作表，或分開存成兩個檔再匯入`);
    parts.push(`「${sh.name}」從第 ${rows.length + 1} 列起`);
    startOf.push(rows.length + 1);
    rows = [...rows, ...more];
  }
  const preview = parseAttendanceRows(rows, { ...opts, date1904: wb.date1904, sheetName: sheets.map((s) => s.name).join('、') });
  if (parts.length) preview.anomalies.unshift({ code: 'multiple_sheets', severity: 'info', message: `檔案有 ${sheets.length} 張缺曠工作表，已接在一起讀：「${sheets[0].name}」之後，${parts.join('、')}（下面的列號是接起來後的列號）` });
  preview.anomalies.unshift(...doubtfulCells(sheets, startOf));
  if (hiddenSheets) preview.anomalies.unshift({ code: 'hidden_sheet', severity: 'warning', message: `${hiddenSheets}是隱藏的工作表，沒有讀。裡面若有要用的缺曠，請取消隱藏、存檔後再匯入` });
  const odd = preview.students.filter((s) => wb.extendedText.has(s.name));
  if (odd.length) preview.anomalies.unshift({ code: 'name_extended_chars', severity: 'warning', message: `${odd.map((s) => (s.seat ? `座號 ${s.seat}` : `學號 ${s.studentNo}`)).join('、')} 的姓名含 Big5 擴充字或造字，顯示的字可能不對。請逐字核對：用缺曠檔建名單時可直接改正，或到第 1 步改，改一次就記住`,
    students: odd.map((s) => ({ studentNo: s.studentNo, seat: s.seat, name: s.name, className: s.className })) });
  const headers = { ...used, ...preview.usedHeaders };
  preview.usedHeaders = headers;
  const skips = [...new Set([...preview.ruleSkipped, ...preview.ruleKept].map((x) => x.match))];
  return { workbook: { biff: wb.biff, codepage: wb.codepage, date1904: wb.date1904 }, rows, preview, sheetCells, headers, skips };
}

/**
 * 一次完成：解析 → 彙總（路徑 A）→ 從原始格子獨立重算核對（路徑 B）。
 * verification.ok 為 false 時，畫面與報表不得顯示計入數字，也不能交給每科計算。
 * @param {{ rows, preview, workbook?, date1904? }} parsed parseAttendanceXls 的結果，或 { rows, preview: parseAttendanceRows(rows), date1904? }
 */
export function analyzeAttendance(parsed, rules = {}) {
  const R = normalizeRules(rules);
  const attendance = buildAttendance(parsed.preview, R);
  const verification = verifyAttendance(parsed.rows, parsed.preview, attendance, R, !!(parsed.workbook?.date1904 ?? parsed.date1904), { sheetCells: parsed.sheetCells, fillDown: !!parsed.fillDown, headers: parsed.headers, skips: parsed.skips });
  for (const s of attendance.students) s.verified = verification.studentOk[s.student.key] === true;
  return { preview: parsed.preview, attendance, verification, rules: R };
}
