// 調課單 docx 匯入：每張表一張單 → 調課預覽；並以「日期＋節次」對照課表檢查科目簡稱。
import { readDocx, tableGrid } from './docx.js';
import { toHalfWidth, parseChineseNumber, parseWeekday, ymd, nearestYearDate, classKey, classKeyBoundaryOk, gradeOfClass, isJuniorClassName, warn } from './common.js';
import { weekdayOf, addDays } from '../date.js';
import { abbreviationMatches, periodKey } from '../schedule.js';
import { checkMovesAgainstTimetable, checkMoveFiles, compareTempLessons } from './movecheck.js';

export { checkMovesAgainstTimetable, checkMoveFiles, compareTempLessons };

// 時段分三段解析（不跨段回溯，避免「27」被拆成日 2、節 7）：日期 → 星期（可空白）→ 節次（必填）
// 年份可寫「116年」「116/」，或和月份黏在同一格（「1161月4日」＝116 年 1 月 4 日）
const SLOT_DATE_RE = /(?<!\d)(?:(?:\d{2,3}\s*[年/]|1\d{2})\s*)?(\d{1,2})\s*[月/]\s*(\d{1,2})(?!\d)\s*日?/;
const SLOT_WEEKDAY_RE = /^\s*(?:\(\s*(?:星期|週|周|禮拜)?\s*([一二三四五六日天1-7])?\s*\)|(?:星期|週|周|禮拜)\s*([一二三四五六日天1-7])?)/;
const SLOT_BARE_WEEKDAY_RE = /^\s*([一二三四五六日天])/;
const SLOT_PERIOD_RE = /^\s*第?\s*(\d+|[一二三四五六七八九十]+)\s*節?/;
// 整列文字（空白已去掉）：自(年)?月(日)?至(年)?月(日)?。跨年單的結束年份擠在「日至」那一格（「日至1161月4日止」）
const RANGE_RE = /自(?:(\d{2,3})年|(1\d{2}))?(\d{1,2})月(\d{1,2})?日?(?:至|到|~)(?:(\d{2,3})年|(1\d{2}))?(\d{1,2})月(\d{1,2})?日?/;
const CANCEL_RE = /取消|作廢|撤銷/;
/** 檔名表示「其中有些取消」：依檔內標記處理，不整檔扣住 */
const PARTIAL_CANCEL_RE = /(有|部分|部份|含|內有|其中)\s*(取消|作廢|撤銷)|(取消|作廢|撤銷)\s*(部分|部份|一筆|一節|幾筆)/;
/** 檔名是整份取消（含「取消」又沒有「部分」的意思） */
export const wholeFileCancelled = (fileName) => CANCEL_RE.test(fileName ?? '') && !PARTIAL_CANCEL_RE.test(fileName ?? '');
// 表尾署名要像班名才算班級（「老師」那列多半是老師姓名）：高一甲、高三乙2-(1)、「…班」
const SIGN_CLASS_RE = /^(高|初|國)[一二三](?:[勤儉恭誠溫良甲乙丙丁戊己]|[^\s\d(（]{1,3}班)/;
const NOT_SLIP = '非調課單格式，已略過';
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
  slot.end = text.length - rest.length + (p ? p[0].length : 0);
  return slot;
}

/** 整列依序找出所有時段（欄位位置和表頭對不上時的備援：只認「月、日、星期、第、節」這些固定字） */
function findSlots(text) {
  const out = [];
  let rest = text;
  for (let slot = parseSlot(rest); slot; slot = parseSlot(rest)) {
    out.push({ ...slot, text: rest.slice(0, slot.end) });
    rest = rest.slice(slot.end);
  }
  return out;
}

