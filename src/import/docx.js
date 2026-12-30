// docx → 依序排列的段落與表格（含格線位置、合併儲存格、斜線框線）。
import { openZip } from './zip.js';
import { isPdf, readPdf } from './pdf.js';
import { parseXml, kids, kid, walk } from './xml.js';

/**
 * Word 的文字方塊等會同時寫在 mc:AlternateContent 的 mc:Choice（新版）與 mc:Fallback（舊版 VML）；
 * 兩邊內容相同，只讀 mc:Choice，否則文字會讀兩次。
 */
const isFallback = (el) => el.name === 'mc:Fallback';

/** 這段文字有沒有劃刪除線 */
function isStruck(run) {
  const rPr = kid(run, 'w:rPr');
  return ['w:strike', 'w:dstrike'].some((n) => { const x = kid(rPr, n); return x && !['0', 'false', 'none', 'off'].includes(x.attrs['w:val']); });
}

/** 段落裡劃了刪除線的 w:t 元素 */
function struckTexts(p) {
  const out = new Set();
  for (const r of walk(p, isFallback)) if (r.name === 'w:r' && isStruck(r)) for (const t of walk(r)) if (t.name === 'w:t') out.add(t);
  return out;
}

const textOf = (t) => t.children.map((c) => c.text ?? '').join('');

/** 段落文字（含 Tab、換行）；skip＝不要的 w:t 元素 */
export function paragraphText(p, skip = null) {
  let s = '';
  for (const el of walk(p, isFallback)) {
    if (el.name === 'w:t') { if (!skip?.has(el)) s += textOf(el); }
    else if (el.name === 'w:tab') s += '\t';
    else if (el.name === 'w:br' || el.name === 'w:cr') s += '\n';
  }
  return s;
}

function hasDiagonal(tcPr) {
  const b = kid(tcPr, 'w:tcBorders');
  if (!b) return null;
  for (const name of ['w:tl2br', 'w:tr2bl']) {
    const d = kid(b, name);
    if (d && d.attrs['w:val'] && !['nil', 'none'].includes(d.attrs['w:val'])) return name === 'w:tl2br' ? 'tl2br' : 'tr2bl';
  }
  return null;
}

function parseTable(tbl) {
  const rows = [];
  const widths = [];   // 每一列占的格線欄數（含 gridBefore、gridAfter）：比標頭短或長＝這列少了或多了儲存格
  for (const tr of kids(tbl, 'w:tr')) {
    let col = 0;
    const cells = [];
    const trPr = kid(tr, 'w:trPr');
    const before = Number(kid(trPr, 'w:gridBefore')?.attrs['w:val'] ?? 0);
    col += before;
    for (const tc of cellsOf(tr)) {
      const tcPr = kid(tc, 'w:tcPr');
      const span = Number(kid(tcPr, 'w:gridSpan')?.attrs['w:val'] ?? 1) || 1;
      const vm = kid(tcPr, 'w:vMerge');
      const vMerge = vm ? (vm.attrs['w:val'] === 'restart' ? 'restart' : 'continue') : null;
      const found = paragraphsOf(tc);
      const paragraphs = found.map((x) => paragraphText(x));
      // 刪除線：原文照留，另外記下哪些字被劃掉（kept＝拿掉刪除線後的段落），由解析器提醒使用者
      const strikes = found.map(struckTexts);
      const struck = strikes.flatMap((set) => [...set].map(textOf)).filter((t) => t.trim());
      const nested = nestedOf(tc);
      cells.push({
        ...(nested ? { nested } : {}),
        gridStart: col, span, vMerge, diagonal: hasDiagonal(tcPr),
        paragraphs, text: paragraphs.join('\n'),
        ...(struck.length ? { struck: struck.join(''), kept: found.map((x, i) => paragraphText(x, strikes[i])) } : {}),
      });
      col += span;
    }
    rows.push(cells);
    widths.push(col + Number(kid(trPr, 'w:gridAfter')?.attrs['w:val'] ?? 0));
  }
  return { type: 'table', rows, widths };
}

