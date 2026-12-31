// 課表 docx 匯入：每班一張表 → 課表版本（待確認預覽）。
import { readDocx, tableGrid } from './docx.js';
import {
  toHalfWidth, parseChineseNumber, parseWeekday, termYearFor, ymd, addDaysIso, isTemporaryVersion, withResumes, nearestYearDate,
  classKey, gradeOfClass, isJuniorClassName, warn,
} from './common.js';

/** 非數字節次的對照（與調課單、行事曆的「第8節」「第9節」一致） */
export const SPECIAL_PERIOD_ROWS = Object.freeze([
  { re: /課後輔導|輔導課|課後[（(]輔[）)]|課輔/, period: '8', label: '課後輔導' },
  { re: /課後營隊|營隊/, period: '9', label: '課後營隊' },
]);

/** 第二個以後的詞若符合這些結尾，視為「另一科」而不是教師 */
const SUBJECT_SUFFIX = /(語|語文|學群|科學|探究|彈性|活動|教育|課程|社團|選修|補強|科技|文學|\))$/;

// 學年度只取 2～3 位數字或國字（標題前面可能緊接校名，例如「○○高中一一五學年度…」）
const TITLE_RE = /(\d{2,3}|[〇零一二三四五六七八九十]{2,3})學年度\s*第\s*(\S)\s*學期.*?課程表\s*(\S+?班)\s*(?:導師\s*[:：]\s*(\S+))?\s*$/;
const TITLE_LOOSE_RE = /課程表|課表/;
const SEPARATOR_RE = /^[／/＼\\]$/;
/** 午餐、朝會等不是課的列（或整列合併的格子） */
const BREAK_ROW_RE = /午餐|午休|午膳|用餐|打掃|整潔|清掃|休息|朝會|升旗|放學/;
/** 預覽用哪幾節算「錯誤」；存下來之後要不要暫停判定，看設定裡計入的節次（app/model.js） */
const COUNTED_RE = /^[1-7]$/;