/** 改訂欄只剩印好的「月日星期第節」各一次，沒有任何填寫內容 */
const isBlankSlot = (text) => ['月', '日', '星期', '第', '節'].reduce((t, w) => t.replace(w, ''), text).replace(/[()/]/g, '') === '';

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
  const temps = [];
  let tableIndex = 0;
  for (const [i, b] of blocks.entries()) {
    if (b.type !== 'table') continue;
    tableIndex++;
    const grid = [...tableGrid(b), ...footerRows(blocks, i)];
    const r = parseSheet(grid, { ...options, tableIndex, title: titleBefore(blocks, i) });
    if (!r) {
      // 帶日期的週課表（欄是「週一 12/14」、格內「科目 班級 教師」）：臨時課表，逐格對照課表，不可當成無關表格
      const temp = readTempTimetable(tableGrid(b), { ...options, tableIndex, title: titleOf(blocks, i), note: notesAfter(blocks, i) });
      if (temp) {
        temps.push(temp);
        skipped.push({ tableIndex, reason: `臨時課表（${temp.classes.length} 班 ${temp.lessons.length} 節），逐格對照課表`, temp: true });
        continue;
      }
      // 有調動日期卻沒有「原訂」「改訂」欄：像是表頭壞掉的調課單，不能當成無關表格
      const looksLikeSlip = /調動日期/.test(norm(b.rows.flat().map((c) => c.text).join('')));
      skipped.push({ tableIndex, reason: looksLikeSlip ? '表頭讀不出「原訂」「改訂」欄，沒有匯入' : NOT_SLIP });
      continue;
    }
    skipped.push(...r.skipped);
    sheets.push(...r.sheets);
  }
  const teacherDuplicates = dropTeacherDuplicates(sheets);
  for (let i = sheets.length - 1; i >= 0; i--) if (sheets[i].teacherCopy && !sheets[i].moves.length && !sheets[i].substitutes.length) sheets.splice(i, 1);
  // 檔名寫取消，但檔內的單自己有標（標題寫取消、已取消）：照檔內標記，不把整個檔都當成取消
  const marked = sheets.some((s) => saysCancel(s));
  // 標題同時寫更改與取消的單是它自己的標題標的（#311），不因檔名而拿掉
  if (marked && wholeFileCancelled(options.fileName)) for (const s of sheets) if (!s.ambiguous) for (const m of s.moves) delete m.maybeCancelled;
  if (sheets.length && CANCEL_RE.test(options.fileName ?? '') && (marked || !wholeFileCancelled(options.fileName))) warn(warnings, 'info', 'moves_partly_cancelled', `檔名「${options.fileName}」寫有取消：依檔內標記（標題寫取消的單、備註寫取消的列）處理，其他列照常`);
  if (sheets.length && !marked && wholeFileCancelled(options.fileName)) warn(warnings, 'warning', 'moves_maybe_cancelled', `可能已取消（檔名「${options.fileName}」）：整個檔案預設「照單取消」，不調課；學校仍照這份單上課才改選「照單調課」`);
  checkClosed(sheets);
  // 同班多張單：依序編號
  const byClass = new Map();
  const usedIds = new Set();
  for (const s of sheets) {
    const k = `${s.classKey ?? '?'}#${s.teacherCopy ? '師' : ''}`;
    byClass.set(k, (byClass.get(k) ?? 0) + 1);
    const at = s.issuedDate ? `@${s.issuedDate}` : '';
    let n = s.sheetNo ?? byClass.get(k);
    while (usedIds.has(`${k}${n}${at}`)) n++;   // 單據印的張數重複時往後編，單號不可相同（確認、套用都以單號對應）
    s.id = `${k}${n}${at}`;
    usedIds.add(s.id);
    s.moves.forEach((m, i) => { m.id = `${s.id}-${i + 1}`; m.sheetId = s.id; m.order = s.source.tableIndex; if (s.slip) m.slip = s.slip === 'cancel' && /更改|更正/.test(m.note ?? '') && !/取消/.test(m.note ?? '') ? 'correct' : s.slip; });   // 同一張混有更改與取消：照各列所寫
    s.substitutes.forEach((m, i) => { m.id = `${s.id}-代${i + 1}`; m.sheetId = s.id; });
    s.warnings.push(...s.moves.flatMap((m) => m.warnings.map((w) => ({ ...w, row: m.row }))));
    warnings.push(...s.warnings.map((w) => ({ ...w, className: s.className, sheetId: s.id })));
  }
  // 沒寫發單日的單：排序時用檔案裡前一張的日期
  let lastIssued = null;
  for (const s of sheets) {
    if (s.issuedDate) lastIssued = s.issuedDate;
    else if (lastIssued) for (const m of s.moves) m.orderDate = lastIssued;
  }
  if (blocks.fromPdf) warn(warnings, 'info', 'pdf_source', '這份調課單由 PDF 讀出');
  const moves = sheets.flatMap((s) => s.moves);
  return {
    kind: 'moves',
    sheets,
    skipped,
    temps,
    warnings,
    stats: {
      tables: tableIndex,
      sheets: sheets.length,
      moves: moves.length,
      substitutes: sheets.reduce((n, s) => n + s.substitutes.length, 0),
      teacherDuplicates,
      cancelled: moves.filter((m) => m.cancelled).length,
      errors: warnings.filter((w) => w.severity === 'error').length,
      reviews: warnings.filter((w) => w.severity === 'warning').length,
    },
  };
}

/** 表格前一段標題（任何文字，不限「通知單」） */
function titleOf(blocks, at) {
  for (let i = at - 1; i >= 0 && blocks[i].type === 'p'; i--) { const t = toHalfWidth(blocks[i].text ?? '').trim(); if (t) return t; }
  return '';
}
/** 表格後面的說明（例如單雙週註記） */
function notesAfter(blocks, at) {
  const out = [];
  for (let i = at + 1; i < blocks.length && blocks[i].type === 'p' && out.length < 4; i++) { const t = toHalfWidth(blocks[i].text ?? '').trim(); if (t) out.push(t); }
  return out.join(' ');
}

const TEMP_DAY_RE = /(?:週|星期)\s*([一二三四五六日])\s*(\d{1,2})\s*[/月]\s*(\d{1,2})/;
const TEMP_PERIOD_RE = /^第?\s*([0-9０-９]{1,2}|[一二三四五六七八九])\s*節/;
const TEMP_CLASS_RE = /(高|初|國)\s*([一二三])\s*([勤儉恭誠溫良甲乙丙丁戊己庚辛忠孝仁愛信義和平])班?/;

/**
 * 臨時課表：表頭有日期的星期欄、左邊是節次列、格子裡寫「科目 班級 教師」。
 * @returns {null|{ tableIndex, title, lessons: Array<{ className, date, weekday, period, subject, teacher, text }>, classes: string[], parityNote: string|null }}
 */
