// 學生名單檔匯入：.xlsx、.xls、.csv／.tsv／.txt、Word 或文字型 PDF 裡的表格。
// 支援兩種版面：
//   一、一般清單：標題列有「姓名」和「學號」或「座號」（可另有「班級」欄）
//   二、各班並排：標題列寫班名（放在學號欄上方），右邊依序是座號、姓名，一張工作表放多個班
// 讀不準的列不猜：列出工作表、第幾列和原因。帳號、信箱等其他欄位不讀。
import { openZip } from './zip.js';
import { readXlsx } from './xlsx.js';
import { readDocx, tableGrid } from './docx.js';
import { readXls } from '../attendance/xls.js';
import { isCfb } from '../attendance/cfb.js';
import { classKey, toHalfWidth } from './common.js';
import { HEADERS, cleanHeader, cleanStudentNo, cleanText, cleanClassName, isFooterRow, freeColumns, tally, noteClean, rosterWarnings } from './clean.js';

const flat = (v) => cleanText(v).replace(/\s+/g, '');
/** 班名用：「高１甲」→「高一甲」 */
const klass = (v) => cleanClassName(flat(v));
const tidy = (v) => String(v ?? '').replace(/[\s\u3000]+/g, ' ').trim();
/** 「高一甲」「高一甲班」「高三12」。只認高中部與國中部的寫法，其他不猜 */
const CLASS_RE = /^[高初國][一二三][^\s/／()（）:：,，、]{1,2}班?$/;
const JUNIOR_RE = /^[初國]/;
const ID_RE = /^[A-Za-z]?\d{4,10}$/;
const SEAT_RE = /^\d{1,2}$/;
const HEAD = { className: ['班級', ...HEADERS.className], seat: HEADERS.seat, studentNo: HEADERS.studentNo, name: HEADERS.name };
const HEADER_ROWS = 10;
const nameLike = (v) => !!v && !/[0-9@]/.test(flat(v)) && flat(v).length <= 30;

/** 使用者指定的欄（USER_FIELDS 的代號）→ 名單的欄；名單沒有日期欄 */
const USER_COLUMN = { studentNo: 'studentNo', seat: 'seat', name: 'name', cls: 'className' };

/** 一列標題認得哪些欄；headers＝欄名規則 { 欄名: 欄位代號 }（#319），內建名稱認不到的欄位才用 */
function listColumns(row, headers) {
  const cells = Array.from(row ?? [], cleanHeader);
  const cols = {};
  cells.forEach((t, c) => {
    for (const [field, names] of Object.entries(HEAD)) if (cols[field] == null && names.includes(t)) cols[field] = c;
  });
  const used = {};
  for (const [title, field] of Object.entries(headers)) {
    const target = USER_COLUMN[field];
    if (!target || cols[target] != null) continue;
    const taken = new Set(Object.values(cols));
    const c = cells.findIndex((t, i) => t === title && !taken.has(i));
    if (c >= 0) { cols[target] = c; used[title] = field; }
  }
  return { cols, used };
}

/** 一般清單的標題列：找到「姓名」＋（學號或座號） */
function listHeader(rows, headers) {
  for (let r = 0; r < Math.min(rows.length, HEADER_ROWS); r++) {
    const { cols, used } = listColumns(rows[r], headers);
    if (cols.name != null && (cols.studentNo != null || cols.seat != null)) return { row: r, cols, used };
  }
  return null;
}

/**
 * 看起來是名單、但有欄名認不出來（#319）：認得的欄最多的那一列（至少兩格有字、沒有純數字、底下有資料）。
 * known＝內建認得幾欄。找不到回傳 null。
 */
function rosterCandidate(rows, headers) {
  let best = null;
  for (let r = 0; r < Math.min(rows.length - 1, HEADER_ROWS); r++) {
    const texts = (rows[r] ?? []).map(flat).filter(Boolean);
    if (texts.length < 2 || texts.some((t) => /^\d+$/.test(t)) || !(rows[r + 1] ?? []).some((v) => flat(v))) continue;
    const { cols } = listColumns(rows[r], headers);
    const known = Object.keys(cols).length;
    if (!best || known > best.known) best = { headerRow: r, cols, known };
  }
  return best && { ...best, free: freeColumns(rows, best.headerRow, Object.values(best.cols)), sample: rows };
}

/** 各班並排的標題列：班名那一欄底下是學號 */
function blockHeader(rows) {
  for (let r = 0; r < Math.min(rows.length, HEADER_ROWS); r++) {
    const at = [];
    (rows[r] ?? []).forEach((v, c) => { if (CLASS_RE.test(klass(v))) at.push({ c, name: klass(v) }); });
    const below = (c) => rows.slice(r + 1, r + 8).filter((x) => ID_RE.test(cleanStudentNo(x?.[c]))).length;
    if (at.some((b) => below(b.c) >= 1)) return { row: r, blocks: at };
  }
  return null;
}