function cleanTokens(paragraphs) {
  const raw = [];
  for (const p of paragraphs) {
    for (const line of String(p).split('\n')) {
      const t = toHalfWidth(line).replace(/\s+/g, ' ').trim();
      if (t) raw.push(t);
    }
  }
  // 「(雙語)」「(輔)」這類接在前一個詞後面
  const out = [];
  for (const t of raw) {
    if (/^[(（]/.test(t) && out.length && !SEPARATOR_RE.test(out[out.length - 1])) out[out.length - 1] += t.replace(/（/g, '(').replace(/）/g, ')');
    else out.push(t.replace(/（/g, '(').replace(/）/g, ')'));
  }
  return out;
}

/** 教師詞：被拆成單字的姓名（吳／美琍）接回去 */
function joinTeachers(tokens) {
  const out = [];
  for (const t of tokens) {
    if (out.length && out[out.length - 1].length === 1 && /^[一-鿿]$/.test(out[out.length - 1]) && /^[一-鿿]{1,2}$/.test(t)) {
      out[out.length - 1] += t;
    } else out.push(t);
  }
  return out.join('、');
}

function entryOf(tokens) {
  if (!tokens.length) return null;
  return { subject: tokens[0], teacher: joinTeachers(tokens.slice(1)) };
}

/**
 * 把一格的文字切成「科目＋教師」的組。
 * @returns {{ entries: {subject,teacher}[], separator: boolean }}
 */
export function splitCellEntries(tokens, vocab = { subjects: new Set(), teachers: new Set() }) {
  const sepIdx = tokens.findIndex((t) => SEPARATOR_RE.test(t));
  if (sepIdx >= 0) {
    const left = tokens.slice(0, sepIdx);
    const right = tokens.slice(sepIdx + 1);
    return { entries: [entryOf(left), entryOf(right)].filter(Boolean), separator: true };
  }
  const groups = [];
  for (const t of tokens) {
    if (!groups.length) { groups.push([t]); continue; }
    const isTeacher = vocab.teachers.has(t) && !vocab.subjects.has(t);
    const looksSubject = !isTeacher && (vocab.subjects.has(t) || SUBJECT_SUFFIX.test(t)) && !/^[A-Za-z .'-]+$/.test(t);
    // 一組至少要有一個教師詞才開新組（避免「科目＋科目說明」被切開）
    if (looksSubject && groups[groups.length - 1].length >= 2) groups.push([t]);
    else groups[groups.length - 1].push(t);
  }
  return { entries: groups.map(entryOf).filter(Boolean), separator: false };
}

function parsePeriodLabel(text) {
  const t = toHalfWidth(text).replace(/\s/g, '');
  const m = /第([0-9零〇一二三四五六七八九十]+)節/.exec(t);
  if (m) {
    const n = parseChineseNumber(m[1]);
    if (n != null) return { period: String(n), label: `第${n}節` };
  }
  for (const s of SPECIAL_PERIOD_ROWS) if (s.re.test(t)) return { period: s.period, label: s.label };
  return null;
}

/**
 * 節次欄的儲存格：先看第一段；認不出來時，把分成兩段的「課後／(輔)」「課後／輔導」接起來再認（時間不算）。
 * 只接「課」「輔」開頭的，只寫「課後」仍不猜。
 */
function periodLabelOf(cell) {
  const first = parsePeriodLabel(cell.paragraphs[0] ?? cell.text);
  if (first) return first;
  const joined = cell.paragraphs.join('\n').split('\n').map((x) => toHalfWidth(x).replace(/\s/g, '')).filter((x) => !/\d{1,2}:\d{2}/.test(x)).join('');
  return /^[課輔]/.test(joined) ? parsePeriodLabel(joined) : null;
}

/** 一格的詞；內容在儲存格裡的小表格時連小表格一起讀（src/import/docx.js 的 nested） */
const cellTokens = (cell) => cleanTokens(cell.nested ? cell.nested.kept ?? cell.nested.paragraphs : cell.kept ?? cell.paragraphs);

/** 小表格裡的內容排得出單一科目嗎（排不出就不讀，不猜） */
function nestedReadable(cell, tokens, vocab) {
  if (cell.nested.matrix) return false;
  const { entries, separator } = splitCellEntries(tokens, vocab);
  return !separator && entries.length === 1
    && !tokens.slice(1).some((t) => !vocab.teachers.has(t) && (vocab.subjects.has(t) || SUBJECT_SUFFIX.test(t)));
}

function parseTimes(text) {
  const times = toHalfWidth(text).match(/\d{1,2}:\d{2}/g) ?? [];
  if (times.length >= 2) return { start: times[0].padStart(5, '0'), end: times[1].padStart(5, '0') };
  return null;
}

/**
 * 備註中的版本生效日：「自11/23開始調課至期末」「某日起調課」「自10月5日起至11月20日」「自115/11/23起」
 * 年份：備註有寫（民國或西元）就用；否則依學年度＋學期推算；學年度未知時用學期起訖推算。
 * 有日期但推不出年份或日期不存在時，startDate 為 null（呼叫端列為錯誤）。
 */
export function parseVersionRemark(text, ctx) {
  const t = toHalfWidth(text).replace(/\s/g, '');
  const md = '(?<!\\d)(?:(\\d{2,4})[/年.\\-])?(\\d{1,2})[/月](\\d{1,2})(?!\\d)日?';
  const re = new RegExp(`${md}(?:起|開始)?.*?(?:至|到)(期末|學期末|學期結束|${md})`);
  const m = re.exec(t);
  const single = m ? null : new RegExp(`${md}(?:起|開始)`).exec(t);
  if (!m && !single) return null;
  const mk = (y, mo, d) => {
    if (y) { const n = Number(y); return ymd(n > 1911 ? n : n + 1911, Number(mo), Number(d)); }
    if (ctx.academicYear) return ymd(termYearFor(ctx.academicYear, ctx.term, Number(mo)), Number(mo), Number(d));
    if (ctx.semester?.startDate) return nearestYearDate(Number(mo), Number(d), ctx.semester.startDate);
    return null;
  };
  if (m) {
    const toEnd = /期末|學期/.test(m[4]);
    const startDate = mk(m[1], m[2], m[3]);
    // 迄日沒寫年份但起日有：取最接近起日的年份（跨年也對）
    const endDate = toEnd ? null : (!m[5] && m[1] && startDate ? nearestYearDate(Number(m[6]), Number(m[7]), startDate) : mk(m[5], m[6], m[7]));
    return { startDate, endDate, toSemesterEnd: toEnd, text };
  }
  return { startDate: mk(single[1], single[2], single[3]), endDate: null, toSemesterEnd: true, text };
}

/** 先掃一次所有格子，建立「科目詞」與「教師詞」字典，幫助判斷同格兩科 */
function buildVocab(tables) {
  const subjects = new Set();
  const teachers = new Set();
  for (const grid of tables) {
    for (const row of grid) {
      for (const cell of row) {
        if (!cell) continue;
        const toks = cleanTokens(cell.kept ?? cell.paragraphs);
        if (toks.length >= 2 && !SEPARATOR_RE.test(toks[0])) {
          subjects.add(toks[0]);
          if (!SEPARATOR_RE.test(toks[1])) teachers.add(toks[1]);
        }
      }
    }
  }
  return { subjects, teachers };
}

/** 班名（高二甲班、初二乙班…）。班級課表的格子是「科目／教師」，教師個人課表的格子是「科目／班級」 */
const CLASS_TOKEN_RE = /^[高初國][一二三][^\s/／()（）]{1,2}班?$/;

/**
 * 是不是教師個人課表：有課的格子裡，一半以上寫的是班級而不是老師。
 * 教師個人課表的標題常寫導師班（「…課程表 高三甲班 導師：○○○(18)」），照讀會變成那一班的課表，而且整份是錯的。
 */
function isTeacherTable(grid, homeroom) {
  const seen = new Set();
  let filled = 0;
  let classes = 0;
  for (const row of grid) {
    for (const cell of row) {
      if (!cell || seen.has(cell)) continue;
      seen.add(cell);
      const toks = cellTokens(cell);
      if (toks.length < 2 || toks.some((t) => /\d{1,2}:\d{2}/.test(t))) continue;
      filled++;
      if (toks.slice(1).some((t) => CLASS_TOKEN_RE.test(t.replace(/\s/g, '')))) classes++;
    }
  }
  const hours = /\(\d+(\.\d+)?\)$/.test(homeroom ?? '');   // 教師課表的「導師」欄後面帶節數
  return classes >= (hours ? 1 : 2) && classes * 2 >= filled;
}

/**
 * 解析課表 docx（或文字型 PDF）。
 * @param {ArrayBuffer|Uint8Array} data
 * @param {object} [options]
 * @param {{startDate:string,endDate:string}} [options.semester] 學期起訖，用來補版本起訖
 * @param {'group'|'parity'} [options.pairMode='group'] 同格兩科但沒有斜線時的預設解讀
 * @param {string} [options.fileName]
 */
export async function parseTimetableDocx(data, options = {}) {
  return parseTimetableBlocks(await readDocx(data), options);
}

export function parseTimetableBlocks(blocks, options = {}) {
  const pairMode = options.pairMode ?? 'group';
  const semester = options.semester ?? null;
  const warnings = [];
  const skipped = [];
  const found = [];

  // 1) 依序配對「標題段落 → 表格 → 備註段落」
  let pendingTitle = null;
  let current = null;
  for (const b of blocks) {
    if (b.type === 'p') {
      const text = toHalfWidth(b.text).trim();
      if (!text) continue;
      if (TITLE_LOOSE_RE.test(text) && /班/.test(text)) {
        pendingTitle = text;
        current = null;
      } else if (current && /^※/.test(text)) {
        current.remarks.push(text);
      } else if (!current && pendingTitle && /^※/.test(text)) {
        // 表格前的備註
      }
    } else if (b.type === 'table') {
      current = { title: pendingTitle, table: b, remarks: [] };
      found.push(current);
      pendingTitle = null;
    }
  }

  const grids = found.map((f) => tableGrid(f.table));
  const teacherTables = new Set(grids.map((g, i) => (isTeacherTable(g, TITLE_RE.exec(found[i].title ?? '')?.[4]) ? i : -1)));
  const vocab = buildVocab(grids.filter((_, i) => !teacherTables.has(i)));
  const classes = [];
  let academicYear = null;
  let term = null;

  found.forEach((f, idx) => {
    const grid = grids[idx];
    if (teacherTables.has(idx)) {
      skipped.push({ tableIndex: idx + 1, teacher: true, reason: '教師個人課表（格子寫的是班級，不是任課老師），不是班級課表' });
      return;
    }
    const tm = f.title ? TITLE_RE.exec(f.title) : null;
    const className = tm ? tm[3] : (f.title?.match(/(\S+班)/)?.[1] ?? null);
    if (!className) {
      skipped.push({ tableIndex: idx + 1, reason: '找不到班級標題' });
      warn(warnings, 'warning', 'timetable_no_title', `第 ${idx + 1} 張表找不到「…課程表 ○○班」標題，已略過`, { tableIndex: idx + 1 });
      return;
    }
    if (isJuniorClassName(className) || gradeOfClass(className) == null) {
      skipped.push({ tableIndex: idx + 1, className, reason: '非高中部班級' });
      return;
    }
    const ay = tm ? parseChineseNumber(tm[1]) : null;
    const tr = tm ? parseChineseNumber(tm[2]) : null;
    if (ay) academicYear = academicYear ?? ay;
    if (tr) term = term ?? tr;
    // 少了整天的欄位＝那幾天的缺曠會全部對不到科目，不能當完整課表用；欄位在、整欄空白才是「那天沒課」
    const lack = missingWeekdays(grid);
    if (lack.length) {
      const reason = `課表沒有${lack.map((d) => `星期${'日一二三四五六'[d]}`).join('、')}的欄位`;
      skipped.push({ tableIndex: idx + 1, className, reason });
      warn(warnings, 'error', 'timetable_missing_weekdays', `${className}：第 ${idx + 1} 張表${reason.slice(2)}，沒有匯入。請用完整的課表`, { tableIndex: idx + 1 });
      return;
    }
    const cls = parseClassTable(grid, {
      // 每一列占的格線欄數；PDF 的表格格子都是滿的，沒有另外記
      widths: grid.map((row, r) => f.table.widths?.[r] ?? row.length),
      className, homeroom: tm?.[4] ?? null, academicYear: ay ?? academicYear, term: tr ?? term,
      remarks: f.remarks, vocab, pairMode, semester, tableIndex: idx + 1, fileName: options.fileName,
    });
    classes.push(cls);
  });

  if (!found.length) warn(warnings, 'error', 'timetable_no_table', '檔案中找不到任何表格');
  const teachers = skipped.filter((s) => s.teacher);
  if (teachers.length) warn(warnings, 'warning', 'timetable_teacher_table', `${teachers.length} 張表是教師個人課表（格子寫的是班級，不是任課老師），沒有匯入（第 ${teachers.slice(0, 8).map((s) => s.tableIndex).join('、')}${teachers.length > 8 ? '…' : ''} 張表）`);
  if (blocks.fromPdf) {
    if (blocks.tagged) warn(warnings, 'info', 'pdf_source', '這份課表由 PDF 讀出');
    else warn(warnings, 'warning', 'pdf_untagged', '這份 PDF 沒有段落標記，格子裡換行的長科目名可能被拆成「科目＋教師」，套用前請核對，或改匯入 Word 檔');
  }
  // 同一班在一個檔案裡有兩張不一樣的表：不猜用哪一張
  for (const c of classes) {
    const same = classes.filter((x) => x.classKey === c.classKey && x.version.id === c.version.id);
    if (same.length > 1 && new Set(same.map((x) => JSON.stringify(x.version.cells))).size > 1) {
      const tables = `這個檔案裡有 ${same.length} 張內容不同的課表（第 ${same.map((x) => x.source.tableIndex).join('、')} 張表）`;
      warn(c.warnings, 'error', 'timetable_duplicate_class', `${c.className}：${tables}，請確認要用哪一張`);
      c.version.readIssues = [...(c.version.readIssues ?? []), ...differingPeriods(same.map((x) => x.version.cells))
        .map((period) => ({ code: 'timetable_duplicate_class', period, message: `${tables}，第${period}節內容不同` }))];
    }
  }
  for (const c of classes) warnings.push(...c.warnings.map((w) => ({ ...w, className: c.className })));

  return {
    kind: 'timetable',
    academicYear, term,
    classes,
    skipped,
    warnings,
    stats: {
      tables: found.length,
      classes: classes.length,
      skipped: skipped.length,
      cells: classes.reduce((s, c) => s + c.stats.cells, 0),
      reviewCells: classes.reduce((s, c) => s + c.stats.reviewCells, 0),
      errors: warnings.filter((w) => w.severity === 'error').length,
      reviews: warnings.filter((w) => w.severity === 'warning').length,
    },
  };
}

/** 幾份課表格子裡，內容不一樣的節次 */
function differingPeriods(list) {
  const at = (cells, wd, p) => JSON.stringify(cells[wd]?.[p] ?? null);
  const out = new Set();
  for (const cells of list) {
    for (const [wd, row] of Object.entries(cells)) {
      for (const p of Object.keys(row)) if (list.some((other) => at(other, wd, p) !== at(cells, wd, p))) out.add(p);
    }
  }
  return [...out].sort((a, b) => Number(a) - Number(b));
}

/** 標頭列（含週一～週五）與各星期的欄位；找不到時 headerRow＝-1 */
function weekdayHeader(grid) {
  let headerRow = -1;
  const dayCols = new Map(); // gridCol → weekday
  for (let r = 0; r < Math.min(grid.length, 4) && headerRow < 0; r++) {
    const seen = new Map();
    grid[r].forEach((cell, c) => {
      if (!cell) return;
      const t = toHalfWidth(cell.text).replace(/\s/g, '');
      const m = /^(?:週|星期|周)?([一二三四五六日])$/.exec(t) ?? /^(?:週|星期|周)([一二三四五六日])/.exec(t);
      if (m) seen.set(c, parseWeekday(m[1]));
    });
    if (new Set(seen.values()).size >= 3) { headerRow = r; for (const [c, w] of seen) dayCols.set(c, w); }
  }
  return { headerRow, dayCols };
}

/** 標頭列少了星期一～五的哪幾天；整個標頭都找不到時另外報錯，這裡回傳空陣列 */
function missingWeekdays(grid) {
  const { headerRow, dayCols } = weekdayHeader(grid);
  if (headerRow < 0) return [];
  const have = new Set(dayCols.values());
  return [1, 2, 3, 4, 5].filter((d) => !have.has(d));
}

function parseClassTable(grid, ctx) {
  const warnings = [];
  const issues = [];   // 沒讀對的地方：跟著課表版本保存，影響計入節次的要暫停判定（#269）
  const problem = (code, message, { period = null, weekday = null } = {}) => {
    const at = { ...(weekday ? { weekday } : {}), ...(period != null ? { period } : {}) };
    issues.push({ code, message, ...at });
    warn(warnings, period == null || COUNTED_RE.test(period) ? 'error' : 'info', code, `${ctx.className}：${message}`, at);
  };
  const wdName = (wd) => `週${'一二三四五六日'[wd - 1]}`;
  const { headerRow, dayCols } = weekdayHeader(grid);
  const cells = {};
  const periodTimes = {};
  const cellNotes = [];
  let cellCount = 0;
  let reviewCells = 0;
  const addNote = (note) => {
    if (!COUNTED_RE.test(note.period) && note.severity === 'warning') note.severity = 'info';
    cellNotes.push(note);
    if (note.severity !== 'info') reviewCells++;
  };
  if (headerRow < 0) {
    problem('timetable_no_header', '找不到「週一～週五」標頭列');
  } else {
    // 節次欄：第一個星期欄左邊、能判讀成節次的格子（左邊可能還有合併的「上午／下午」欄）
    const firstDayCol = Math.min(...dayCols.keys());
    const weekdays = [...new Set(dayCols.values())];
    const headerWidth = ctx.widths[headerRow];
    for (let r = headerRow + 1; r < grid.length; r++) {
      const row = grid[r];
      let first = null;
      let pl = null;
      for (let c = 0; c < Math.min(firstDayCol, row.length) && !pl; c++) {
        const cell = row[c];
        if (!cell || cell === first) continue;
        first = cell;
        pl = periodLabelOf(cell);
      }
      if (!pl) {
        // 有課、卻看不出第幾節的列不可以默默略過（午餐、打掃等列除外）
        const busy = [...new Set(row.filter((cell, c) => cell && dayCols.has(c)))].filter((cell) => cellTokens(cell).length);
        const whole = toHalfWidth([...new Set(row.filter(Boolean))].map((c) => (c.nested ? c.nested.paragraphs.join('') : c.text)).join('')).replace(/\s/g, '');
        if (busy.length && !BREAK_ROW_RE.test(whole)) {
          problem('timetable_row_unread', `第 ${ctx.tableIndex} 張表第 ${r + 1} 列有內容（「${busy.slice(0, 2).map((c) => cellTokens(c).join('/')).join('」「')}」），但看不出是第幾節，這一列沒有讀入`);
        }
        continue;
      }
      const times = parseTimes(first.text);
      if (times) periodTimes[pl.period] = times;
      // 這一列比標頭少（或多）儲存格：看不出是哪一天，後面的格子可能整排移位，整列不讀
      if (ctx.widths[r] !== headerWidth) {
        problem('timetable_row_width', `第 ${ctx.tableIndex} 張表第 ${r + 1} 列（第${pl.period}節）的儲存格和星期標頭對不上，看不出${ctx.widths[r] < headerWidth ? '少' : '多'}的是哪一格，這一列沒有讀入`, { period: pl.period });
        continue;
      }
      // 沒有儲存格和空白儲存格不一樣：空白＝那節沒課；沒有儲存格＝讀不到
      const missing = new Set([...dayCols].filter(([c]) => !row[c]).map(([, wd]) => wd));
      for (const wd of missing) problem('timetable_cell_missing', `${wdName(wd)}第${pl.period}節：這一列沒有這一格，讀不到有沒有課`, { period: pl.period, weekday: wd });
      // 每個儲存格蓋到哪幾個星期（同一個星期占兩欄只算一個）：橫跨兩天以上的，每一天都讀
      const daysOf = new Map();
      row.forEach((cell, c) => {
        const wd = dayCols.get(c);
        if (!wd || !cell) return;
        if (!daysOf.has(cell)) daysOf.set(cell, new Set());
        daysOf.get(cell).add(wd);
      });
      // 同一天可能有多個儲存格（例如課後輔導分兩組）
      const perDay = new Map();
      const spans = [];
      for (const [cell, days] of daysOf) {
        const tokens = cellTokens(cell);
        if (days.size === weekdays.length && BREAK_ROW_RE.test(tokens.join(''))) continue;   // 整列合併的午餐、朝會等照舊不讀
        for (const wd of days) {
          if (missing.has(wd)) continue;
          if (!perDay.has(wd)) perDay.set(wd, []);
          perDay.get(wd).push(cell);
        }
        if (days.size > 1 && tokens.length && (!cell.nested || nestedReadable(cell, tokens, ctx.vocab))) spans.push({ tokens, days: [...days] });
      }
      for (const [wd, list] of perDay) {
        const all = list.map((cell) => ({ cell, tokens: cellTokens(cell) }));
        const parsed = all.filter((x) => x.tokens.length);
        for (const cell of list) {
          const struck = cell.nested ? cell.nested.struck : cell.struck;
          if (struck) addNote({ weekday: wd, period: pl.period, raw: struck, interpretation: 'struck', severity: 'warning', message: `有刪除線的文字「${struck}」當作已刪掉、沒有讀，請確認` });
        }
        if (!parsed.length) continue;
        const raw = parsed.map((x) => x.tokens.join('/')).join(' | ');
        if (parsed.some((x) => x.cell.nested && !nestedReadable(x.cell, x.tokens, ctx.vocab))) {
          problem('timetable_nested_unread', `${wdName(wd)}第${pl.period}節：內容在儲存格裡的小表格中（「${raw}」），排不出單一科目，這一格沒有讀入`, { period: pl.period, weekday: wd });
          continue;
        }
        cellCount++;
        const where = { weekday: wd, period: pl.period, raw };
        let value;
        let note = null;
        if (all.length === 2) {
          // 同一天同一節左右分兩格（使用者 2026-12-14）：左＝雙週、右＝單週；空的一半＝該週沒課
          const side = (x) => {
            if (!x.tokens.length) return null;
            const es = splitCellEntries(x.tokens, ctx.vocab).entries;
            return es.length === 1 ? { subject: es[0].subject, teacher: es[0].teacher } : combineGroup(es);
          };
          const even = side(all[0]);
          const odd = side(all[1]);
          value = { even, odd };
          const oneEmpty = !even || !odd;
          note = {
            ...where, interpretation: 'parity', severity: oneEmpty ? 'warning' : 'info',
            message: `左右分兩格：雙週「${even?.subject ?? '（無課）'}」、單週「${odd?.subject ?? '（無課）'}」${oneEmpty ? '，有一半是空的，請確認' : ''}`,
          };
        } else if (all.length > 2) {
          // 三格以上：規則未定，暫時當作分組同時上課，請使用者確認
          const entries = parsed.map((x) => splitCellEntries(x.tokens, ctx.vocab).entries).flat();
          value = combineGroup(entries);
          note = { ...where, interpretation: 'group', severity: 'warning', message: `同一節分成 ${all.length} 格，暫時當作分組同時上課，請確認` };
        } else {
          const { cell, tokens } = parsed[0];
          let { entries, separator } = splitCellEntries(tokens, ctx.vocab);
          // 有斜線但字典判斷不出第二科：偶數個詞時對半切（科目/教師/科目/教師）
          if (cell.diagonal && entries.length === 1 && tokens.length >= 4 && tokens.length % 2 === 0) {
            const h = tokens.length / 2;
            entries = [entryOf(tokens.slice(0, h)), entryOf(tokens.slice(h))];
          }
          if (entries.length === 1) {
            value = { subject: entries[0].subject, teacher: entries[0].teacher };
            if (cell.diagonal) note = { ...where, interpretation: 'single', severity: 'warning', message: '格子有斜線但只讀到一門課，請確認' };
          } else if (cell.diagonal || separator) {
            // 線左（先出現）＝雙週、線右（後出現）＝單週
            value = { even: entries[0], odd: entries[1] };
            note = {
              ...where, interpretation: 'parity', severity: entries.length > 2 ? 'error' : 'info',
              message: `單雙週：雙週「${entries[0].subject}」、單週「${entries[1].subject}」${cell.diagonal ? '（偵測到斜線）' : '（以「／」分隔）'}`,
            };
          } else if (ctx.pairMode === 'parity') {
            value = { even: entries[0], odd: entries[1] };
            note = { ...where, interpretation: 'parity', severity: 'warning', message: `同格兩科、沒有斜線，依設定當作單雙週（雙週「${entries[0].subject}」、單週「${entries[1].subject}」），請確認` };
          } else {
            value = combineGroup(entries);
            note = { ...where, interpretation: 'group', severity: 'warning', message: `同格 ${entries.length} 科、沒有斜線，當作分組同時上課「${value.subject}」，請確認不是單雙週` };
          }
        }
        if (!cells[wd]) cells[wd] = {};
        const had = cells[wd][pl.period];
        if (had !== undefined && JSON.stringify(had) !== JSON.stringify(value)) {
          const kept = COUNTED_RE.test(pl.period);   // 第1～7節保留先讀到的；其他節照舊由後面那一列蓋掉
          problem('timetable_period_twice', `第 ${ctx.tableIndex} 張表有兩列都是第${pl.period}節，${wdName(wd)}內容不同（「${raw}」那一列${kept ? '沒有' : '有'}採用），請確認節次欄`, { period: pl.period, weekday: wd });
          if (kept) continue;
        }
        cells[wd][pl.period] = value;
        if (note) {
          addNote(note);
          if (entriesOverflow(note)) issues.push({ code: 'cell_parity', message: `${wdName(wd)}第${pl.period}節：${note.message}`, period: pl.period, weekday: wd });
        }
        if (parsed.some((x) => x.cell.nested)) {
          addNote({ ...where, interpretation: 'nested', severity: 'warning', message: `內容在儲存格裡的小表格中，讀成「${value.subject ?? raw}」${value.teacher ? `（${value.teacher}）` : ''}，請確認` });
        }
      }
      for (const { tokens, days } of spans) {
        const read = days.filter((wd) => cells[wd]?.[pl.period] !== undefined);
        if (!read.length) continue;
        addNote({ weekday: days[0], days, period: pl.period, raw: tokens.join('/'), interpretation: 'span', severity: 'warning', message: `一格橫跨${days.map(wdName).join('、')}，每一天都讀入「${tokens.join('/')}」，請確認` });
      }
    }
    if (!cellCount) problem('timetable_no_cells', '有「週一～週五」標頭列，但一格課都沒讀到，請確認節次欄（第1節、第2節…）的格式');
    else if (!Object.keys(periodTimes).length) warn(warnings, 'info', 'timetable_no_times', `${ctx.className}：沒有讀到各節時間`);
  }

  // 版本起訖
  let startDate = ctx.semester?.startDate ?? null;
  let endDate = ctx.semester?.endDate ?? null;
  let effective = null;
  for (const rm of ctx.remarks) {
    if (/單週|雙週/.test(rm)) continue;
    const v = parseVersionRemark(rm, ctx);
    if (v && !v.startDate) {
      problem('timetable_remark_bad_date', `備註「${rm.replace(/^※/, '')}」有生效日期，但推不出正確的年月日（日期不存在，或缺學年度且尚未設定學期起訖），請確認這份課表的生效期間`);
    } else if (v) {
      effective = v;
      if (v.startDate) startDate = v.startDate;
      if (v.endDate) endDate = v.endDate;
      warn(warnings, 'warning', 'timetable_version_from_remark',
        `${ctx.className}：備註「${rm.replace(/^※/, '')}」→ 這份課表自 ${v.startDate ?? '?'} 起生效${v.endDate ? `至 ${v.endDate}` : '至學期末'}。${v.startDate && ctx.semester && v.startDate > ctx.semester.startDate ? `${ctx.semester.startDate}～${addDaysIso(v.startDate, -1)} 需要另一份（調整前的）課表。` : ''}`,
        { startDate: v.startDate });
    } else if (/調課|調整|異動|更動|變更/.test(rm) && /\d{1,2}[/月]\d{1,2}/.test(toHalfWidth(rm))) {
      problem('timetable_remark_bad_date', `備註「${rm.replace(/^※/, '')}」有日期，但看不出生效期間（需要「自○/○起」或「○/○…至期末」），請確認這份課表的生效期間`);
    } else if (/調課|調整|異動|更動|變更/.test(rm)) {
      warn(warnings, 'warning', 'timetable_remark_no_date', `${ctx.className}：備註「${rm.replace(/^※/, '')}」提到調整但沒有日期，請確認這份課表的生效期間`);
    }
  }
  if (!startDate || !endDate) {
    warn(warnings, 'info', 'timetable_dates_pending', `${ctx.className}：尚未設定學期起訖，版本起訖待行事曆匯入後補上`);
  }
  for (const n of cellNotes) if (n.severity !== 'info') warnings.push({ severity: n.severity, code: `cell_${n.interpretation}`, message: `${ctx.className} ${(n.days ?? [n.weekday]).map(wdName).join('、')}第${n.period}節：${n.message}`, weekday: n.weekday, period: n.period });

  const label = `${ctx.className}${effective?.startDate ? `（${effective.startDate.slice(5).replace('-', '/')}起）` : ''}`;
  return {
    className: ctx.className,
    classKey: classKey(ctx.className),
    grade: gradeOfClass(ctx.className),
    homeroomTeacher: ctx.homeroom,
    academicYear: ctx.academicYear,
    term: ctx.term,
    version: {
      id: `${classKey(ctx.className)}@${effective?.startDate ?? 'start'}`,
      label,
      startDate,
      endDate,
      startsFromRemark: !!effective?.startDate,
      endsAtSemesterEnd: effective ? effective.toSemesterEnd : true,
      cells,
      ...(issues.length ? { readIssues: issues } : {}),
    },
    periodTimes,
    remarks: ctx.remarks,
    cellNotes,
    source: { fileName: ctx.fileName ?? null, tableIndex: ctx.tableIndex },
    warnings,
    stats: { cells: cellCount, reviewCells },
  };
}

/** 單雙週格子讀到三門以上：後面的沒有地方放，屬於沒讀對 */
const entriesOverflow = (note) => note.interpretation === 'parity' && note.severity === 'error';

function combineGroup(entries) {
  const uniq = [];
  for (const e of entries) if (!uniq.some((u) => u.subject === e.subject && u.teacher === e.teacher)) uniq.push(e);
  if (uniq.length === 1) return { subject: uniq[0].subject, teacher: uniq[0].teacher };
  return {
    subject: uniq.map((e) => e.subject).join('／'),
    teacher: uniq.map((e) => e.teacher).filter(Boolean).join('／'),
    group: uniq,
  };
}

/**
 * 同一班多份課表（不同生效日）→ 依開始日排序，前一版的結束日＝下一版開始前一天，最後一版到學期末。
 * 自訂的結束日不延長：endsAtSemesterEnd 為 false（備註寫明「至○月○日」、使用者改過），或最後一版已有早於學期末的結束日。
 * 第一版若晚於學期開始，報缺口。
 */
export function assembleVersions(versions, semester) {
  const warnings = [];
  versions = versions.filter((v) => !v.resumes);   // 接回段是推出來的，每次重排重新產生
  const startOf = (v) => v.startDate ?? semester?.startDate ?? '';
  // 內容相同且生效日相同（沒標日期＝開學日）的版本只留第一份（例如同一份課表匯入兩次）；
  // 排序後只合併「相鄰」且內容相同的版本。中間隔著別的版本時（X → Y → 改回 X）要保留，不能併掉。
  const cellsKey = (v) => JSON.stringify(v.cells ?? {});
  // 寫明提早結束的日期；沒寫＝到學期末
  const endOf = (v) => ((v.endsAtSemesterEnd ?? !(v.endDate && semester && v.endDate < semester.endDate)) ? '' : v.endDate ?? '');
  const seen = new Map();
  const uniq = [];
  versions.forEach((v, i) => {
    const k = `${cellsKey(v)}@${startOf(v)}`;
    const had = seen.get(k);
    if (!had) { seen.set(k, { v, i }); uniq.push(seen.get(k)); return; }
    if (endOf(had.v) === endOf(v)) return;
    // 只有結束日不同：留涵蓋比較久的那一份（和匯入順序無關），並提醒核對
    warn(warnings, 'warning', 'version_end_differs', `有兩份內容相同、都從 ${startOf(v) || '開學日'} 開始的課表，結束日不同（${[had.v, v].map((x) => endOf(x) || '學期末').sort().join('、')}），採用比較晚的，請確認`);
    if (endOf(had.v) && (!endOf(v) || endOf(v) > endOf(had.v))) had.v = v;
  });
  const list = [];
  for (const { v } of uniq.sort((a, b) => startOf(a.v).localeCompare(startOf(b.v)) || a.i - b.i)) {
    const prev = list[list.length - 1];
    if (prev && cellsKey(prev) === cellsKey(v) && (prev.endsAtSemesterEnd ?? true)) {
      // 內容和原版相同的短期版：原版本來就涵蓋，不能讓原版跟著提早結束
      if (isTemporaryVersion(v, semester)) continue;
      // 併成一版：結束日改看後面那一份
      prev.endDate = v.endDate;
      if (v.endsAtSemesterEnd !== undefined) prev.endsAtSemesterEnd = v.endsAtSemesterEnd;
      continue;
    }
    list.push({ ...v });
  }
  if (semester) {
    const unknown = list.filter((v) => !v.startDate);
    if (unknown.length > 1) {
      warn(warnings, 'error', 'version_order_unknown', `有 ${unknown.length} 份內容不同的課表都沒有生效日期，無法判斷先後，請手動設定起訖`);
    }
  }
  list.forEach((v, i) => {
    if (!v.startDate && semester) v.startDate = semester.startDate;
    const next = list[i + 1];
    if (next && startOf(next) > v.startDate) {
      const before = addDaysIso(startOf(next), -1);
      v.endDate = v.endsAtSemesterEnd === false && v.endDate && v.endDate < before ? v.endDate : before;
    } else if (semester && (v.endsAtSemesterEnd ?? !(v.endDate && v.endDate < semester.endDate))) v.endDate = semester.endDate;
  });
  if (semester && list.length && list[0].startDate > semester.startDate) {
    warn(warnings, 'error', 'version_gap_start', `${semester.startDate}～${addDaysIso(list[0].startDate, -1)} 沒有課表，請匯入調整前的課表`, { startDate: semester.startDate, endDate: addDaysIso(list[0].startDate, -1) });
  }
  return { versions: semester?.endDate ? withResumes(list, semester) : list, warnings };
}