export function readTempTimetable(grid, ctx = {}) {
  let hr = -1; const days = new Map();
  for (let r = 0; r < Math.min(grid.length, 4) && hr < 0; r++) {
    const seen = new Set();
    grid[r].forEach((cell, c) => {
      if (!cell || seen.has(cell)) return; seen.add(cell);
      const m = TEMP_DAY_RE.exec(toHalfWidth(cellText(cell)));
      if (m) for (let k = c; k < c + (cell.span ?? 1); k++) days.set(k, { weekday: '一二三四五六日'.indexOf(m[1]) + 1, month: Number(m[2]), day: Number(m[3]) });
    });
    if (days.size) hr = r;
  }
  if (hr < 0) return null;
  const anchor = ctx.semester?.startDate ?? null;
  if (!anchor) return null;
  const lessons = [];
  for (let r = hr + 1; r < grid.length; r++) {
    const row = grid[r];
    const label = toHalfWidth(cellText(row.find(Boolean) ?? { text: '' }));
    const pm = TEMP_PERIOD_RE.exec(label);
    if (!pm) continue;
    const period = /\d/.test(pm[1]) ? Number(toHalfWidth(pm[1])) : parseChineseNumber(pm[1]);
    const seen = new Set();
    row.forEach((cell, c) => {
      const d = days.get(c);
      if (!d || !cell || seen.has(cell)) return; seen.add(cell);
      const text = toHalfWidth(cellText(cell)).trim();
      const cm = TEMP_CLASS_RE.exec(text);
      if (!cm) return;
      const date = nearestYearDate(d.month, d.day, anchor);
      if (!date) return;
      const subject = text.slice(0, cm.index).trim() || null;
      const teacher = text.slice(cm.index + cm[0].length).trim() || null;
      lessons.push({ className: `${cm[1]}${cm[2]}${cm[3]}班`, date, weekday: d.weekday, period: String(period), subject, teacher, text });
    });
  }
  if (!lessons.length) return null;
  const parity = /單週|雙週|單雙週/.exec(ctx.note ?? '');
  return { tableIndex: ctx.tableIndex ?? null, title: ctx.title ?? '', lessons, classes: [...new Set(lessons.map((l) => l.className))], parityNote: parity ? ctx.note : null };
}

/** 文字 → { className, sheetNo }；讀不出班級回傳 null。對得到正式課表班名的優先 */
function readClass(text, known) {
  const official = matchOfficialClass(text, known);
  const m = CLASS_RE.exec(text) ?? LOOSE_CLASS_RE.exec(text);
  if (!official && !m) return null;
  const no = /[(（]\s*(\d+)\s*[)）]/.exec(text);
  return { className: official ?? `${m[1]}${m[2]}${m[3]}班`, sheetNo: no ? Number(no[1]) : null, classText: text };
}

/** 從多段文字挑班級：對得到正式課表班名的 > 格式完整的 > 開頭像班名的 */
function pickClass(texts, known) {
  const t = texts.find((x) => matchOfficialClass(x, known)) ?? texts.find((x) => CLASS_RE.test(x)) ?? texts.find((x) => LOOSE_CLASS_RE.test(x));
  return t == null ? null : readClass(t, known);
}

const sameSlot = (a, b) => !!a && !!b && a.date === b.date && a.period === b.period;
const sameSubject = (a, b) => !a || !b || abbreviationMatches(a, b) || abbreviationMatches(b, a);

/**
 * 學校的調課單檔同時有「班級通知單」（表尾是班級）和「任課教師聯」（表尾是老師、每列自帶班級），同一筆調課兩邊都有（Issue #79）。
 * 班級通知單已有的，教師聯那筆拿掉；教師聯彼此重複的也只留一筆（都要同一發單日）。只在教師聯出現的保留，並提醒使用者確認。
 * @returns {number} 拿掉的筆數
 */
/** 單據標題寫了取消（取消調課通知單、「更改…已取消」）：兩聯一聯寫取消、一聯沒寫，就不是同一份內容 */
const saysCancel = (s) => s.slip === 'cancel' || !!s.ambiguous;

function dropTeacherDuplicates(sheets) {
  const subKey = (s, x) => `${s.classKey}|${x.subject}|${x.from.date}#${x.from.period}`;
  const subs = new Set(sheets.filter((s) => !s.teacherCopy).flatMap((s) => s.substitutes.map((x) => subKey(s, x))));
  for (const s of sheets) if (s.teacherCopy) s.substitutes = s.substitutes.filter((x) => !subs.has(subKey(s, x)) && !!subs.add(subKey(s, x)));
  const kept = sheets.filter((s) => !s.teacherCopy).flatMap((s) => s.moves.map((m) => ({ k: s.classKey, m, c: saysCancel(s), d: s.issuedDate ?? null })));
  let n = 0;
  for (const s of sheets) {
    if (!s.teacherCopy) continue;
    s.moves = s.moves.filter((m) => {
      // 讀不出班級的列（例如「此致」占掉班級欄）：用時段與科目對班級通知單
      const alike = m.from && m.to ? kept.filter((x) => (s.classKey == null || x.k === s.classKey) && x.c === saysCancel(s) && sameSlot(x.m.from, m.from) && sameSlot(x.m.to, m.to) && sameSubject(x.m.subject, m.subject)) : [];
      // 不同天發的是另一張單（較晚的那次算數），和分批匯入一樣留著；讀不出班級的列本來就存不了，照舊拿掉
      if (alike.some((x) => s.classKey == null || x.d === (s.issuedDate ?? null))) { n++; return false; }
      kept.push({ k: s.classKey, m, c: saysCancel(s), d: s.issuedDate ?? null });
      // 取消單的列只用來指認原單，不需要班級通知單
      if (s.classKey != null && s.slip !== 'cancel' && !alike.length) warn(m.warnings, 'warning', 'move_teacher_only', `${s.className} ${m.subject ?? '無科目'}：只出現在任課教師聯，這個檔案的班級通知單沒有這一筆，請確認`);
      return true;
    });
    if (s.classKey == null && s.moves.length) warn(s.warnings, 'error', 'moves_no_class', `第 ${s.source.tableIndex} 張調課單第 ${s.moves.map((m) => m.row).join('、')} 列讀不出班級，沒有套用`);
  }
  return n;
}

