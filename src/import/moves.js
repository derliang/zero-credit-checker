// 調課單 docx 匯入：每張表一張單 → 調課預覽；並以「日期＋節次」對照課表檢查科目簡稱。
import { readDocx, tableGrid } from './docx.js';
import { toHalfWidth, parseChineseNumber, parseWeekday, ymd, nearestYearDate, classKey, classKeyBoundaryOk, gradeOfClass, isJuniorClassName, warn } from './common.js';
import { weekdayOf, weekIndex, mondayOf } from '../date.js';
import { abbreviationMatches, periodKey } from '../schedule.js';

// 時段分三段解析（不跨段回溯，避免「27」被拆成日 2、節 7）：日期 → 星期（可空白）→ 節次（必填）
const SLOT_DATE_RE = /(?<!\d)(?:\d{2,3}\s*[年/]\s*)?(\d{1,2})\s*[月/]\s*(\d{1,2})(?!\d)\s*日?/;
const SLOT_WEEKDAY_RE = /^\s*(?:\(\s*(?:星期|週|周|禮拜)?\s*([一二三四五六日天1-7])?\s*\)|(?:星期|週|周|禮拜)\s*([一二三四五六日天1-7])?)/;
const SLOT_BARE_WEEKDAY_RE = /^\s*([一二三四五六日天])/;
const SLOT_PERIOD_RE = /^\s*第?\s*(\d+|[一二三四五六七八九十]+)\s*節?/;
const RANGE_RE = /自\s*(?:(\d{2,3})\s*年)?\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(?:至|到|~|～)\s*(?:(\d{2,3})\s*年)?\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/;
const CLASS_RE = /^(高|初|國)\s*([一二三])\s*([^\s\d(（\-－]{1,3}?)\s*班?\s*(?:\d+\s*[-－]\s*)?(?:[(（]\s*(\d+)\s*[)）])?$/;   // 班級欄可能寫「高三甲 2-(1)」

function norm(s) {
  return toHalfWidth(s).replace(/\s+/g, '');
}

function cellText(cell) {
  return cell ? norm(cell.paragraphs.join('')) : '';
}

/** 一列 → 依欄位範圍收集文字 */
function textInRange(row, range) {
  const seen = new Set();
  let s = '';
  for (let c = range[0]; c < range[1]; c++) {
    const cell = row[c];
    if (!cell || seen.has(cell)) continue;
    seen.add(cell);
    s += cellText(cell);
  }
  return s;
}

/** 「10月27日(二)第3節」→ { month, day, weekday, period }；日期或節次缺漏時 period 為 null */
function parseSlot(text) {
  const d = SLOT_DATE_RE.exec(text);
  if (!d) return null;
  const slot = { month: Number(d[1]), day: Number(d[2]), weekday: null, period: null };
  let rest = text.slice(d.index + d[0].length);
  const w = SLOT_WEEKDAY_RE.exec(rest);
  if (w) {
    const c = w[1] ?? w[2];
    slot.weekday = c ? parseWeekday(c) : null;
    rest = rest.slice(w[0].length);
  } else {
    // 沒有括號也沒有「星期」：「10月27日二第3節」；但「10月27日三節」的「三」是節次
    const b = SLOT_BARE_WEEKDAY_RE.exec(rest);
    if (b && SLOT_PERIOD_RE.test(rest.slice(b[0].length))) {
      slot.weekday = parseWeekday(b[1]);
      rest = rest.slice(b[0].length);
    }
  }
  const p = SLOT_PERIOD_RE.exec(rest);
  slot.period = p ? parseChineseNumber(p[1]) : null;
  return slot;
}

const LOOSE_CLASS_RE = /^(高|初|國)\s*([一二三])\s*([^\s\d(（\-－_.、班]{1,3})/;

/**
 * 班級欄文字以正式課表的班名為關鍵字比對（使用者 2026-12-14）：開頭符合就算，後面的後綴一律忽略。
 * 多個班名都符合時取最長的；班名以數字結尾時，後面緊接數字不算（101 不是 10）。
 */
export function matchOfficialClass(text, classNames = []) {
  const t = classKey(text);
  let best = null;
  for (const name of classNames) {
    const k = classKey(name);
    if (!k || !t.startsWith(k) || !classKeyBoundaryOk(k, t.slice(k.length))) continue;
    if (!best || k.length > classKey(best).length) best = name;
  }
  return best;
}

/**
 * 解析調課單 docx。
 * @param {ArrayBuffer|Uint8Array} data
 * @param {object} [options]
 * @param {{startDate:string,endDate:string}} [options.semester] 用來補年份（單據沒寫年份時）
 * @param {string} [options.fileName]
 * @param {string[]} [options.classNames] 正式課表的班級名稱
 */
export async function parseMovesDocx(data, options = {}) {
  return parseMovesBlocks(await readDocx(data), options);
}

export function parseMovesBlocks(blocks, options = {}) {
  const warnings = [];
  const sheets = [];
  const skipped = [];
  let tableIndex = 0;
  for (const b of blocks) {
    if (b.type !== 'table') continue;
    tableIndex++;
    const sheet = parseSheet(tableGrid(b), { ...options, tableIndex });
    if (!sheet) { skipped.push({ tableIndex, reason: '不是調課單表格（找不到「原訂」「改訂」欄）' }); continue; }
    if (sheet.skip) { skipped.push({ tableIndex, className: sheet.className, reason: sheet.skip }); continue; }
    sheets.push(sheet);
  }
  // 同班多張單：依序編號
  const byClass = new Map();
  for (const s of sheets) {
    const k = s.classKey ?? '?';
    byClass.set(k, (byClass.get(k) ?? 0) + 1);
    s.id = `${k}#${s.sheetNo ?? byClass.get(k)}${s.issuedDate ? `@${s.issuedDate}` : ''}`;
    s.moves.forEach((m, i) => { m.id = `${s.id}-${i + 1}`; m.sheetId = s.id; });
    warnings.push(...s.warnings.map((w) => ({ ...w, className: s.className, sheetId: s.id })));
  }
  const moves = sheets.flatMap((s) => s.moves);
  return {
    kind: 'moves',
    sheets,
    skipped,
    warnings,
    stats: {
      tables: tableIndex,
      sheets: sheets.length,
      moves: moves.length,
      cancelled: moves.filter((m) => m.cancelled).length,
      errors: warnings.filter((w) => w.severity === 'error').length,
      reviews: warnings.filter((w) => w.severity === 'warning').length,
    },
  };
}

function parseSheet(grid, ctx) {
  // 標頭列
  let hr = -1;
  const cols = {};
  for (let r = 0; r < grid.length && hr < 0; r++) {
    const row = grid[r];
    const found = {};
    const seen = new Set();
    row.forEach((cell, c) => {
      if (!cell || seen.has(cell)) return;
      seen.add(cell);
      const t = cellText(cell);
      const range = [c, c + cell.span];
      if (/^班級?$/.test(t)) found.cls = range;
      else if (/^(科目|科別|課程)$/.test(t)) found.subject = range;
      else if (/原訂|原定|原排/.test(t)) found.from = range;
      else if (/改訂|改定|調至|改為|更改為/.test(t)) found.to = range;
      else if (/備註|說明/.test(t)) found.note = range;
    });
    if (found.from && found.to) { hr = r; Object.assign(cols, found); }
  }
  if (hr < 0) return null;
  const warnings = [];
  const allText = grid.map((row) => { const seen = new Set(); return row.filter((c) => c && !seen.has(c) && seen.add(c)).map(cellText).join(''); });

  // 班級（表尾「高二甲(1)／班」或班級欄）
  // 取班級的順序：對得到正式課表班名的 > 格式完整的 > 開頭像班名的
  const texts = [];
  for (let r = hr + 1; r < grid.length; r++) {
    const seen = new Set();
    for (const cell of grid[r]) {
      if (!cell || seen.has(cell)) continue;
      seen.add(cell);
      texts.push(cellText(cell));
    }
  }
  const known = ctx.classNames ?? [];
  const classText = texts.find((t) => matchOfficialClass(t, known))
    ?? texts.find((t) => CLASS_RE.test(t)) ?? texts.find((t) => LOOSE_CLASS_RE.test(t)) ?? null;
  let className = null;
  let sheetNo = null;
  if (classText != null) {
    const official = matchOfficialClass(classText, known);
    const m = CLASS_RE.exec(classText) ?? LOOSE_CLASS_RE.exec(classText);
    className = official ?? `${m[1]}${m[2]}${m[3]}班`;
    const no = /[(（]\s*(\d+)\s*[)）]/.exec(classText);
    sheetNo = no ? Number(no[1]) : null;
  }
  if (className && isJuniorClassName(className)) return { skip: '國中部班級', className };
  if (!className) warn(warnings, 'error', 'moves_no_class', `第 ${ctx.tableIndex} 張調課單找不到班級`);

  // 調動期間與發單日
  let range = null;
  let rocYear = null;
  for (const t of allText) {
    const m = RANGE_RE.exec(t);
    if (m) {
      rocYear = m[1] ? Number(m[1]) : null;
      const y1 = rocYear ? rocYear + 1911 : null;
      const anchor = ctx.semester?.startDate ?? (y1 ? `${y1}-${String(m[2]).padStart(2, '0')}-01` : null);
      const start = y1 ? ymd(y1, Number(m[2]), Number(m[3])) : (anchor ? nearestYearDate(Number(m[2]), Number(m[3]), anchor) : null);
      const y2 = m[4] ? Number(m[4]) + 1911 : null;
      const end = start ? (y2 ? ymd(y2, Number(m[5]), Number(m[6])) : nearestYearDate(Number(m[5]), Number(m[6]), start)) : null;
      range = { startDate: start, endDate: end, text: t };
    }
  }
  let issuedDate = null;
  for (const t of allText) {
    const m = /教務處(\d{1,2})月(\d{1,2})日/.exec(t);
    if (m) {
      const anchor = range?.startDate ?? ctx.semester?.startDate;
      issuedDate = anchor ? nearestYearDate(Number(m[1]), Number(m[2]), anchor) : null;
    }
  }
  const anchor = range?.startDate ?? ctx.semester?.startDate ?? null;
  if (!range) warn(warnings, 'warning', 'moves_no_range', `${className ?? '?'}：找不到「調動日期自…至…止」`);
  if (!anchor) warn(warnings, 'error', 'moves_no_year', `${className ?? '?'}：單據沒有年份，請先設定學期起訖`);

  // 資料列
  const moves = [];
  const fullRow = (row) => [0, row.length];
  for (let r = hr + 1; r < grid.length; r++) {
    const row = grid[r];
    const fromText = textInRange(row, cols.from);
    const toText = textInRange(row, cols.to);
    const subject = cols.subject ? textInRange(row, cols.subject) : '';
    const note = cols.note ? textInRange(row, cols.note) : '';
    const rowAll = textInRange(row, fullRow(row));
    if (/此致|調動日期|教務處/.test(rowAll)) break;
    const hasDigits = /\d/.test(fromText + toText);
    if (!subject && !hasDigits) continue; // 空白列
    const from = parseSlot(fromText);
    const to = parseSlot(toText);
    const mv = {
      id: null, sheetId: null, className, subject: subject || null,
      from: null, to: null, cancelled: false, note: note || null,
      raw: { subject, from: fromText, to: toText, note }, row: r + 1, warnings: [],
    };
    const label = `${className ?? ''} 第${moves.length + 1}筆（${subject || '無科目'}）`;
    for (const [key, slot, text] of [['from', from, fromText], ['to', to, toText]]) {
      const name = key === 'from' ? '原訂' : '改訂';
      if (!slot || slot.period == null) {
        warn(mv.warnings, 'error', 'move_row_incomplete', `${label}：${name}「${text || '空白'}」無法解析`);
        continue;
      }
      const date = anchor ? nearestYearDate(slot.month, slot.day, anchor) : null;
      if (!date) { warn(mv.warnings, 'error', 'move_bad_date', `${label}：${name}日期 ${slot.month}/${slot.day} 不存在或缺年份`); continue; }
      mv[key] = { date, weekday: slot.weekday, period: String(slot.period) };
      if (slot.weekday && weekdayOf(date) !== slot.weekday) {
        warn(mv.warnings, 'error', 'move_weekday_mismatch', `${label}：${name} ${date} 實際是星期${'一二三四五六日'[weekdayOf(date) - 1]}，單據寫星期${'一二三四五六日'[slot.weekday - 1]}`);
      }
      if (range?.startDate && range?.endDate && (date < range.startDate || date > range.endDate)) {
        warn(mv.warnings, 'warning', 'move_outside_range', `${label}：${name} ${date} 不在單據的調動期間 ${range.startDate}～${range.endDate} 內`);
      }
    }
    if (!subject) warn(mv.warnings, 'warning', 'move_no_subject', `${label}：沒有科目`);
    if (/取消|作廢|撤銷|不調/.test(note)) {
      mv.cancelled = true;
      warn(mv.warnings, 'warning', 'move_cancelled', `${label}：備註「${note}」→ 視為取消調課（不套用），請確認`);
    }
    moves.push(mv);
  }
  if (!moves.length) warn(warnings, 'warning', 'moves_empty', `${className ?? '?'}：調課單沒有任何資料列`);
  for (const m of moves) warnings.push(...m.warnings.map((w) => ({ ...w, row: m.row })));
  return {
    id: null, className, classKey: className ? classKey(className) : null, grade: className ? gradeOfClass(className) : null,
    classText, sheetNo, issuedDate, range, moves, warnings, source: { fileName: ctx.fileName ?? null, tableIndex: ctx.tableIndex },
  };
}

/** 依課表版本找某日某節（未調課）的課 */
function baseSlot(versions, date, period, weekOneMonday) {
  const v = versions.filter((x) => x.startDate && x.endDate && x.startDate <= date && date <= x.endDate).sort((a, b) => (a.startDate < b.startDate ? 1 : -1))[0];
  if (!v) return { version: null, entry: null };
  const wd = weekdayOf(date);
  const cell = v.cells?.[wd]?.[periodKey(period)] ?? v.cells?.[String(wd)]?.[periodKey(period)];
  if (!cell) return { version: v, entry: null };
  if (cell.odd !== undefined || cell.even !== undefined) {
    const parity = weekIndex(date, weekOneMonday) % 2 === 0 ? 'even' : 'odd';
    return { version: v, entry: cell[parity] ?? null, parity };
  }
  return { version: v, entry: cell };
}

/**
 * 以「日期＋節次」把調課單對照課表，檢查簡稱。
 * 不符（標紅）的調課 accepted=false，須使用者確認後才套用。
 * @param {object} movesPreview parseMovesDocx 的結果
 * @param {Record<string, object[]>} versionsByClass classKey → 課表版本（需有 startDate/endDate）
 * @param {{startDate:string,endDate:string,weekOneMonday?:string}} semester
 */
export function checkMovesAgainstTimetable(movesPreview, versionsByClass, semester) {
  const weekOneMonday = semester.weekOneMonday ?? mondayOf(semester.startDate);
  const results = [];
  for (const sheet of movesPreview.sheets) {
    const versions = versionsByClass[sheet.classKey] ?? null;
    // 這張單所有被移出的節次（循環調課時，改訂節次會被另一筆移出）
    const vacated = new Set(sheet.moves.filter((m) => m.from && !m.cancelled).map((m) => `${m.from.date}#${m.from.period}`));
    for (const mv of sheet.moves) {
      const r = { moveId: mv.id, sheetId: sheet.id, className: sheet.className, subject: mv.subject, status: 'ok', severity: null, message: '', timetableSubject: null, timetableTeacher: null, accepted: false };
      if (mv.cancelled) {
        Object.assign(r, { status: 'cancelled', severity: 'warning', message: '取消調課，不套用' });
      } else if (!mv.from || !mv.to || mv.warnings.some((w) => w.severity === 'error')) {
        Object.assign(r, { status: 'invalid', severity: 'error', message: '單據資料有誤，無法套用' });
      } else if (!versions) {
        Object.assign(r, { status: 'no_timetable', severity: 'error', message: `沒有 ${sheet.className} 的課表` });
      } else {
        const { version, entry } = baseSlot(versions, mv.from.date, mv.from.period, weekOneMonday);
        if (!version) Object.assign(r, { status: 'no_version', severity: 'error', message: `${mv.from.date} 沒有課表版本涵蓋` });
        else if (!entry) Object.assign(r, { status: 'from_empty', severity: 'error', message: `原訂 ${mv.from.date} 第${mv.from.period}節 課表上沒有課` });
        else {
          r.timetableSubject = entry.subject;
          r.timetableTeacher = entry.teacher ?? '';
          const candidates = entry.group ? entry.group.map((g) => g.subject) : [entry.subject];
          const ok = !mv.subject || candidates.some((s) => abbreviationMatches(mv.subject, s));
          if (ok) Object.assign(r, { status: 'ok', accepted: true, message: `「${mv.subject ?? ''}」＝課表「${entry.subject}」` });
          else Object.assign(r, { status: 'mismatch', severity: 'error', message: `單據「${mv.subject}」與課表「${entry.subject}」不符，請確認後才套用` });
          // 第1～7節與第0、8、9節之間互調：一邊計入、一邊不計入
          const counted = (p) => /^[1-7]$/.test(String(p));
          if (counted(mv.from.period) !== counted(mv.to.period)) {
            r.crossWarning = `原訂第${mv.from.period}節 → 改訂第${mv.to.period}節：${counted(mv.from.period) ? '計入的節次移到不計入的時段（如課後輔導）' : '不計入的時段（如課後輔導）移進第1～7節'}，請確認`;
            if (r.severity !== 'error') r.severity = 'warning';
          }
          // 改訂節次原本有課、又沒有被其他調課移出 → 會變同節兩課
          const target = baseSlot(versions, mv.to.date, mv.to.period, weekOneMonday).entry;
          if (target && !vacated.has(`${mv.to.date}#${mv.to.period}`)) {
            r.targetWarning = `改訂 ${mv.to.date} 第${mv.to.period}節 原本有「${target.subject}」，且沒有被這張單調走`;
            if (r.severity !== 'error') r.severity = 'warning';
          }
        }
      }
      results.push(r);
    }
  }
  return {
    results,
    stats: {
      total: results.length,
      ok: results.filter((r) => r.status === 'ok').length,
      mismatch: results.filter((r) => r.status === 'mismatch').length,
      fromEmpty: results.filter((r) => r.status === 'from_empty').length,
      cancelled: results.filter((r) => r.status === 'cancelled').length,
      other: results.filter((r) => !['ok', 'mismatch', 'from_empty', 'cancelled'].includes(r.status)).length,
      targetWarnings: results.filter((r) => r.targetWarning).length,
      crossWarnings: results.filter((r) => r.crossWarning).length,
    },
  };
}

/**
 * 轉成計算引擎用的 moves。只帶入已接受的調課（核對通過，或使用者在 confirmedIds 中確認過）。
 * 取消的調課以 cancelled:true 帶入，留作紀錄。
 */
export function toEngineMoves(movesPreview, check, { classKey: ck, confirmedIds = [] } = {}) {
  const accepted = new Set(check.results.filter((r) => r.accepted).map((r) => r.moveId));
  for (const id of confirmedIds) accepted.add(id);
  const out = [];
  for (const sheet of movesPreview.sheets) {
    if (ck && sheet.classKey !== ck) continue;
    for (const mv of sheet.moves) {
      if (!mv.from || !mv.to) continue;
      const issued = sheet.issuedDate ? { issuedDate: sheet.issuedDate } : {};
      if (mv.cancelled) out.push({ ...issued, slipCancel: true, id: mv.id, sheetId: sheet.id, subject: mv.subject, from: { date: mv.from.date, period: mv.from.period }, to: { date: mv.to.date, period: mv.to.period }, cancelled: true, note: mv.note });
      else if (accepted.has(mv.id)) out.push({ ...issued, id: mv.id, sheetId: sheet.id, subject: mv.subject, from: { date: mv.from.date, period: mv.from.period }, to: { date: mv.to.date, period: mv.to.period }, note: mv.note });
    }
  }
  return out;
}
