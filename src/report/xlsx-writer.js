// 極簡 .xlsx 產生器（無相依套件）：支援文字、數字、公式（附計算結果）、樣式、合併儲存格、欄寬、凍結窗格、A4 列印設定。

import { createZip } from './zip.js';
import { INK, MUTE, LINE, HEAD, ZEBRA, STATUS, NOTE_BG, WHITE } from './palette.js';

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // XML 1.0 不允許的字元：控制字元、U+FFFE／U+FFFF、落單的代理字元（UTF-16 surrogate）
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');

/** Excel 會把文字裡的 _xHHHH_ 解碼成字元；原文就是這種寫法時，把開頭的底線寫成 _x005F_ 才會照原樣顯示 */
export const escCellText = (s) => esc(String(s).replace(/_(x[0-9A-Fa-f]{4}_)/g, '_x005F_$1'));

/** 工作表名稱用在公式、列印標題時的寫法：'名稱'，名稱裡的單引號要寫兩次 */
export const quoteSheet = (name) => `'${String(name).replace(/'/g, "''")}'`;

/** Excel 工作表名稱規則：1～31 字、不可含 \ / ? * [ ] : 與控制字元、不可全為空白、首尾不可為單引號、不可叫 History */
export function validateSheetName(name) {
  const n = String(name ?? '');
  if (!n.trim() || n.length > 31 || /[\\/?*[\]:\u0000-\u001f]/.test(n) || n.startsWith("'") || n.endsWith("'") || n.toLowerCase() === 'history') {
    throw new Error(`工作表名稱不合法：${n}`);
  }
  return n;
}