/**
 * 一次匯入多個檔時，任課教師聯和班級通知單常分在不同檔（學校把班級通知單放一個檔、教師聯依科別或逐師另存）。
 * 逐檔去重找不到另一檔的班級通知單，會把每一筆都報成「只出現在任課教師聯」。這裡把整批的單合起來再比一次。
 * 「同一筆」＝同班、同一發單日、原訂與改訂同日同節、兩聯的標題都寫取消或都沒寫（科目寫法不同、簡稱錯字不影響）。
 * 不同天發的是另一張單：分批匯入時會各自存下、較晚的那次算數，整批匯入也不可拿掉，否則兩種匯法算出不同課表。
 * - 教師聯的列在任何一個檔的班級通知單裡有 → 拿掉，不提醒；
 * - 教師聯彼此重複（同一筆出現在分科檔與逐師 PDF）→ 只留第一筆；
 * - 取消調課通知單的列只用來指認要取消的原單，不需要班級通知單，不提醒；
 * - 兩聯對不上（同班、同一天發的單、同一原訂節次，一聯調到別節，或一聯標題寫取消、一聯沒寫）→ 以班級通知單為準
 *   （使用者 2026-12-30、2026-12-31 裁示）：班級通知單那筆照常套用並提醒「兩聯不一致」（copiesDiffer），
 *   教師聯那列留著給人看、不套用（noticeWins）。
 * 不改動傳入的預覽，回傳新的一份（和 previews 同順序）。再跑一次結果相同。
 * @param {Array<object>} previews parseMovesBlocks 的結果
 * @returns {{ previews: object[], dropped: number }}
 */
export function dropTeacherDuplicatesAcrossFiles(previews) {
  const out = previews.map((p) => structuredClone(p));
  const at = (x) => `${x.date.slice(5).replace('-', '/')} 第 ${x.period} 節`;
  const fromKey = (k, m) => (k != null && m.from && m.to ? `${k}|${m.from.date}#${m.from.period}` : null);
  const contentKey = (k, m, c) => `${fromKey(k, m)}>${m.to.date}#${m.to.period}|${c ? '取消' : ''}`;
  const fullKey = (k, m, c, s) => `${contentKey(k, m, c)}|${s.issuedDate ?? ''}`;
  const notices = new Map();   // 同班同一原訂節次 → 班級通知單上的每一筆
  const seen = new Set();      // 已經有的「同一筆」
  const contents = new Set();  // 已經有的內容（不看發單日）
  for (const p of out) for (const s of p.sheets ?? []) {
    if (s.teacherCopy) continue;
    for (const m of s.moves) {
      const f = fromKey(s.classKey, m);
      if (!f) continue;
      (notices.get(f) ?? notices.set(f, []).get(f)).push({ m, s, c: saysCancel(s) });
      seen.add(fullKey(s.classKey, m, saysCancel(s), s));
      contents.add(contentKey(s.classKey, m, saysCancel(s)));
    }
  }
  let dropped = 0;
  const flagged = [];   // 兩聯不一致的班級通知單列：{ x: { m, s, c }, message }
  for (const p of out) {
    const quiet = new Set();     // 不再提醒「只出現在任課教師聯」的列（`${sheetId}#${row}`）
    let mine = 0;
    for (const s of p.sheets ?? []) {
      if (!s.teacherCopy) continue;
      const c = saysCancel(s);
      s.moves = s.moves.filter((m) => {
        const f = fromKey(s.classKey, m);
        if (!f) return true;
        const k = fullKey(s.classKey, m, c, s);
        if (seen.has(k)) { dropped++; mine++; return false; }
        seen.add(k);
        // 取消單、或內容別張單已經寫過（只是發單日不同）：不提醒「只出現在任課教師聯」
        if (s.slip === 'cancel' || contents.has(contentKey(s.classKey, m, c))) quiet.add(`${s.id}#${m.row}`);
        contents.add(contentKey(s.classKey, m, c));
        // 同一張單的兩聯發單日相同；不同天發的單（例如後來的取消單、更改單）各自配對原單，不算兩聯不一致
        const other = (notices.get(f) ?? []).filter((x) => x.s.issuedDate && x.s.issuedDate === s.issuedDate && fullKey(x.s.classKey, x.m, x.c, x.s) !== k);
        if (other.length) {
          const how = (cancel, to) => (other.some((x) => x.c !== c) ? `標題${cancel ? '寫取消' : '沒寫取消'}` : `寫調到 ${at(to)}`);
          const message = `${s.className} ${m.subject ?? '無科目'} ${at(m.from)}：教師聯${how(c, m.to)}，班級通知單${[...new Set(other.map((x) => how(x.c, x.m.to)))].join('、')}，兩聯不一致，以班級通知單為準`;
          m.noticeWins = message;
          quiet.add(`${s.id}#${m.row}`);
          for (const x of other) flagged.push({ x: x.m, message });
        }
        return true;
      });
    }
    const fix = (sheetId, row) => (w) => {
      if (w.code !== 'move_teacher_only') return w;
      const id = `${sheetId ?? w.sheetId}#${row ?? w.row}`;
      const live = (p.sheets ?? []).some((s) => s.id === (sheetId ?? w.sheetId) && s.moves.some((m) => m.row === (row ?? w.row)));
      return live && !quiet.has(id) ? w : null;
    };
    for (const s of p.sheets ?? []) {
      if (!s.teacherCopy) continue;
      for (const m of s.moves) m.warnings = m.warnings.map(fix(s.id, m.row)).filter(Boolean);
      s.warnings = s.warnings.map(fix(s.id, null)).filter(Boolean);
    }
    p.warnings = (p.warnings ?? []).map(fix(null, null)).filter(Boolean);
    p.sheets = (p.sheets ?? []).filter((s) => !s.teacherCopy || s.moves.length || s.substitutes.length);
    if (p.stats) p.stats = { ...p.stats, sheets: p.sheets.length, moves: p.sheets.reduce((n, s) => n + s.moves.length, 0), teacherDuplicates: (p.stats.teacherDuplicates ?? 0) + mine };
  }
  // 提醒只掛在班級通知單那一筆（教師聯那列不套用，不重複提醒）
  for (const p of out) for (const s of p.sheets ?? []) for (const m of s.moves) {
    const mine = flagged.filter((f) => f.x === m);
    if (!mine.length || m.copiesDiffer) continue;
    m.copiesDiffer = mine[0].message;
    const w = { severity: 'warning', code: 'move_copies_differ', message: mine[0].message };
    m.warnings.push(w);
    s.warnings.push({ ...w, row: m.row });
    p.warnings.push({ ...w, row: m.row, className: s.className, sheetId: s.id });
  }
  for (const p of out) if (p.stats) p.stats = { ...p.stats, reviews: p.warnings.filter((w) => w.severity === 'warning').length };
  return { previews: out, dropped };
}

