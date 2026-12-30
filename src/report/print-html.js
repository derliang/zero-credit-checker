// 列印版面（另存 PDF，#260、DESIGN.md §35）：把 Word 版面規格（captureDocx 拿到的 body／頁首頁尾／邊界）
// 轉成可列印的 HTML。內容、條項勾選、版型都沿用 Word 那一份，不另寫第二套。
// 只認得 docx-writer.js 寫得出來的那些標籤；全校總表有自己的列印版面（school-summary-render.js）。

import { INK, MUTE } from './palette.js';
import { FONT, PT, PAGE } from './theme.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
/** CSS content 字串：引號、反斜線、換行要跳脫；< 也跳脫，內容不能把 <style> 收掉 */
const cssText = (s) => `"${String(s).replace(/[\\"\n\r<]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}"`;

/** 自家產生的 XML → { name, attrs, children, text } */
function parseXml(xml) {
  const root = { name: '', attrs: {}, children: [], text: '' };
  const stack = [root];
  for (const [tok, close, name, attrs, selfClose] of xml.matchAll(/<(\/)?([\w:.-]+)((?:\s+[\w:.-]+="[^"]*")*)\s*(\/)?>|[^<]+/g)) {
    const top = stack.at(-1);
    if (name === undefined) { top.text += unesc(tok); continue; }
    if (close) { stack.pop(); continue; }
    const node = { name, attrs: Object.fromEntries([...attrs.matchAll(/([\w:.-]+)="([^"]*)"/g)].map((m) => [m[1], unesc(m[2])])), children: [], text: '' };
    top.children.push(node);
    if (!selfClose) stack.push(node);
  }
  return root;
}

const kids = (node, name) => (node ? node.children.filter((c) => c.name === name) : []);
const kid = (node, name) => node?.children.find((c) => c.name === name);
const val = (node) => node?.attrs['w:val'];
const twip = (v) => `${Math.round((Number(v) / 20) * 100) / 100}pt`;
const color = (v) => (v && v !== 'auto' ? `#${v}` : `#${INK}`);
const styleAttr = (list) => (list.length ? ` style="${esc(list.join(';'))}"` : '');

/** 框線一邊：sz 是 1/8 pt */
function borderCss(side, node) {
  const style = val(node) ?? 'single';
  if (style === 'nil' || style === 'none') return `border-${side}:none`;
  return `border-${side}:${Math.max(0.5, Number(node.attrs['w:sz'] ?? 4) / 8)}pt ${style === 'dashed' ? 'dashed' : 'solid'} ${color(node.attrs['w:color'])}`;
}

function runHtml(r) {
  const p = kid(r, 'w:rPr');
  const css = [];
  if (p) {
    const font = kid(p, 'w:rFonts')?.attrs['w:ascii'];
    if (font) css.push(`font-family:'${font}'`);
    if (kid(p, 'w:b')) css.push('font-weight:700');
    if (kid(p, 'w:i')) css.push('font-style:italic');
    if (kid(p, 'w:color')) css.push(`color:${color(val(kid(p, 'w:color')))}`);
    if (kid(p, 'w:sz')) css.push(`font-size:${Number(val(kid(p, 'w:sz'))) / 2}pt`);
    if (kid(p, 'w:bdr')) css.push(borderCss('top', kid(p, 'w:bdr')), borderCss('bottom', kid(p, 'w:bdr')), borderCss('left', kid(p, 'w:bdr')), borderCss('right', kid(p, 'w:bdr')));
    if (kid(p, 'w:shd')) css.push(`background:${color(kid(p, 'w:shd').attrs['w:fill'])}`);
  }
  const text = r.children.map((c) => (c.name === 'w:t' ? esc(c.text) : c.name === 'w:br' && c.attrs['w:type'] !== 'page' ? '<br>' : c.name === 'w:tab' ? '\t' : '')).join('');
  return !text ? '' : css.length ? `<span${styleAttr(css)}>${text}</span>` : text;
}

function paraHtml(node) {
  const pr = kid(node, 'w:pPr');
  const runs = kids(node, 'w:r');
  if (runs.some((r) => kid(r, 'w:br')?.attrs['w:type'] === 'page')) return '<div class="pb"></div>';
  const css = [];
  const style = val(kid(pr, 'w:pStyle'));
  if (kid(pr, 'w:keepNext')) css.push('break-after:avoid');
  if (kid(pr, 'w:keepLines')) css.push('break-inside:avoid');
  if (kid(pr, 'w:pageBreakBefore')) css.push('break-before:page');
  for (const side of kids(kid(pr, 'w:pBdr'), 'w:top').concat(kids(kid(pr, 'w:pBdr'), 'w:bottom'), kids(kid(pr, 'w:pBdr'), 'w:left'), kids(kid(pr, 'w:pBdr'), 'w:right'))) {
    const name = side.name.slice(2);
    css.push(borderCss(name, side), `padding-${name}:${Number(side.attrs['w:space'] ?? 0)}pt`);
  }
  const shd = kid(pr, 'w:shd');
  if (shd) css.push(`background:${color(shd.attrs['w:fill'])}`);
  const sp = kid(pr, 'w:spacing')?.attrs ?? {};
  if (sp['w:before'] != null) css.push(`margin-top:${twip(sp['w:before'])}`);
  if (sp['w:after'] != null) css.push(`margin-bottom:${twip(sp['w:after'])}`);
  const exact = sp['w:lineRule'] === 'exact';
  if (sp['w:line'] != null) css.push(exact ? `line-height:${twip(sp['w:line'])};height:${twip(sp['w:line'])};font-size:1px` : `line-height:${Math.round((Number(sp['w:line']) / 240) * 130) / 100}`);
  const indent = kid(pr, 'w:ind')?.attrs['w:left'];
  if (indent) css.push(`margin-left:${twip(indent)}`);
  const jc = val(kid(pr, 'w:jc'));
  if (jc) css.push(`text-align:${jc === 'both' ? 'justify' : jc}`);
  let body = runs.map(runHtml).join('');
  // 靠右定位點：左右兩段分開排
  if (kid(kid(pr, 'w:tabs'), 'w:tab') && body.includes('\t')) {
    const at = body.indexOf('\t');
    body = `<span>${body.slice(0, at)}</span><span>${body.slice(at + 1)}</span>`;
    css.push('display:flex', 'justify-content:space-between');
  }
  const tag = style === 'Heading1' ? 'h2' : style === 'Heading2' ? 'h3' : 'p';
  return `<${tag}${styleAttr(css)}>${body || (exact ? '' : '<br>')}</${tag}>`;
}

function tableHtml(node) {
  const pr = kid(node, 'w:tblPr');
  const widths = kids(kid(node, 'w:tblGrid'), 'w:gridCol').map((c) => Number(c.attrs['w:w']));
  const tblBorders = kid(pr, 'w:tblBorders');
  const mar = kid(pr, 'w:tblCellMar');
  const pad = ['w:top', 'w:right', 'w:bottom', 'w:left'].map((s) => twip(kid(mar, s)?.attrs['w:w'] ?? 0)).join(' ');
  const base = ['top', 'left', 'bottom', 'right'].map((side) => (kid(tblBorders, `w:${side}`) ? borderCss(side, kid(tblBorders, `w:${side}`)) : `border-${side}:none`));

  // 先排出格子：vMerge 的接續格併回起始格的 rowspan
  const open = new Map(); // 欄位置 → 起始格
  const rows = kids(node, 'w:tr').map((tr) => {
    const trPr = kid(tr, 'w:trPr');
    let col = 0;
    const cells = [];
    for (const tc of kids(tr, 'w:tc')) {
      const tcPr = kid(tc, 'w:tcPr');
      const span = Number(val(kid(tcPr, 'w:gridSpan')) ?? 1);
      const merge = kid(tcPr, 'w:vMerge');
      if (merge && val(merge) !== 'restart' && open.has(col)) open.get(col).rowspan++;
      else {
        const cell = { tc, tcPr, span, rowspan: 1 };
        cells.push(cell);
        if (merge) open.set(col, cell); else open.delete(col);
      }
      col += span;
    }
    return { cells, header: !!kid(trPr, 'w:tblHeader'), keep: !!kid(trPr, 'w:cantSplit'), height: kid(trPr, 'w:trHeight') };
  });

  const rowHtml = (row) => {
    const css = [];
    if (row.keep) css.push('break-inside:avoid');
    if (row.height) css.push(`height:${twip(val(row.height))}`);
    const cells = row.cells.map(({ tc, tcPr, span, rowspan }) => {
      const sides = new Map(base.map((b) => [b.slice(7, b.indexOf(':')), b]));
      for (const side of kid(tcPr, 'w:tcBorders')?.children ?? []) sides.set(side.name.slice(2), borderCss(side.name.slice(2), side));
      const tcCss = [`padding:${pad}`, ...sides.values()];
      const fill = kid(tcPr, 'w:shd')?.attrs['w:fill'];
      if (fill) tcCss.push(`background:${color(fill)}`);
      const valign = val(kid(tcPr, 'w:vAlign'));
      tcCss.push(`vertical-align:${valign === 'top' ? 'top' : valign === 'bottom' ? 'bottom' : 'middle'}`);
      return `<td${span > 1 ? ` colspan="${span}"` : ''}${rowspan > 1 ? ` rowspan="${rowspan}"` : ''}${styleAttr(tcCss)}>${blocksHtml(tc.children)}</td>`;
    }).join('');
    return `<tr${styleAttr(css)}>${cells}</tr>`;
  };

  let head = 0;
  while (head < rows.length && rows[head].header) head++;
  const total = widths.reduce((a, w) => a + w, 0);
  const css = [`width:${twip(total)}`, ...(val(kid(pr, 'w:jc')) === 'center' ? ['margin-left:auto', 'margin-right:auto'] : [])];
  return `<table${styleAttr(css)}><colgroup>${widths.map((w) => `<col style="width:${twip(w)}">`).join('')}</colgroup>${head ? `<thead>${rows.slice(0, head).map(rowHtml).join('')}</thead>` : ''}<tbody>${rows.slice(head).map(rowHtml).join('')}</tbody></table>`;
}

const blocksHtml = (nodes) => nodes.map((n) => (n.name === 'w:p' ? paraHtml(n) : n.name === 'w:tbl' ? tableHtml(n) : '')).join('');

// 段落設定（w:pPr）裡的定位點是位置設定，不是文字
const textOf = (node) => (node.name === 'w:t' ? node.text : node.name === 'w:tab' ? '\t' : node.name === 'w:instrText' || node.name === 'w:pPr' ? '' : node.children.map(textOf).join(''));
/** 頁首頁尾只能放純文字（@page 邊界框）；頁尾定位點右邊的頁碼改由瀏覽器算 */
function marginText(xml) {
  if (!xml) return { left: '', paged: false };
  const root = parseXml(xml);
  const paged = xml.includes(' PAGE ');
  const text = root.children.map(textOf).join(' ');
  return { left: (paged ? text.split('\t')[0] : text.replace(/\t/g, '　')).trim(), paged };
}

/** 一份文件的 @page 規則。numbered：整個列印工作只有這一份時，頁碼寫得出「共幾頁」 */
function pageCss(spec, name, numbered) {
  const m = spec.margins ?? { top: PAGE.margin, right: PAGE.margin, bottom: PAGE.margin, left: PAGE.margin };
  const header = marginText(spec.header);
  const footer = marginText(spec.footer);
  const box = `font-family:'${FONT}';font-size:${PT.note}pt;color:#${MUTE}`;
  const rules = [`size:A4 ${spec.landscape ? 'landscape' : 'portrait'}`, `margin:${[m.top, m.right, m.bottom, m.left].map(twip).join(' ')}`];
  if (header.left) rules.push(`@top-left{content:${cssText(header.left)};${box}}`);
  if (footer.left) rules.push(`@bottom-left{content:${cssText(footer.left)};${box}}`);
  if (footer.paged) rules.push(`@bottom-right{content:${numbered ? '"第 " counter(page) " 頁／共 " counter(pages) " 頁"' : '"第 " counter(page) " 頁"'};${box}}`);
  // Word 首頁不放頁首（titlePg）
  return `@page ${name}{${rules.join(';')}}${spec.titlePg && header.left ? `@page ${name}:first{@top-left{content:none}}` : ''}`;
}

const BASE_CSS = `*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;background:#fff;color:#${INK};color-scheme:light;font:${PT.body}pt/1.35 '${FONT}','PingFang TC','Noto Sans TC',system-ui,sans-serif}
.doc{margin:0 auto}
.doc+.doc{break-before:page}
p,h2,h3{margin:0 0 3pt;white-space:pre-wrap;overflow-wrap:anywhere;font-size:inherit;font-weight:400}
h2{font-size:${PT.head}pt;font-weight:700;margin:9pt 0 4pt;padding-bottom:3pt;border-bottom:1pt solid #${INK};break-after:avoid}
h3{font-weight:700;margin:7pt 0 3pt;break-after:avoid}
table{border-collapse:collapse;table-layout:fixed}
td{overflow-wrap:anywhere}
.pb{break-before:page}`;

/**
 * 一個列印工作：一份或多份文件（每份從新的一頁開始，各自的紙張方向與頁首頁尾）。
 * @param {Array<object>} specs captureDocx 拿到的版面規格
 * @param {{ title?: string }} [o] title＝另存 PDF 的預設檔名
 * @returns {string} 完整的 HTML 文件
 */
export function printDocument(specs, o = {}) {
  if (!specs.length) throw new Error('沒有要列印的文件');
  const pages = specs.map((s, i) => pageCss(s, `d${i + 1}`, specs.length === 1)).join('\n');
  const docs = specs.map((s, i) => {
    const m = s.margins ?? { left: PAGE.margin, right: PAGE.margin };
    const width = (s.landscape ? 16838 : 11906) - m.left - m.right;
    return `<section class="doc" style="page:d${i + 1};width:${twip(width)}">${blocksHtml(parseXml(s.body.join('')).children)}</section>`;
  }).join('\n');
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${esc(o.title ?? specs[0].title ?? '')}</title><style>${BASE_CSS}\n${pages}</style></head><body>${docs}</body></html>`;
}