export function colName(c) {
  let s = '';
  for (let n = c; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
export const ref = (r, c) => `${colName(c)}${r}`;
export function parseRef(a) {
  const m = /^([A-Z]+)(\d+)$/.exec(a);
  let c = 0;
  for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
  return { r: Number(m[2]), c };
}

import { FONT, PT } from './theme.js';
// [名稱, 字型, 填色, 框線, 對齊, 數字格式]
const FONTS = [
  { sz: PT.body }, { sz: PT.body, b: true }, { sz: PT.title, b: true, color: INK }, { sz: PT.dense, color: MUTE },
  { sz: PT.body, b: true, color: INK }, { sz: PT.head, b: true, color: INK }, { sz: PT.body, b: true, color: STATUS.reached.text },
  { sz: PT.body, b: true, color: STATUS.ok.text }, { sz: PT.body, b: true, color: STATUS.near.text }, { sz: PT.dense },
  { sz: PT.head, b: true, color: STATUS.reached.text }, { sz: PT.head, b: true, color: STATUS.ok.text }, { sz: PT.head, b: true, color: STATUS.near.text }, { sz: PT.head, b: true, color: STATUS.paused.text },
];
const FILLS = [null, 'gray125', HEAD, ZEBRA, STATUS.reached.bg, STATUS.ok.bg, STATUS.near.bg, ZEBRA, NOTE_BG, STATUS.reached.strong, STATUS.ok.strong, STATUS.near.strong, STATUS.paused.strong];
const STYLES = {
  default: [0, 0, 0, null],
  title: [2, 0, 0, { v: 'center' }],
  sub: [3, 0, 0, { v: 'center' }],
  note: [3, 0, 0, { h: 'left', v: 'top', wrap: true }],
  section: [5, 0, 2, { v: 'bottom' }],
  lead: [5, 2, 0, { h: 'left', v: 'center', wrap: true }],
  th: [4, 2, 1, { h: 'center', v: 'center', wrap: true }],
  th2: [1, 8, 1, { h: 'center', v: 'center', wrap: true }],
  td: [0, 0, 1, { h: 'left', v: 'center', wrap: true }],
  tdc: [0, 0, 1, { h: 'center', v: 'center', wrap: true }],
  tdn: [0, 0, 1, { h: 'center', v: 'center' }],
  dim: [3, 0, 1, { h: 'center', v: 'center' }],
  label: [1, 2, 1, { h: 'left', v: 'center', wrap: true }],
  total: [1, 2, 1, { h: 'center', v: 'center' }],
  totalL: [1, 2, 1, { h: 'left', v: 'center', wrap: true }],
  pct: [0, 0, 1, { h: 'center', v: 'center' }, 164],
  bad: [6, 4, 1, { h: 'center', v: 'center', wrap: true }],
  ok: [7, 5, 1, { h: 'center', v: 'center', wrap: true }],
  warn: [8, 6, 1, { h: 'center', v: 'center', wrap: true }],
  badL: [6, 4, 1, { h: 'left', v: 'center', wrap: true }],
  okL: [7, 5, 1, { h: 'left', v: 'center', wrap: true }],
  warnL: [8, 6, 1, { h: 'left', v: 'center', wrap: true }],
  detail: [9, 7, 1, { h: 'left', v: 'center', wrap: true }],
  mark: [1, 8, 1, { h: 'center', v: 'center' }],
  bannerBad: [10, 4, 1, { h: 'left', v: 'center', wrap: true }],
  bannerOk: [11, 5, 1, { h: 'left', v: 'center', wrap: true }],
  bannerWarn: [12, 6, 1, { h: 'left', v: 'center', wrap: true }],
  bannerMuted: [13, 8, 1, { h: 'left', v: 'center', wrap: true }],
};
const STYLE_NAMES = Object.keys(STYLES);
const sIdx = (name) => {
  const i = STYLE_NAMES.indexOf(name ?? 'default');
  if (i < 0) throw new Error(`未定義的樣式：${name}`);
  return i;
};

function stylesXml() {
  const fonts = FONTS.map((f) => `<font>${f.b ? '<b/>' : ''}<sz val="${f.sz}"/>${f.color ? `<color rgb="FF${f.color}"/>` : ''}<name val="${FONT}"/><family val="2"/><charset val="136"/></font>`).join('');
  const fills = FILLS.map((f) => (f === null ? '<fill><patternFill patternType="none"/></fill>'
    : f === 'gray125' ? '<fill><patternFill patternType="gray125"/></fill>'
      : `<fill><patternFill patternType="solid"><fgColor rgb="FF${f}"/><bgColor indexed="64"/></patternFill></fill>`)).join('');
  const side = (n) => `<${n} style="thin"><color rgb="FF${LINE}"/></${n}>`;
  const borders = `<border><left/><right/><top/><bottom/><diagonal/></border><border>${side('left')}${side('right')}${side('top')}${side('bottom')}<diagonal/></border><border><left/><right/><top/>${side('bottom')}<diagonal/></border><border>${side('left')}${side('right')}<top style="medium"><color rgb="FF${INK}"/></top>${side('bottom')}<diagonal/></border>`;
  // 後半段是同一批樣式的「週界」版本（上框粗線），cell.weekTop 用
  const xfs = [false, true].flatMap((weekTop) => STYLE_NAMES.map((n) => {
    const [font, fill, base, al, fmt] = STYLES[n];
    const border = weekTop && base === 1 ? 3 : base;
    const align = al ? `<alignment${al.h ? ` horizontal="${al.h}"` : ''}${al.v ? ` vertical="${al.v}"` : ''}${al.wrap ? ' wrapText="1"' : ''}/>` : '';
    return `<xf numFmtId="${fmt ?? 0}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1"${fmt ? ' applyNumberFormat="1"' : ''}${align ? ' applyAlignment="1"' : ''}>${align}</xf>`;
  })).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.0%"/></numFmts><fonts count="${FONTS.length}">${fonts}</fonts><fills count="${FILLS.length}">${fills}</fills><borders count="4">${borders}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${STYLE_NAMES.length * 2}">${xfs}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}


/** 顯示寬度（以 Excel 欄寬單位計：半形 1、全形／中文 2） */
export function textWidth(str) {
  let w = 0;
  for (const ch of String(str ?? '')) {
    const c = ch.codePointAt(0);
    if (c === 0x2060 || c === 0x200B) continue;   // 不佔寬的連接字元（日期不斷行用）
    const wide = (c >= 0x2E80 && c <= 0x9FFF) || (c >= 0xAC00 && c <= 0xD7AF) || (c >= 0xF900 && c <= 0xFAFF)
      || (c >= 0xFE30 && c <= 0xFE4F) || (c >= 0xFF00 && c <= 0xFF60) || (c >= 0xFFE0 && c <= 0xFFE6)
      || (c >= 0x2010 && c <= 0x2027) || (c >= 0x2190 && c <= 0x21FF) || (c >= 0x25A0 && c <= 0x27BF) || c >= 0x1F000;
    w += wide ? 2 : 1;
  }
  return w;
}
/** 不可斷行的樣式（表頭、合計、標題列）：寬度不足時加寬欄位 */
const NO_WRAP = new Set(['mark', 'th', 'th2', 'total', 'totalL', 'tdn', 'pct', 'bad', 'ok', 'warn', 'dim', 'tdc', 'title', 'section', 'sub', 'bannerBad', 'bannerOk', 'bannerWarn', 'bannerMuted']);
const fontOf = (style) => FONTS[STYLES[style ?? 'default'][0]];
const cellText = (cell) => (cell?.v == null ? '' : typeof cell.v === 'number' && cell.s === 'pct' ? `${(cell.v * 100).toFixed(1)}%` : String(cell.v));
/** 文字在某字型下的寬度（欄寬單位） */
function measure(text, style) {
  const f = fontOf(style);
  const k = (f.sz / PT.body) * (f.b ? 1.08 : 1);
  return Math.max(0, ...String(text).split('\n').map((l) => textWidth(l) * k));
}
// A4、邊界 0.4 吋：可印寬度（像素，96dpi）
const PRINT_PX = { portrait: (8.27 - 0.5) * 96, landscape: (11.69 - 0.5) * 96 };
// 可印高度（點），上 0.5 吋、下 0.6 吋
const PRINT_PT = { portrait: (11.69 - 1.1) * 72, landscape: (8.27 - 1.1) * 72 };
const DEFAULT_ROW_PT = 18;
// 直向縮到這個比例以上仍清楚可讀，就用直向
const PORTRAIT_MIN_SCALE = 0.96;
const colPx = (w) => Math.round(w * 8 + 5);   // 預設字型 11pt 正黑體的數字寬約 8px

export class Sheet {
  constructor(name) {
    this.name = validateSheetName(name);
    this.cells = new Map(); // row -> Map(col -> cell)
    this.merges = [];
    this.widths = {};
    this.heights = {};
    this.freeze = null;
    this.landscape = false;
    this.printTitleRows = null;
    this.keeps = [];
    this.rowBreaks = [];
    this.bars = [];
  }
  /** 列 r1～r2 必須印在同一頁（例如標題＋表頭＋內容），放不下就整段移到下一頁 */
  keep(r1, r2) { if (r2 >= r1) this.keeps.push([r1, r2]); return this; }
  /** cell: { v, f, s, weekTop }；v 為數字或文字，f 為公式（不含 =），s 為樣式名稱，weekTop＝上框畫週界粗線 */
  set(r, c, cell) {
    if (!this.cells.has(r)) this.cells.set(r, new Map());
    this.cells.get(r).set(c, cell);
    return this;
  }
  get(r, c) { return this.cells.get(r)?.get(c); }
  /** 這一列的 1～cols 欄上框畫週界粗線（每格仍保留自己的值） */
  weekRule(r, cols) { for (let c = 1; c <= cols; c++) { const cell = this.get(r, c); if (cell) cell.weekTop = true; } }
  /** 寫一列；values 可為原始值或 cell 物件 */
  row(r, values, style = 'td', startCol = 1) {
    values.forEach((v, i) => {
      if (v === undefined) return;
      const cell = v !== null && typeof v === 'object' ? { s: style, ...v } : { v, s: style };
      this.set(r, startCol + i, cell);
    });
    return this;
  }
  merge(r1, c1, r2, c2, cell) {
    this.merges.push(`${ref(r1, c1)}:${ref(r2, c2)}`);
    if (cell) this.set(r1, c1, cell);
    // 合併範圍內其他格補上同樣式，框線才完整
    const s = this.get(r1, c1)?.s;
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (!(r === r1 && c === c1) && !this.get(r, c)) this.set(r, c, { s });
    return this;
  }
  /** 條件式格式「資料橫條」：sqref 內的數字畫成條，min、max 固定，排序篩選後仍對得上（DESIGN.md §53.5） */
  dataBar(sqref, color, { min = 0, max = 1 } = {}) { if (sqref) this.bars.push({ sqref, color, min, max }); return this; }
  width(c, w) { this.widths[c] = w; return this; }
  height(r, h) { this.heights[r] = h; return this; }

  /**
   * 依內容自動排版：欄寬（固定內容不斷行）、列高（可斷行的文字不被截斷）、直向／橫向。
   * caps：{欄: 最大寬}，超過的長文字才斷行。
   */
  layout({ caps = {}, min = 4 } = {}) {
    const merged = new Map(); // 起點 'r,c' -> {r1,c1,r2,c2}
    const covered = new Set();
    for (const m of this.merges) {
      const [a, b] = m.split(':').map(parseRef);
      merged.set(`${a.r},${a.c}`, { r1: a.r, c1: a.c, r2: b.r, c2: b.c });
      for (let r = a.r; r <= b.r; r++) for (let c = a.c; c <= b.c; c++) if (!(r === a.r && c === a.c)) covered.add(`${r},${c}`);
    }
    const widths = {};
    for (const [r, row] of this.cells) {
      for (const [c, cell] of row) {
        const k = `${r},${c}`;
        if (covered.has(k)) continue;
        const m = merged.get(k);
        if (m && m.c2 > m.c1) continue;
        const need = measure(cellText(cell), cell.s) + 2;
        widths[c] = Math.max(widths[c] ?? min, need);
      }
    }
    for (const c of Object.keys(widths)) {
      const cap = caps[c];
      if (cap != null) widths[c] = Math.min(widths[c], cap);
      if (this.widths[c] == null) this.widths[c] = Math.round(widths[c] * 10) / 10;
    }
    // 合併儲存格：不可斷行者，寬度不足就把最後一欄加寬
    for (const [k, m] of merged) {
      if (m.c2 === m.c1) continue;
      const [r, c] = k.split(',').map(Number);
      const cell = this.get(r, c);
      if (!cell || !NO_WRAP.has(cell.s) || cell.s === 'title' || cell.s === 'sub' || cell.s === 'section' || cell.s.startsWith('banner')) continue;
      let span = 0;
      for (let x = m.c1; x <= m.c2; x++) span += this.widths[x] ?? 8.43;
      const need = measure(cellText(cell), cell.s) + 2;
      if (need > span) this.widths[m.c2] = (this.widths[m.c2] ?? 8.43) + Math.ceil(need - span);
    }
    // 直向或橫向：可印寬度放得下就直向，否則橫向（仍放不下時縮放到一頁寬）
    const maxCol = Math.max(...Object.keys(this.widths).map(Number), 1);
    let px = 0;
    for (let c = 1; c <= maxCol; c++) px += colPx(this.widths[c] ?? 8.43);
    this.landscape = px * PORTRAIT_MIN_SCALE > PRINT_PX.portrait;   // 超過直向寬度 4% 以上改橫向
    const cap = PRINT_PX[this.landscape ? 'landscape' : 'portrait'];
    if (px > cap) {   // 縮欄寬讓文字換行，不靠整頁縮放（縮放會讓字小於 9pt）
      // 每次從最寬的欄收一點，日期、數字等窄欄不動
      const all = Array.from({ length: maxCol }, (_, i) => this.widths[i + 1] ?? 8.43);
      // 短內容（日期、節次、姓名）不可被縮到折行：各欄的下限
      const floor = all.map(() => 4);
      for (const [r, row] of this.cells) {
        for (const [c, cell] of row) {
          if (cell.s === 'th' || covered.has(`${r},${c}`) || merged.has(`${r},${c}`)) continue;
          const text = cellText(cell);
          const need = measure(text, cell.s);
          if (need <= 18 && !text.includes('\n')) floor[c - 1] = Math.max(floor[c - 1], Math.min(all[c - 1], need + 1.6));
        }
      }
      while (all.reduce((n, w) => n + colPx(w), 0) > cap) {
        let at = -1;
        all.forEach((w, i) => { if (w - 0.5 >= floor[i] && (at < 0 || w > all[at])) at = i; });
        if (at < 0) break;   // 都縮不動了：交給列印的整頁縮放
        all[at] = Math.round((all[at] - 0.5) * 10) / 10;
      }
      px = 0;
      all.forEach((w, i) => { this.widths[i + 1] = w; px += colPx(w); });
    }
    this.printWidthPx = px;
    // 列高
    for (const [r, row] of this.cells) {
      if (this.heights[r] != null) continue;
      let h = 0;
      for (const [c, cell] of row) {
        const k = `${r},${c}`;
        if (covered.has(k)) continue;
        const m = merged.get(k);
        const r2 = m?.r2 ?? r;
        let avail = 0;
        for (let x = c; x <= (m?.c2 ?? c); x++) avail += this.widths[x] ?? 8.43;
        avail = Math.max(2, avail - 1.5);
        const f = fontOf(cell.s);
        const k2 = (f.sz / PT.body) * (f.b ? 1.08 : 1);
        let lines = 0;
        for (const seg of cellText(cell).split('\n')) lines += Math.max(1, Math.ceil((textWidth(seg) * k2) / avail));
        const lineH = Math.ceil(f.sz * 1.45);
        const need = lines * lineH + 6;
        h = Math.max(h, r2 > r ? need / (r2 - r + 1) : need);
      }
      if (h > DEFAULT_ROW_PT) this.heights[r] = Math.ceil(h);
    }
    this.paginate();
    return this;
  }

  /** 依列高與縮放比例估算分頁，在不可拆開的段落前插入分頁符號 */
  paginate() {
    const orient = this.landscape ? 'landscape' : 'portrait';
    const scale = Math.min(1, PRINT_PX[orient] / this.printWidthPx);
    const cap = (PRINT_PT[orient] / scale) * 0.94; // 留安全餘裕：不同軟體的列高略有差異
    const hOf = (r) => this.heights[r] ?? DEFAULT_ROW_PT;
    const [t1, t2] = this.printTitleRows ?? [0, -1];
    let titleH = 0;
    for (let r = t1; r <= t2; r++) titleH += hOf(r);
    const keepAt = new Map();
    for (const [a, b] of this.keeps) keepAt.set(a, Math.max(keepAt.get(a) ?? a, b));
    const maxRow = Math.max(1, ...this.cells.keys());
    this.rowBreaks = [];
    let used = 0;
    let pageStart = 1;
    const newPage = (r, manual) => {
      if (manual) this.rowBreaks.push(r);
      pageStart = r;
      used = r > t2 && t2 > 0 ? titleH : 0;
    };
    for (let r = 1; r <= maxRow; r++) {
      const end = keepAt.get(r);
      if (end != null && r > pageStart) {
        let g = 0;
        for (let x = r; x <= end; x++) g += hOf(x);
        if (used + g > cap && g <= cap - titleH) newPage(r, true);
      }
      // 剩最後幾列放不下這一頁時，提早換頁，不讓兩三列自己佔一頁
      if (maxRow - r === 4 && r > pageStart + 5) {
        let rest = 0;
        for (let x = r; x <= maxRow; x++) rest += hOf(x);
        if (used + rest > cap) newPage(r, true);
      }
      if (used + hOf(r) > cap && r > pageStart) newPage(r, false);
      used += hOf(r);
    }
  }

  xml() {
    const rows = [...this.cells.keys()].sort((a, b) => a - b);
    const maxCol = Math.max(1, ...[...this.cells.values()].flatMap((m) => [...m.keys()]));
    const maxRow = Math.max(1, ...rows);
    const cols = Object.keys(this.widths).map(Number).sort((a, b) => a - b)
      .map((c) => `<col min="${c}" max="${c}" width="${this.widths[c]}" customWidth="1"/>`).join('');
    const sheetData = rows.map((r) => {
      const cs = [...this.cells.get(r).entries()].sort((a, b) => a[0] - b[0]).map(([c, cell]) => cellXml(r, c, cell)).join('');
      const h = this.heights[r] ? ` ht="${this.heights[r]}" customHeight="1"` : '';
      return `<row r="${r}"${h}>${cs}</row>`;
    }).join('');
    const pane = this.freeze
      ? `<sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane${this.freeze.col > 1 ? ` xSplit="${this.freeze.col - 1}"` : ''} ySplit="${this.freeze.row - 1}" topLeftCell="${ref(this.freeze.row, this.freeze.col)}" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>`
      : '<sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews>';
    const merges = this.merges.length ? `<mergeCells count="${this.merges.length}">${this.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
    const bars = this.bars.map((b, i) => `<conditionalFormatting sqref="${b.sqref}"><cfRule type="dataBar" priority="${i + 1}"><dataBar minLength="0" maxLength="100"><cfvo type="num" val="${b.min}"/><cfvo type="num" val="${b.max}"/><color rgb="FF${b.color}"/></dataBar></cfRule></conditionalFormatting>`).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${ref(maxRow, maxCol)}"/>${pane}<sheetFormatPr defaultRowHeight="${DEFAULT_ROW_PT}" customHeight="1"/>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${sheetData}</sheetData>${merges}${bars}<printOptions horizontalCentered="1"/><pageMargins left="0.25" right="0.25" top="0.5" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${this.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="${this.onePage ? 1 : 0}"/><headerFooter><oddFooter>&amp;L${escCellText(this.name.replace(/&/g, '&&'))}&amp;R第 &amp;P 頁／共 &amp;N 頁</oddFooter></headerFooter>${this.rowBreaks.length ? `<rowBreaks count="${this.rowBreaks.length}" manualBreakCount="${this.rowBreaks.length}">${this.rowBreaks.map((r) => `<brk id="${r - 1}" max="16383" man="1"/>`).join('')}</rowBreaks>` : ''}</worksheet>`;
  }
}

function cellXml(r, c, cell) {
  const a = ` r="${ref(r, c)}" s="${sIdx(cell.s) + (cell.weekTop ? STYLE_NAMES.length : 0)}"`;
  const { v, f } = cell;
  if (f != null) {
    if (typeof v === 'number') return `<c${a}><f>${esc(f)}</f><v>${v}</v></c>`;
    if (typeof v === 'boolean') return `<c${a} t="b"><f>${esc(f)}</f><v>${v ? 1 : 0}</v></c>`;
    return `<c${a} t="str"><f>${esc(f)}</f><v>${escCellText(v ?? '')}</v></c>`;
  }
  if (v == null || v === '') return `<c${a}/>`;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error(`儲存格 ${ref(r, c)} 數值不合法`);
    return `<c${a}><v>${v}</v></c>`;
  }
  return `<c${a} t="inlineStr"><is><t xml:space="preserve">${escCellText(v)}</t></is></c>`;
}

/**
 * @param {Sheet[]} sheets
 * @param {{ title?: string, creator?: string, created?: string }} props
 * @returns {Uint8Array}
 */
let capture = false;
/** 合併下載用：fn 裡呼叫 buildXlsx 時不打包，回傳 { sheets, props }，交給 mergeXlsx 合成一本 */
export function captureXlsx(fn) {
  const was = capture;
  capture = true;
  try { return fn(); } finally { capture = was; }
}

/**
 * 多本活頁簿合成一本：每本的工作表名稱前面加上這份的名稱（例如「數學・結論」），
 * 公式裡引用其他工作表的名稱一起改，Excel 重算結果不變。名稱超過 31 字就截短、重複就加編號。
 * @param {Array<{ label: string, book: { sheets: Sheet[] } }>} parts
 */
export function mergeXlsx(parts, props = {}) {
  const used = new Set();
  const all = [];
  for (const { label, book } of parts) {
    const rename = new Map();
    for (const sh of book.sheets) {
      const clean = String(label).replace(/[\\/?*[\]:']/g, '').trim();
      let base = `${clean}・${sh.name}`;
      if (base.length > 31) base = `${clean.slice(0, Math.max(1, 30 - sh.name.length))}・${sh.name}`.slice(0, 31);
      let name = base;
      for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, 31 - String(n).length - 2)}(${n})`;
      used.add(name.toLowerCase());
      rename.set(sh.name, name);
    }
    for (const sh of book.sheets) {
      for (const row of sh.cells.values()) for (const cell of row.values()) {
        if (cell.f == null) continue;
        let f = cell.f;
        for (const [from, to] of rename) f = f.split(`${quoteSheet(from)}!`).join(`${quoteSheet(to)}!`);
        cell.f = f;
      }
      sh.name = validateSheetName(rename.get(sh.name));
      all.push(sh);
    }
  }
  return buildXlsx(all, props);
}

export function buildXlsx(sheets, props = {}) {
  if (capture) return { __xlsxSpec: true, sheets, props };
  const created = props.created ?? new Date().toISOString();
  const seen = new Set();
  for (const sh of sheets) {
    const key = validateSheetName(sh.name).toLowerCase(); // Excel 比對名稱不分大小寫
    if (seen.has(key)) throw new Error(`工作表名稱重複：${sh.name}`);
    seen.add(key);
  }
  const files = [];
  files.push({ name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>` });
  files.push({ name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>` });
  files.push({ name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(props.title ?? '')}</dc:title><dc:creator>${esc(props.creator ?? 'zero-credit-checker')}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${esc(created.replace(/\.\d+Z$/, 'Z'))}</dcterms:created></cp:coreProperties>` });
  files.push({ name: 'docProps/app.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>zero-credit-checker</Application></Properties>` });
  const definedNames = sheets.map((s, i) => (s.printTitleRows ? `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${esc(quoteSheet(s.name))}!$${s.printTitleRows[0]}:$${s.printTitleRows[1]}</definedName>` : '')).join('');
  files.push({ name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${definedNames ? `<definedNames>${definedNames}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>` });
  files.push({ name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` });
  files.push({ name: 'xl/styles.xml', data: stylesXml() });
  sheets.forEach((s, i) => files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: s.xml() }));
  return createZip(files);
}