/** 表格前面的標題（「調課通知單」那一行；可能寫「取消」「已取消」「代課」） */
function titleBefore(blocks, at) {
  for (let i = at - 1; i >= 0 && blocks[i].type === 'p'; i--) {
    const t = norm(blocks[i].text);
    if (/通知單/.test(t)) return t;
  }
  return '';
}

/**
 * 署名、發單日、調動日期寫在表格下方的一般文字裡（沒有框線的表尾，PDF 常見）時，接成表格的列。
 * 表格裡本來就有表尾的不動；遇到下一張單的標題就停。
 */
function footerRows(blocks, at) {
  if (/教務處|調動日期/.test(norm(blocks[at].rows.flat().map((c) => c.text).join('')))) return [];
  const out = [];
  for (let i = at + 1; i < blocks.length && blocks[i].type === 'p'; i++) {
    let text = toHalfWidth(blocks[i].text).trim();
    if (!text) continue;
    if (/調\s*課\s*通\s*知\s*單/.test(text)) break;
    // 調動日期被換到下一行時接回來
    if (/調動日期/.test(text) && !/止/.test(text) && blocks[i + 1]?.type === 'p') text += toHalfWidth(blocks[++i].text).trim();
    const parts = /調動日期|教務處\s*$/.test(text) && !/^\S+\s+教務處/.test(text) ? [text] : text.split(/\s+/);
    out.push(parts.map((t) => ({ paragraphs: [t], text: t, span: 1 })));
  }
  return out;
}