/** 一列中的儲存格（穿透 w:sdt 等包裝） */
function cellsOf(tr) {
  const out = [];
  for (const c of tr.children) {
    if (c.name === 'w:tc') out.push(c);
    else if (c.name === 'w:sdt' || c.name === 'w:customXml') {
      for (const e of walk(c, isFallback)) if (e.name === 'w:tc') out.push(e);
    }
  }
  return out;
}

/** 儲存格內的段落（不進入巢狀表格） */
function paragraphsOf(tc) {
  const out = [];
  const visit = (el) => {
    for (const c of el.children ?? []) {
      if (!c.name) continue;
      if (c.name === 'w:p') out.push(c);
      else if (c.name !== 'w:tbl' && c.name !== 'w:tcPr' && !isFallback(c)) visit(c);
    }
  };
  visit(tc);
  return out;
}

/**
 * 儲存格裡又放了表格、而且裡面有字時（paragraphsOf 不讀那些字）：另外記下連小表格在內、照文件順序的段落。
 * 只給課表解析用；paragraphs、text 維持原樣，名冊與調課單的結果不變。
 * matrix＝小表格有兩列以上有字、且某一列有兩格以上有字：照順序讀可能配錯科目和老師。
 */
function nestedOf(tc) {
  const out = [];
  let inner = false;   // 小表格裡有字
  let matrix = false;
  const textIn = (el) => [...walk(el, isFallback)].some((x) => x.name === 'w:t' && textOf(x).trim());
  const visit = (el, inTable) => {
    for (const c of el.children ?? []) {
      if (!c.name || c.name === 'w:tcPr' || isFallback(c)) continue;
      if (c.name === 'w:p') { out.push(c); inner ||= inTable && textIn(c); continue; }
      if (c.name === 'w:tbl') {
        const filled = kids(c, 'w:tr').map((tr) => cellsOf(tr).filter(textIn).length).filter(Boolean);
        matrix ||= filled.length >= 2 && filled.some((n) => n >= 2);
      }
      visit(c, inTable || c.name === 'w:tbl');
    }
  };
  visit(tc, false);
  if (!inner) return null;
  const strikes = out.map(struckTexts);
  const struck = strikes.flatMap((set) => [...set].map(textOf)).filter((t) => t.trim());
  return {
    paragraphs: out.map((x) => paragraphText(x)), matrix,
    ...(struck.length ? { struck: struck.join(''), kept: out.map((x, i) => paragraphText(x, strikes[i])) } : {}),
  };
}

/** document.xml 字串 → blocks */
export function parseDocumentXml(xml) {
  const doc = parseXml(xml);
  const body = [...walk(doc)].find((e) => e.name === 'w:body');
  if (!body) throw new Error('docx 內容格式不正確（找不到 w:body）');
  const blocks = [];
  const visit = (el) => {
    for (const c of el.children) {
      if (c.name === 'w:p') blocks.push({ type: 'p', text: paragraphText(c) });
      else if (c.name === 'w:tbl') blocks.push(parseTable(c));
      else if (c.name === 'w:sdt' || c.name === 'w:sdtContent' || c.name === 'w:customXml') visit(c);
    }
  };
  visit(body);
  return blocks;
}

/** docx 或文字型 PDF（ArrayBuffer/Uint8Array）→ blocks */
export async function readDocx(data) {
  const head = data instanceof ArrayBuffer ? new Uint8Array(data, 0, Math.min(4, data.byteLength)) : data;
  if (isPdf(head)) return readPdf(data);
  const zip = openZip(data);
  const xml = await zip.readText('word/document.xml');
  if (xml == null) throw new Error('不是 Word docx 檔（缺少 word/document.xml）。舊版 .doc 請先另存為 .docx');
  return parseDocumentXml(xml);
}

/**
 * 把表格展開成格線：grid[r][c] = 儲存格（gridSpan 會占多格；vMerge continue 取上方的內容）。
 */
export function tableGrid(table) {
  const grid = [];
  table.rows.forEach((cells, r) => {
    const row = [];
    for (const cell of cells) {
      let eff = cell;
      if (cell.vMerge === 'continue' && r > 0) {
        const above = grid[r - 1]?.[cell.gridStart];
        if (above) eff = { ...above, mergedFromAbove: true };
      }
      for (let k = 0; k < cell.span; k++) row[cell.gridStart + k] = eff;
    }
    grid.push(row);
  });
  return grid;
}