/** 這一塊裡，座號和姓名在哪一欄（看內容，標題格常常是空的） */
function blockColumns(rows, from, start, end) {
  const data = rows.slice(from);
  const share = (c, test) => {
    const values = data.map((x) => flat(x?.[c])).filter(Boolean);
    return values.length ? values.filter(test).length / values.length : 0;
  };
  let seat = null;
  let name = null;
  for (let c = start + 1; c < end; c++) {
    if (seat == null && share(c, (v) => SEAT_RE.test(v)) >= 0.6) seat = c;
    else if (name == null && share(c, (v) => nameLike(v) && v.length >= 2) >= 0.6) name = c;
  }
  return { studentNo: start, seat, name };
}

/** 一列 → 一位學生；讀不準回傳 { reason } */
function readStudent(row, cols) {
  const studentNo = cols.studentNo != null ? cleanStudentNo(row[cols.studentNo]) : '';
  const seatText = cols.seat != null ? flat(row[cols.seat]).replace(/號$/, '') : '';
  const name = cols.name != null ? tidy(row[cols.name]) : '';
  if (!studentNo && !seatText && !name) return null;
  if (/^(合計|總計|小計|人數|共計|備註|導師)/.test(flat(name || studentNo))) return null;
  if (!name) return studentNo ? { reason: `學號 ${studentNo} 沒有姓名` } : { reason: `只有座號 ${seatText}，沒有學號和姓名（空號）`, vacant: true, seat: Number(seatText) || null };
  if (!nameLike(name)) return { reason: `姓名欄的內容「${name}」不像姓名` };
  if (studentNo && !ID_RE.test(studentNo)) return { reason: `學號「${studentNo}」看不懂` };
  if (seatText && !SEAT_RE.test(seatText)) return { reason: `座號「${seatText}」看不懂` };
  if (!studentNo && !seatText) return { reason: `「${name}」沒有學號也沒有座號` };
  return { student: { studentNo, seat: seatText ? Number(seatText) || null : null, name } };
}

/**
 * 各工作表的儲存格 → 名單。
 * @param {Array<{ name: string, rows: any[][], struck?: Set<string>, hiddenRows?: number[], hidden?: boolean }>} sheets
 * @returns {{ classes: Array<{ name: string|null, classKey: string|null, sheet: string, students: Array<{ studentNo, seat, name }> }>,
 *             problems: Array<{ where: string, reason: string }>, notes: string[],
 *             warnings: Array<{ classKey: string|null, text: string }>, cleaned: object,
 *             unknown: Array<{ writing: string, sheet: string, students: Array<{ studentNo, seat, name }> }> }}
 *   unknown＝班級欄認不出的班與那些列的學生：沒有算進 classes，要靠班名對應（#319）指到某一班才匯入
 *   headers＝用到的欄名規則；unread＝看起來是名單、欄名認不出來而沒讀的工作表（給使用者指定欄位）
 */