/** 一張表 → { sheets, skipped }：班級通知單是一張；任課教師聯依每列的班級拆成各班一張 */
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

  // 資料列到「教務處」或「調動日期」為止。資料填滿時最後一筆會和「此致」寫在同一列（Issue #78），所以「此致」列也要讀
  const isFooter = (r) => /調動日期|教務處/.test(allText[r]);
  let footer = grid.length;
  let closing = -1;
  for (let r = hr + 1; r < grid.length; r++) {
    if (isFooter(r)) { footer = r; break; }
    if (closing < 0 && /此致/.test(allText[r])) closing = r;
  }

  // 班級：表尾署名是班級 → 班級通知單，整張同一班；表尾沒有班級（署名是老師）→ 用每列自己的班級欄
  const known = ctx.classNames ?? [];
  const textsOf = (rows) => rows.flatMap((row) => { const seen = new Set(); return row.filter((c) => c && !seen.has(c) && seen.add(c)).map(cellText); });
  const footerGrid = grid.slice(closing >= 0 ? closing + 1 : footer);
  // 優先順序：「班」那列 > 「老師」那列 > 表尾其他文字；都要像班名才算
  const labelled = (label) => footerGrid.flatMap((row) => {
    const cells = [...new Set(row.filter(Boolean))].map(cellText);
    const i = cells.indexOf(label);
    return i > 0 ? cells.slice(0, i) : [];
  });
  const signOf = (texts) => pickClass(texts.filter((t) => matchOfficialClass(t, known) || SIGN_CLASS_RE.test(t)), known);
  const signed = signOf(labelled('班')) ?? signOf(labelled('老師')) ?? signOf(textsOf(footerGrid));
  const titleLine = ctx.title || allText.slice(0, hr).find((t) => /通知單/.test(t)) || '';
  // 表尾備註提到取消（例如「原調動週二音樂，取消該節調課」）：講的是先前那張單，本張照常讀，只提示
  const footerRemark = textsOf(footerGrid).find((t) => t.startsWith('※') && !/調動日期/.test(t) && CANCEL_RE.test(t));

  // 調動期間與發單日。期間只是輔助：缺日、空白都不算錯，改由各列日期推算
  let range = null;
  let partial = null;   // 期間填不完整但有年、月：拿來補各列的年份
  for (const t of allText) {
    const m = RANGE_RE.exec(t);
    if (!m) continue;
    const [y1, m1, d1, y2, m2, d2] = [m[1] ?? m[2], m[3], m[4], m[5] ?? m[6], m[7], m[8]].map((x) => (x == null ? null : Number(x)));
    if (y1) partial = ymd(y1 + 1911, m1, d1 ?? 1);
    if (d1 == null || d2 == null) continue;
    const anchorIso = ctx.semester?.startDate ?? null;
    const start = y1 ? ymd(y1 + 1911, m1, d1) : (anchorIso ? nearestYearDate(m1, d1, anchorIso) : null);
    const end = start ? ymd(y2 ? y2 + 1911 : Number(start.slice(0, 4)) + (m2 < m1 ? 1 : 0), m2, d2) : null;
    if (start && end && start <= end) range = { startDate: start, endDate: end, text: t };
  }
  const label0 = signed?.className ?? `第 ${ctx.tableIndex} 張調課單`;
  let issuedDate = null;
  for (const t of allText) {
    const m = /教務處(\d{1,2})月(\d{1,2})日/.exec(t);
    if (m) {
      const anchor = range?.startDate ?? partial ?? ctx.semester?.startDate;
      issuedDate = anchor ? nearestYearDate(Number(m[1]), Number(m[2]), anchor) : null;
    }
  }
  const anchor = range?.startDate ?? partial ?? ctx.semester?.startDate ?? null;
  if (!anchor) warn(warnings, 'error', 'moves_no_year', `${label0}：單據沒有年份，請先設定學期起訖`);
  const titleFlat = titleLine.replace(/\s/g, '');   // 印好的標題常逐字加空白
  const titleCorrect = /更改|更正/.test(titleFlat);
  const titleCancel = CANCEL_RE.test(titleFlat);
  // 同時寫更改與取消（例「更改調課通知單已取消」）多半是整張作廢後加註的：不能當有效的單套用，待使用者確認（#311）
  if (titleCorrect && titleCancel) warn(warnings, 'warning', 'moves_title_ambiguous', `${label0}：標題「${titleFlat}」同時寫更改與取消：預設「照單取消」，不調課；學校仍照這張單上課才改選「照單調課」`);
  else if (titleCancel) warn(warnings, 'info', 'moves_cancel_notice', `${label0}：取消調課通知單，用來取消先前的單`);
  if (footerRemark) warn(warnings, 'info', 'moves_footer_remark', `${label0}：表尾備註「${footerRemark.replace(/^※/, '')}」，請留意先前匯入的調課`);

  // 資料列
  const rows = [];
  for (let r = hr + 1; r < footer; r++) {
    const row = grid[r];
    const strip = (t) => (r === closing ? t.replace(/此?致/g, '') : t);
    let fromText = strip(textInRange(row, cols.from));
    let toText = strip(textInRange(row, cols.to));
    const subject = cols.subject ? strip(textInRange(row, cols.subject)) : '';
    const note = cols.note ? strip(textInRange(row, cols.note)) : '';
    const clsText = cols.cls ? strip(textInRange(row, cols.cls)) : '';
    // 空白列只剩「月日星期第節」這些印好的字；其餘內容（含國字日期）都當資料讀，讀不懂就報錯，不默默略過
    const filled = (fromText + toText).replace(/[年月日星期週周第節()/]/g, '');
    if (closing >= 0 && r > closing && !parseSlot(fromText) && !parseSlot(toText)) continue; // 「此致」之後的署名列
    if (!subject && !filled) {
      if (note && !/以下空白/.test(note) && !row[cols.note[0]]?.mergedFromAbove) warn(warnings, 'warning', 'move_note_only', `${label0} 第 ${r + 1} 列只有備註「${note}」，沒有科目與日期，請看原始單據`);
      continue;
    }
    // 表頭欄位切到一半（合併格位置和表頭不一致）時，整列剛好讀得出兩個完整時段就用它
    if ([fromText, toText].some((t) => parseSlot(t)?.period == null)) {
      const other = [cols.cls, cols.subject, cols.note].filter(Boolean);
      const cells = [...new Set(row.filter((c, i) => c && !other.some(([x, y]) => i >= x && i < y)))];
      const slots = findSlots(strip(cells.map(cellText).join('')));
      if (slots.length === 2 && slots.every((x) => x.period != null)) [fromText, toText] = slots.map((x) => x.text);
    }
    const struck = [...new Set(row.filter(Boolean))].map((c) => c.struck ?? '').join('');
    rows.push({ r, fromText, toText, subject, note, clsText, struck });
  }
  const own = rows.map((x) => (x.clsText ? readClass(x.clsText, known) : null));
  const only = new Map(own.filter(Boolean).map((c) => [classKey(c.className), c]));
  const groups = new Map();
  const groupOf = (c) => {
    const k = c ? classKey(c.className) : null;
    if (!groups.has(k)) groups.set(k, { cls: c, moves: [], substitutes: [] });
    return groups.get(k);
  };
  rows.forEach((x, i) => {
    // 班級：該列第一欄 > 表尾「班」那列 > 表尾「老師」那列
    let c = own[i] ?? signed;
    const inferred = !c && !x.clsText && only.size === 1 && x.r !== closing;   // 只有第一列寫班級、其餘留白
    if (inferred) c = [...only.values()][0];
    const group = groupOf(c);
    const sub = readSubstitute(x, c?.className ?? null);
    if (sub) { group.substitutes.push(sub); return; }
    const mv = readMove(x, c?.className ?? null, group.moves.length + 1);
    group.moves.push(mv);
    if (inferred) warn(mv.warnings, 'warning', 'move_class_inferred', `${c.className} 第 ${x.r + 1} 列沒寫班級，當成和同一張單的其他列同班，請確認`);
    if (x.clsText && !own[i] && c) mv.classGuess = x.clsText;   // 核對時整張待確認（movecheck.js）
    if (x.clsText && !own[i] && c) warn(mv.warnings, 'warning', 'move_class_fallback', `${c.className} 第 ${x.r + 1} 列班級欄「${x.clsText}」讀不出班級，依表尾署名當成 ${c.className}，請確認`);
  });
  if (!groups.size) groupOf(signed);

  /** 原訂有日期節次、改訂整個空白＝代課（換老師、不換時間），不影響課表與節數 */
  function readSubstitute({ r, fromText, toText, subject, note }, className) {
    const slot = parseSlot(fromText);
    if (!anchor || slot?.period == null || parseSlot(toText) || !isBlankSlot(toText) || CANCEL_RE.test(note)) return null;
    const date = nearestYearDate(slot.month, slot.day, anchor);
    return date ? { id: null, sheetId: null, className, subject: subject || null, from: { date, weekday: slot.weekday, period: String(slot.period) }, note: note || null, row: r + 1 } : null;
  }

  function readMove({ r, fromText, toText, subject, note, struck }, className, no) {
    const where = `（原始檔第 ${ctx.tableIndex} 張表第 ${r + 1} 列）`;
    const from = parseSlot(fromText);
    const to = parseSlot(toText);
    const mv = {
      id: null, sheetId: null, className, subject: subject || null,
      from: null, to: null, cancelled: false, note: note || null,
      raw: { subject, from: fromText, to: toText, note }, row: r + 1, warnings: [],
    };
    const label = `${className ?? ''} 第${no}筆（${subject || '無科目'}）`;
    for (const [key, slot, text] of [['from', from, fromText], ['to', to, toText]]) {
      const name = key === 'from' ? '原訂' : '改訂';
      if (!slot || slot.period == null) {
        warn(mv.warnings, 'error', 'move_row_incomplete', `${label}：${name}「${text || '空白'}」無法解析${where}`);
        continue;
      }
      const date = anchor ? nearestYearDate(slot.month, slot.day, anchor) : null;
      if (!date) { warn(mv.warnings, 'error', 'move_bad_date', `${label}：${name}日期 ${slot.month}/${slot.day} 不存在或缺年份${where}`); continue; }
      mv[key] = { date, weekday: slot.weekday, period: String(slot.period) };
      // 星期與日期矛盾：另記「照星期讀」的日期（同一週那天），換課接不回起點時再拿來試
      if (slot.weekday && slot.weekday <= 7 && weekdayOf(date) !== slot.weekday) mv[key].byWeekday = addDays(date, slot.weekday - weekdayOf(date));
      if (slot.weekday && weekdayOf(date) !== slot.weekday) {
        warn(mv.warnings, 'warning', 'move_weekday_mismatch', `${label}：星期與日期不符，${name} ${date} 實際是星期${'一二三四五六日'[weekdayOf(date) - 1]}，單據寫星期${'一二三四五六日'[slot.weekday - 1]}，以日期為準${where}`);
      }
    }
    if (!subject) warn(mv.warnings, 'warning', 'move_no_subject', `${label}：沒有科目`);
    if (/取消|作廢|撤銷|不調/.test(note)) {
      mv.cancelled = true;
      warn(mv.warnings, 'warning', 'move_cancelled', `${label}：可能已取消（備註「${note}」），預設「照單取消」，不調課`);
    } else if (wholeFileCancelled(ctx.fileName)) {
      mv.maybeCancelled = `檔名含「${CANCEL_RE.exec(ctx.fileName)[0]}」`;
    }
    if (struck && !mv.cancelled) {
      mv.struck = struck;
      warn(mv.warnings, 'warning', 'move_struck', `${label}：這一列有刪除線（「${struck}」），可能已作廢，確認後才套用${where}`);
    }
    return mv;
  }

  // 調動期間只當參考，一律以各列日期為準：有列落在期間外只提示
  const outside = (d) => !!d && (d.date < range.startDate || d.date > range.endDate);
  const narrow = range && [...groups.values()].some((g) => g.moves.some((m) => outside(m.from) || outside(m.to)) || g.substitutes.some((x) => outside(x.from)));
  if (narrow) warn(warnings, 'info', 'moves_range_narrow', `${label0}：單據期間填得較窄，已依各列日期套用`);

  // 期間沒填齊：用各列日期推算（只供顯示與存檔）
  let sheetRange = range;
  if (!range) {
    const dates = [...groups.values()].flatMap((g) => [...g.moves.flatMap((m) => [m.from?.date, m.to?.date]), ...g.substitutes.map((x) => x.from.date)]).filter(Boolean).sort();
    if (dates.length) sheetRange = { startDate: dates[0], endDate: dates.at(-1), inferred: true };
    if (dates.length) warn(warnings, 'info', 'moves_no_range', `${label0}：調動日期不完整，已依各列日期推算（${dates[0]}～${dates.at(-1)}）`);
  }

  const sheets = [];
  const skipped = [];
  for (const [k, { cls, moves, substitutes }] of groups) {
    const className = cls?.className ?? null;
    if (className && isJuniorClassName(className)) {
      skipped.push({ tableIndex: ctx.tableIndex, className, reason: '國中部班級', moves: moves.map(({ subject, from, to }) => ({ subject, from, to })) });
      continue;
    }
    const teacherCopy = !signed && moves.length > 0;
    if (titleCorrect && titleCancel) for (const m of moves) if (!m.cancelled) m.maybeCancelled = `標題「${titleFlat}」同時寫更改與取消`;
    const own = sheets.length ? [] : warnings;   // 整張表的提醒只掛一次
    const onlySubstitutes = !moves.length && substitutes.length > 0;
    if (!moves.length && !substitutes.length) warn(own, 'warning', 'moves_empty', `${label0}：調課單沒有任何資料列`);
    if (k == null && !teacherCopy && !onlySubstitutes) warn(own, 'error', 'moves_no_class', `第 ${ctx.tableIndex} 張調課單找不到班級`);
    sheets.push({
      id: null, className, classKey: k, grade: className ? gradeOfClass(className) : null,
      classText: cls?.classText ?? null, sheetNo: cls?.sheetNo ?? null, teacherCopy, issuedDate, range: sheetRange, moves, substitutes, warnings: own,
      // 更改單（含表尾備註取消先前調課）／取消單：匯入時自動找原單
      slip: titleCorrect || (!titleCancel && !!footerRemark) ? 'correct' : titleCancel ? 'cancel' : null,
      ambiguous: titleCorrect && titleCancel,
      source: { fileName: ctx.fileName ?? null, tableIndex: ctx.tableIndex },
    });
  }
  return { sheets, skipped };
}

