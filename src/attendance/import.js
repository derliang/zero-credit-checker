// 缺曠記錄匯入：學校系統匯出的 .xls（一列＝某生某天，第 0～9 節各一格放假別字）。
// 欄位：班級、班級名稱、座號、學號、姓名、導師姓名、日期（Excel 序號）、週別、星期、o（第0節）、一～九、登錄日期。
// 結果是「待確認預覽」：每筆記錄附來源列號，所有異常列在 anomalies，不會靜默丟掉任何一格。
import { readXls, excelSerialToIso } from './xls.js';
import { toHalfWidth, parseWeekday } from '../import/common.js';
import { isValidDate, toDayNumber } from '../date.js';
import { classifyCode, buildAttendance, normalizeRules } from './engine.js';
import { verifyAttendance } from './verify.js';

const COLUMN_ALIASES = {
  classCode: ['班級', '班級代碼', '班級代號'],
  className: ['班級名稱'],
  seat: ['座號'],
  studentNo: ['學號'],
  name: ['姓名', '學生姓名'],
  teacher: ['導師姓名', '導師'],
  date: ['日期', '缺曠日期', '請假日期'],
  week: ['週別', '週次'],
  weekday: ['星期'],
  registered: ['登錄日期', '登錄時間'],
};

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
  const t = toHalfWidth(v).trim().replace(/[年月.\-]/g, '/').replace(/日$/, '');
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

/** 找標頭列：含「日期」且至少一個節次欄、且有學號或座號 */
export function findHeader(rows) {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const cells = (rows[i] ?? []).map(cellText);
    const cols = {};
    for (const [field, names] of Object.entries(COLUMN_ALIASES)) {
      const idx = cells.findIndex((c) => names.includes(c));
      if (idx >= 0) cols[field] = idx;
    }
    const periodCols = {};
    cells.forEach((c, idx) => {
      const p = periodFromHeader(c);
      if (p != null && !(p in periodCols) && !Object.values(cols).includes(idx)) periodCols[p] = idx;
    });
    if (cols.date != null && Object.keys(periodCols).length && (cols.studentNo != null || cols.seat != null)) {
      return { headerRow: i, cols, periodCols };
    }
  }
  return null;
}

/**
 * 解析缺曠工作表的列。
 * @param {Array<Array<any>>} rows 工作表儲存格（第一維為列）
 * @param {{ date1904?: boolean, fileName?: string, sheetName?: string }} [opts]
 */
