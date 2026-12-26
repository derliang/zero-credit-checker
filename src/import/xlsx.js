// 最小 .xlsx 讀取器：只取每個工作表的儲存格文字，給名單匯入用。無相依套件（用 ./zip.js、./xml.js）。
// 另外記下有刪除線的格子、隱藏的列與隱藏的工作表：這些多半是已經作廢的資料，不能當成一般資料讀。
import { openZip } from './zip.js';
import { parseXml } from './xml.js';

const local = (name) => name.slice(name.indexOf(':') + 1);
const childrenOf = (el, name) => (el?.children ?? []).filter((c) => c.name && local(c.name) === name);
const childOf = (el, name) => childrenOf(el, name)[0] ?? null;
const pathOf = (el, ...names) => names.reduce((node, n) => childOf(node, n), el);
const textOf = (el) => (el?.children ?? []).map((c) => (c.name ? textOf(c) : c.text)).join('');
const attr = (el, name) => el?.attrs[name] ?? Object.entries(el?.attrs ?? {}).find(([k]) => local(k) === name)?.[1];
const on = (el) => !!el && !['0', 'false'].includes(attr(el, 'val') ?? '1');

/** 共用字串或內嵌字串：一般的 <t> 或分段的 <r><t>；注音（rPh）不算 */
function richText(si) {
  let text = '';
  let struck = false;
  for (const c of si?.children ?? []) {
    if (!c.name) continue;
    if (local(c.name) === 't') text += textOf(c);
    else if (local(c.name) === 'r') {
      const part = textOf(childOf(c, 't'));
      text += part;
      if (part.trim() && on(pathOf(c, 'rPr', 'strike'))) struck = true;
    }
  }
  return { text, struck };
}

/** A1 → 欄號（0 起算） */
function colOf(ref) {
  let n = 0;
  for (const ch of /^[A-Z]*/.exec(ref)[0]) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

const MAX_ROWS = 20000;
const MAX_COLS = 500;

/**
 * @returns {Promise<{ sheets: Array<{ name: string, rows: string[][], struck: Set<string>, hiddenRows: number[], hidden: boolean }> }>}
 * struck 的鍵＝'列,欄'（0 起算）；hiddenRows＝隱藏列的列號（0 起算）
 */
export async function readXlsx(data) {
  const zip = openZip(data);
  const xml = async (name) => { const t = await zip.readText(name); return t == null ? null : parseXml(t); };
  const book = childOf(await xml('xl/workbook.xml'), 'workbook');
  if (!book) throw new Error('不是有效的 .xlsx 檔（找不到活頁簿）');
  const rels = childOf(await xml('xl/_rels/workbook.xml.rels'), 'Relationships');
  const targets = new Map(childrenOf(rels, 'Relationship').map((r) => [attr(r, 'Id'), attr(r, 'Target') ?? '']));
  const shared = childrenOf(childOf(await xml('xl/sharedStrings.xml'), 'sst'), 'si').map(richText);
  const styles = childOf(await xml('xl/styles.xml'), 'styleSheet');
  const struckFonts = childrenOf(childOf(styles, 'fonts'), 'font').map((f) => on(childOf(f, 'strike')));
  const struckStyles = childrenOf(childOf(styles, 'cellXfs'), 'xf').map((x) => !!struckFonts[Number(attr(x, 'fontId') ?? 0)]);

  const sheets = [];
  for (const s of childrenOf(childOf(book, 'sheets'), 'sheet')) {
    const rid = Object.entries(s.attrs).find(([k]) => k !== 'sheetId' && local(k) === 'id')?.[1];
    const target = targets.get(rid);
    if (!target) continue;
    const root = childOf(await xml(target.startsWith('/') ? target.slice(1) : `xl/${target}`), 'worksheet');
    if (!root) continue;   // 圖表工作表等
    const rows = [];
    const struck = new Set();
    const hiddenRows = [];
    let next = 0;
    for (const row of childrenOf(childOf(root, 'sheetData'), 'row')) {
      const r = attr(row, 'r') ? Number(attr(row, 'r')) - 1 : next;
      next = r + 1;
      if (r >= MAX_ROWS) break;
      if (['1', 'true'].includes(attr(row, 'hidden'))) hiddenRows.push(r);
      let col = 0;
      for (const c of childrenOf(row, 'c')) {
        const at = attr(c, 'r') ? colOf(attr(c, 'r')) : col;
        col = at + 1;
        if (at >= MAX_COLS) break;
        const type = attr(c, 't');
        const v = textOf(childOf(c, 'v'));
        let text = v;
        let rich = false;
        if (type === 's') { const item = shared[Number(v)]; text = item?.text ?? ''; rich = !!item?.struck; }
        else if (type === 'inlineStr') ({ text, struck: rich } = richText(childOf(c, 'is')));
        else if (type === 'e') text = '';
        if (!text) continue;
        while (rows.length <= r) rows.push([]);
        while (rows[r].length < at) rows[r].push('');
        rows[r][at] = text;
        if (rich || struckStyles[Number(attr(c, 's') ?? 0)]) struck.add(`${r},${at}`);
      }
    }
    for (let i = 0; i < rows.length; i++) rows[i] ??= [];
    sheets.push({ name: attr(s, 'name') ?? '', rows, struck, hiddenRows, hidden: (attr(s, 'state') ?? 'visible') !== 'visible' });
  }
  return { sheets };
}