/**
 * 日期和星期矛盾的單：照日期讀接不回起點、照星期讀（同一週那天）接得回，就採用星期的讀法並寫明。
 * 兩種讀法都接得回或都接不回就不動（照日期，維持待確認）。科目和課表相不相符之後核對時再看。
 * @returns {boolean} 有改
 */
function readByWeekday(sheet) {
  const odd = sheet.moves.flatMap((m) => ['from', 'to'].filter((k) => m[k]?.byWeekday).map((k) => [m, k]));
  if (!odd.length) return false;
  const swapped = sheet.moves.map((m) => ({ ...m, from: m.from?.byWeekday ? { ...m.from, date: m.from.byWeekday } : m.from, to: m.to?.byWeekday ? { ...m.to, date: m.to.byWeekday } : m.to }));
  if (unclosedRows(swapped).length) return false;
  const wd = (d) => `週${'一二三四五六日'[weekdayOf(d) - 1]}`;
  const md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  for (const [m, k] of odd) {
    const was = m[k].date;
    m[k] = { ...m[k], date: m[k].byWeekday, readByWeekday: was };
    m.warnings = m.warnings.filter((w) => w.code !== 'move_weekday_mismatch');
    warn(m.warnings, 'info', 'move_read_by_weekday', `${sheet.className ?? ''} 第 ${m.row} 列：單據寫 ${md(was)}（${wd(was)}）但標星期${'一二三四五六日'[m[k].weekday - 1]}，照星期讀成 ${md(m[k].date)} 換課才接得回起點，依星期判讀為 ${md(m[k].date)}`);
  }
  return true;
}