export function rosterFromSheets(sheets, { headers = {} } = {}) {
  const usedHeaders = {};
  const unread = [];
  const classes = new Map();
  const problems = [];
  const notes = [];
  const seenNo = new Map();
  const strangers = new Map();   // 認不出的班名 → 那些列的學生
  const cleaned = { header: tally(), value: tally(), skipped: { n: 0, rows: [] } };
  let junior = 0;
  const skip = (label, r) => { cleaned.skipped.n++; cleaned.skipped.rows.push(`${label}第 ${r + 1} 列`); };
  // 一列裡改過寫法的格子（預覽的「已自動整理」）
  const noteRow = (row, cols) => {
    for (const [field, fn] of [['studentNo', cleanStudentNo], ['seat', cleanText], ['className', (v) => cleanClassName(cleanText(v))]]) {
      const c = cols[field];
      if (c == null) continue;
      const from = String(row[c] ?? '').trim();
      if (from && fn(from) !== from) noteClean(cleaned.value, from, fn(from));
    }
  };
  const classOf = (name, sheet) => {
    const key = name ? classKey(name) : null;
    const id = key ?? `?${sheet}`;
    if (!classes.has(id)) classes.set(id, { name: name || null, classKey: key, sheet, students: [], vacant: [] });
    return classes.get(id);
  };

  for (const sh of sheets) {
    const rows = sh.rows ?? [];
    if (!rows.some((r) => r?.some((v) => flat(v)))) continue;
    const label = `「${sh.name}」`;
    if (sh.hidden) { notes.push(`${label}是隱藏的工作表，沒有讀`); continue; }
    const list = listHeader(rows, headers);
    const block = list ? null : blockHeader(rows);
    Object.assign(usedHeaders, list?.used);
    if (!list && !block) {
      const top = rows.slice(0, HEADER_ROWS).flatMap((r) => r ?? []).map(flat);
      const candidate = top.some((v) => /異動/.test(v)) ? null : rosterCandidate(rows, headers);
      if (candidate) unread.push({ sheet: sh.name, ...candidate });
      notes.push(top.some((v) => /異動/.test(v)) ? `${label}是異動紀錄，沒有讀；請對照後確認名單（轉出、轉入的學生）`
        : `${label}看不出名單欄位（需要「姓名」和「學號」或「座號」的標題列，或班名在學號欄上方），沒有讀`);
      continue;
    }
    const hidden = new Set(sh.hiddenRows ?? []);
    const struck = (r, cols) => Object.values(cols).some((c) => c != null && sh.struck?.has(`${r},${c}`));

    // 每筆問題記下所屬班級（classKey；認不出班名時為 null），套用時只提醒勾選的班
    const take = (r, cols, group, column = '', className = null) => {
      const row = rows[r] ?? [];
      // 頁尾（製表人、列印日期）與換頁重複的標題列不是學生
      const title = cleanHeader(head[cols.name]);
      if (isFooterRow(row) || HEAD.name.includes(cleanHeader(row[cols.name])) || (list && title && cleanHeader(row[cols.name]) === title)) { if (row.some((v) => flat(v))) skip(label, r); return; }
      const got = readStudent(row, cols);
      if (!got) return;
      const where = `${label}第 ${r + 1} 列${column}`;
      const key = className ? classKey(className) : null;
      const add = (reason, extra = {}) => problems.push({ where, reason, classKey: key, ...extra });
      if (hidden.has(r)) { add(`隱藏的列（${got.student?.name ?? '內容不全'}），沒有讀`); return; }
      if (struck(r, cols)) { add(`有刪除線（${got.student?.name ?? '內容不全'}），當作已作廢、沒有讀`); return; }
      if (got.reason) {
        add(got.reason, got.vacant ? { vacant: true, seat: got.seat } : {});
        // 空號（只有座號）記在班上：名單照座號保留這一格，不算人數、不參與判定（Issue #201）
        if (got.vacant && got.seat && className) group().vacant.push(got.seat);
        return;
      }
      const st = got.student;
      if (st.studentNo && seenNo.has(st.studentNo)) { add(`學號 ${st.studentNo} 和${seenNo.get(st.studentNo)}重複，沒有再讀一次`); return; }
      if (st.studentNo) seenNo.set(st.studentNo, where);
      noteRow(row, cols);
      group().students.push(st);
    };

    const head = rows[(list ?? block).row] ?? [];
    for (const v of head) {
      const from = String(v ?? '').trim();
      const to = block ? klass(from) : cleanHeader(from);
      if (from && from !== to && (block ? CLASS_RE.test(to) : Object.values(HEAD).some((n) => n.includes(to)))) noteClean(cleaned.header, from, to);
    }

    if (block) {
      block.blocks.forEach((b, i) => {
        const end = block.blocks[i + 1]?.c ?? b.c + 6;
        const cols = blockColumns(rows, block.row + 1, b.c, end);
        if (cols.name == null) {
          if (rows.slice(block.row + 1).some((r) => flat(r?.[b.c]))) problems.push({ where: `${label}${b.name}`, reason: '找不到姓名欄，整班沒有讀' });
          return;
        }
        if (JUNIOR_RE.test(b.name)) { junior++; return; }
        for (let r = block.row + 1; r < rows.length; r++) {
          if (klass(rows[r]?.[b.c]) === b.name) { skip(label, r); continue; }   // 換頁重複的班名列
          take(r, cols, () => classOf(b.name, sh.name), `（${b.name}）`, b.name);
        }
      });
      continue;
    }

    // 一般清單：班名依序看「班級」欄、標題列以上的班名、工作表名稱
    const above = rows.slice(0, list.row).flatMap((r) => r ?? []).map((v) => /[高初國][一二三][^\s/／()（）:：,，、]{1,2}班/.exec(klass(v))?.[0]).find(Boolean);
    const fallback = above ?? (CLASS_RE.test(klass(sh.name)) ? klass(sh.name) : null);
    let current = fallback;
    let unknown = null;   // 上面認不出的班名：底下留白的列是它的延續，不能算到更前面的班
    for (let r = list.row + 1; r < rows.length; r++) {
      const cell = list.cols.className != null ? klass(rows[r]?.[list.cols.className]) : '';
      if (list.cols.className != null) {
        const title = cleanHeader(head[list.cols.className]);
        if (HEAD.className.includes(cleanHeader(cell)) || (title && cleanHeader(cell) === title)) { skip(label, r); continue; }   // 換頁重複的標題列
        if (isFooterRow(rows[r])) { skip(label, r); continue; }
        if (cell) unknown = CLASS_RE.test(cell) ? null : cell;
        if (unknown != null) {
          const got = readStudent(rows[r] ?? [], list.cols);
          if (!got) continue;
          // 讀得出、也沒被隱藏或刪除線的學生另外留著，班名對應指到某一班時才匯入
          const usable = got.student && !hidden.has(r) && !struck(r, list.cols);
          if (usable) {
            if (!strangers.has(unknown)) strangers.set(unknown, { writing: unknown, sheet: sh.name, students: [] });
            strangers.get(unknown).students.push(got.student);
          }
          problems.push({ where: `${label}第 ${r + 1} 列`, reason: cell ? `班級「${cell}」認不出是哪一班` : `班級欄空白，上面寫的「${unknown}」認不出是哪一班`, ...(usable ? { writing: unknown } : {}) });
          continue;
        }
        current = cell || current;   // 合併儲存格只有第一列有班名
      }
      if (current && JUNIOR_RE.test(current)) { if (readStudent(rows[r] ?? [], list.cols)) junior++; continue; }
      take(r, list.cols, () => classOf(current, sh.name), '', current);
    }
  }
  if (junior) notes.push('國中部的班級沒有匯入（本工具只算高中部）');
  const list = [...classes.values()].filter((c) => c.students.length);
  return { classes: list, problems, notes, warnings: rosterWarnings(list), cleaned, unknown: [...strangers.values()], headers: usedHeaders, unread };
}