export function parseAttendanceRows(rows, opts = {}) {
  const h = findHeader(rows);
  if (!h) throw new Error('看不出缺曠記錄的欄位：需要「日期」「學號或座號」與節次欄（o、一～九）');
  const { headerRow, cols, periodCols } = h;
  const anomalies = [];
  const add = (a) => anomalies.push(a);
  const missingPeriods = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((p) => !(p in periodCols));
  if (missingPeriods.length) add({ code: 'missing_period_columns', severity: 'warning', message: `檔案沒有第 ${missingPeriods.join('、')} 節欄位` });

  const students = new Map();
  const records = [];
  const firstCell = new Map(); // 學生|日期|節次 → 第一筆
  const firstRowOfDay = new Map(); // 學生|日期 → 第一列
  const invalidRows = [];
  const rowDates = []; // 每個可採用的資料列（含沒有任何假別的列）：多份匯入依日期範圍合併時用
  let blankRows = 0, droppedCells = 0, dataRows = 0, rawCells = 0;
  const get = (row, f) => (cols[f] == null ? '' : cellText(row[cols[f]]));

  for (let i = headerRow + 1; i < rows.length; i++) {
    const row = rows[i] ?? [];
    const excelRow = i + 1;
    const leaveCells = Object.entries(periodCols)
      .map(([p, c]) => ({ period: Number(p), text: cellText(row[c]) }))
      .filter((x) => x.text !== '');
    if (row.every((v) => cellText(v) === '')) { blankRows++; continue; }
    dataRows++;
    rawCells += leaveCells.length;
    const studentNo = get(row, 'studentNo');
    const seat = get(row, 'seat');
    const classCode = get(row, 'classCode');
    const className = get(row, 'className');
    const key = studentNo || (seat ? `${classCode || className}#${seat}` : '');
    const rawDate = cols.date == null ? null : row[cols.date];
    const date = rawDate == null || rawDate === '' ? null : parseAttendanceDate(rawDate, opts.date1904);
    const problems = [];
    if (!key) problems.push('沒有學號也沒有座號');
    if (!date) problems.push(`日期「${cellText(rawDate)}」看不懂`);
    if (problems.length) {
      invalidRows.push(excelRow);
      droppedCells += leaveCells.length;
      add({ code: !key ? 'missing_student' : 'invalid_date', severity: 'error', row: excelRow, message: `第 ${excelRow} 列：${problems.join('；')}，這列的 ${leaveCells.length} 格假別無法採用` });
      continue;
    }
    rowDates.push({ studentKey: key, date, row: excelRow });
    const info = { key, classCode, className, seat, studentNo, name: get(row, 'name'), homeroomTeacher: get(row, 'teacher') };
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
    stats: { dataRows, blankRows, invalidRows: invalidRows.length, rawCells, droppedCells, records: records.length, duplicates: records.filter((r) => r.duplicate).length },
    invalidRows,
    anomalies,
  };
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

/**
 * 讀 .xls 檔並解析缺曠工作表。有好幾張缺曠工作表時全部接成一張讀（只讀第一張會漏掉其他班或後半段）；
 * 欄位對不起來的不猜，整份不匯入並說明原因。
 */
export function parseAttendanceXls(data, opts = {}) {
  const wb = readXls(data, opts);
  const sheets = wb.sheets.map((sh) => ({ ...sh, header: findHeader(sh.rows) })).filter((sh) => sh.header);
  if (!sheets.length) throw new Error('檔案裡沒有缺曠記錄格式的工作表（需要「日期」「學號或座號」與節次欄）');
  let rows = sheets[0].rows;
  const parts = [];
  for (const sh of sheets.slice(1)) {
    const more = alignSheet(sheets[0].header, sh);
    if (!more) throw new Error(`工作表「${sheets[0].name}」和「${sh.name}」都是缺曠記錄，但欄位不同，無法一起讀。請刪掉不要的工作表，或分開存成兩個檔再匯入`);
    parts.push(`「${sh.name}」從第 ${rows.length + 1} 列起`);
    rows = [...rows, ...more];
  }
  const preview = parseAttendanceRows(rows, { ...opts, date1904: wb.date1904, sheetName: sheets.map((s) => s.name).join('、') });
  if (parts.length) preview.anomalies.unshift({ code: 'multiple_sheets', severity: 'info', message: `檔案有 ${sheets.length} 張缺曠工作表，已接在一起讀：「${sheets[0].name}」之後，${parts.join('、')}（下面的列號是接起來後的列號）` });
  const odd = preview.students.filter((s) => wb.extendedText.has(s.name));
  if (odd.length) preview.anomalies.unshift({ code: 'name_extended_chars', severity: 'warning', message: `${odd.map((s) => (s.seat ? `座號 ${s.seat}` : `學號 ${s.studentNo}`)).join('、')} 的姓名含 Big5 擴充字或造字，顯示的字可能不對。請逐字核對：用缺曠檔建名單時可直接改正，或到第 1 步改，改一次就記住`,
    students: odd.map((s) => ({ studentNo: s.studentNo, seat: s.seat, name: s.name, className: s.className })) });
  return { workbook: { biff: wb.biff, codepage: wb.codepage, date1904: wb.date1904 }, rows, preview };
}

/**
 * 一次完成：解析 → 彙總（路徑 A）→ 從原始格子獨立重算核對（路徑 B）。
 * verification.ok 為 false 時，畫面與報表不得顯示計入數字，也不能交給每科計算。
 * @param {{ rows, preview, workbook?, date1904? }} parsed parseAttendanceXls 的結果，或 { rows, preview: parseAttendanceRows(rows), date1904? }
 */
export function analyzeAttendance(parsed, rules = {}) {
  const R = normalizeRules(rules);
  const attendance = buildAttendance(parsed.preview, R);
  const verification = verifyAttendance(parsed.rows, parsed.preview, attendance, R, !!(parsed.workbook?.date1904 ?? parsed.date1904));
  for (const s of attendance.students) s.verified = verification.studentOk[s.student.key] === true;
  return { preview: parsed.preview, attendance, verification, rules: R };
}