/**
 * 班級通知單的換課要接得回起點；任課教師聯只有老師自己那一半，不檢查。
 * 一個循環可能分成兩張單：單張接不回時，併同班、同一天發的單一起看，仍接不回才標待確認。
 */
function checkClosed(sheets) {
  const mine = sheets.filter((s) => !s.teacherCopy);
  for (const s of mine) {
    let alone = unclosedRows(s.moves);
    if (alone.length && readByWeekday(s)) alone = unclosedRows(s.moves);
    if (!alone.length) continue;
    const joined = new Set(unclosedRows(mine.filter((x) => x.classKey === s.classKey && x.issuedDate === s.issuedDate).flatMap((x) => x.moves)));
    // 取消單上的列不調課（也不列待確認），接不接得回都不用提醒
    const open = alone.filter((m) => joined.has(m) && !(s.slip === 'cancel' && !/更改|更正/.test(m.note ?? '')));
    for (const m of open) m.unclosed = true;
    if (open.length) warn(s.warnings, 'warning', 'moves_not_closed', `${s.className ?? `第 ${s.source.tableIndex} 張調課單`}：第 ${open.map((m) => m.row).join('、')} 列的換課和同一張單其他列對不上（改訂沒有接回原訂），待確認`);
  }
}

/**
 * 同一張單的各列換課應該互相接得起來（A 的改訂＝B 的原訂，最後接回起點）：
 * 每個節次「移出幾次」要等於「移入幾次」；不等的那一串列整串回傳。
 * 寫取消的列不算；原樣打兩次的列只算一次（套用時本來就只算一次）。
 */
function unclosedRows(moves) {
  const at = (x) => `${x.date}#${x.period}`;
  const rows = moves.filter((m) => m.from && m.to && !m.cancelled && !m.maybeCancelled);
  const parent = new Map();
  const find = (a) => { while (parent.has(a)) a = parent.get(a); return a; };
  const net = new Map();
  const seen = new Set();
  for (const m of rows) {
    const [f, t] = [at(m.from), at(m.to)];
    const [a, b] = [find(f), find(t)];
    if (a !== b) parent.set(a, b);
    const sig = `${m.subject}|${f}>${t}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    net.set(f, (net.get(f) ?? 0) + 1);
    net.set(t, (net.get(t) ?? 0) - 1);
  }
  const bad = new Set([...net].filter(([, n]) => n).map(([slot]) => find(slot)));
  return rows.filter((m) => bad.has(find(at(m.from))));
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
      if (check.results.find((r) => r.moveId === mv.id)?.superseded) continue;   // 教師聯和班級通知單不同：以班級通知單為準
      const issued = { ...(sheet.issuedDate ? { issuedDate: sheet.issuedDate } : {}), ...(mv.orderDate ? { orderDate: mv.orderDate } : {}), ...(mv.order ? { order: mv.order } : {}), ...(mv.slip ? { slip: mv.slip } : {}) };
      if (mv.cancelled && !accepted.has(mv.id)) out.push({ ...issued, slipCancel: true, id: mv.id, sheetId: sheet.id, subject: mv.subject, from: { date: mv.from.date, period: mv.from.period }, to: { date: mv.to.date, period: mv.to.period }, cancelled: true, note: mv.note });
      else if (accepted.has(mv.id)) out.push({ ...issued, id: mv.id, sheetId: sheet.id, subject: mv.subject, from: { date: mv.from.date, period: mv.from.period }, to: { date: mv.to.date, period: mv.to.period }, note: mv.note });
    }
  }
  return out;
}