/** 逗號或定位字元分隔；支援引號。文字不是 UTF-8 就當 Big5（學校系統常見） */
export function parseDelimited(bytes) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { text = new TextDecoder('big5').decode(bytes); }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) text = new TextDecoder('utf-16le').decode(bytes);
  text = text.replace(/^\ufeff/, '').replace(/^sep=.\r?\n/i, '');
  const top = text.split(/\r?\n/, 5).join('\n');
  const count = (ch) => top.split(ch).length - 1;
  const sep = top.includes('\t') ? '\t' : count(';') > count(',') ? ';' : ',';
  const rows = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      rows.at(-1).push(cell); cell = ''; rows.push([]);
    } else cell += ch;
  }
  rows.at(-1).push(cell);
  return rows;
}

/** Word／PDF 的每一張表當成一張工作表；表格前最近一段寫了班名就拿來當表名 */
function sheetsFromBlocks(blocks) {
  const sheets = [];
  let title = null;
  for (const b of blocks) {
    if (b.type !== 'table') { title = /[高初國][一二三][^\s/／()（）:：,，、]{1,2}班/.exec(flat(b.text))?.[0] ?? title; continue; }
    const grid = tableGrid(b);
    const struck = new Set();
    const rows = grid.map((row, r) => Array.from(row, (cell, c) => {
      if (!cell) return '';
      if (cell.struck) struck.add(`${r},${c}`);
      return cell.mergedFromAbove ? '' : cell.text;
    }));
    sheets.push({ name: title ?? `第 ${sheets.length + 1} 張表`, rows, struck });
  }
  return sheets;
}

/** Word、PDF 的名單：內容已經讀出（readDocx 的 blocks）時用，結果和 parseRosterFile 相同 */
export function parseRosterBlocks(blocks, options) {
  return { kind: 'roster', ...rosterFromSheets(sheetsFromBlocks(blocks), options) };
}

/**
 * 讀名單檔。依內容分辨格式，不看副檔名。
 * @returns {Promise<{ kind: 'roster', classes, problems, notes }>}
 */
export async function parseRosterFile(data, options) {
  const b = data instanceof Uint8Array ? data : new Uint8Array(data);
  let sheets;
  if (isCfb(b)) sheets = readXls(b).sheets;
  else if (b[0] === 0x50 && b[1] === 0x4b) sheets = openZip(b).names.includes('xl/workbook.xml') ? (await readXlsx(b)).sheets : sheetsFromBlocks(await readDocx(b));
  else if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) sheets = sheetsFromBlocks(await readDocx(b));
  else {
    const rows = parseDelimited(b);
    if (rows.some((r) => r.some((v) => v.includes('\u0000')))) throw new Error('看不懂這個檔案的格式。名單請用 .xlsx、.xls、.csv、.docx 或文字型 PDF');
    sheets = [{ name: '名單', rows }];
  }
  return { kind: 'roster', ...rosterFromSheets(sheets, options) };
}
