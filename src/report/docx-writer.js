// 極簡 .docx 產生器（無相依套件）：段落、文字樣式、表格（合併、底色、表頭重複）、頁首頁尾、頁碼、A4 版面。

import { INK, MUTE, LINE } from './palette.js';
import { FONT, SZ, PAGE } from './theme.js';
import { createZip } from './zip.js';
import { esc } from './xlsx-writer.js';

export { FONT };
export const A4 = { w: 11906, h: 16838 };

/** 文字片段：{ text, b, i, color, sz(半點), font, br } 或字串 */
export function run(r) {
  if (typeof r === 'string') r = { text: r };
  if (r.field) {
    return `<w:r>${rPr(r)}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${rPr(r)}<w:instrText xml:space="preserve"> ${r.field} </w:instrText></w:r><w:r>${rPr(r)}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${rPr(r)}<w:t>1</w:t></w:r><w:r>${rPr(r)}<w:fldChar w:fldCharType="end"/></w:r>`;
  }
  const lines = String(r.text ?? '').split('\n');
  const text = (l) => l.split('\t').map((t, k) => `${k ? '<w:tab/>' : ''}<w:t xml:space="preserve">${esc(t)}</w:t>`).join('');
  return `<w:r>${rPr(r)}${lines.map((l, i) => `${i ? '<w:br/>' : ''}${text(l)}`).join('')}</w:r>`;
}
function rPr(r) {
  const p = [];
  if (r.font) p.push(`<w:rFonts w:ascii="${r.font}" w:hAnsi="${r.font}" w:eastAsia="${r.font}"/>`);
  if (r.b) p.push('<w:b/><w:bCs/>');
  if (r.i) p.push('<w:i/>');
  if (r.color) p.push(`<w:color w:val="${r.color}"/>`);
  if (r.sz) p.push(`<w:sz w:val="${r.sz}"/><w:szCs w:val="${r.sz}"/>`);
  if (r.bdr) p.push(`<w:bdr w:val="${r.bdr.val ?? 'single'}" w:sz="${r.bdr.sz ?? 4}" w:space="0" w:color="${r.bdr.color}"/>`);
  if (r.shade) p.push(`<w:shd w:val="clear" w:color="auto" w:fill="${r.shade}"/>`);
  return p.length ? `<w:rPr>${p.join('')}</w:rPr>` : '';
}

/**
 * 段落
 * @param {string|object|Array} content 文字或 run 陣列
 * @param {{ style?, align?, before?, after?, keepNext?, b?, color?, sz?, pageBreakBefore?, indent?, line? }} o
 */
export function para(content, o = {}) {
  const runs = (Array.isArray(content) ? content : [content]).filter((x) => x != null && x !== '')
    .map((x) => (typeof x === 'number' ? String(x) : x)).map((x) => run(typeof x === 'string' ? { text: x, b: o.b, color: o.color, sz: o.sz } : { b: o.b, color: o.color, sz: o.sz, ...x }));
  const pp = [];
  if (o.style) pp.push(`<w:pStyle w:val="${o.style}"/>`);
  if (o.keepNext) pp.push('<w:keepNext/>');
  if (o.keepLines) pp.push('<w:keepLines/>');
  if (o.pageBreakBefore) pp.push('<w:pageBreakBefore/>');
  if (o.border) pp.push(`<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="2" w:color="${o.border}"/></w:pBdr>`);
  if (o.borderTop) pp.push(`<w:pBdr><w:top w:val="single" w:sz="4" w:space="3" w:color="${o.borderTop}"/></w:pBdr>`);
  if (o.box) pp.push(`<w:pBdr>${['top', 'left', 'bottom', 'right'].map((x) => `<w:${x} w:val="single" w:sz="12" w:space="3" w:color="${o.box}"/>`).join('')}</w:pBdr>`);
  if (o.shade) pp.push(`<w:shd w:val="clear" w:color="auto" w:fill="${o.shade}"/>`);
  if (o.tabRight) pp.push(`<w:tabs><w:tab w:val="right" w:pos="${o.tabRight}"/></w:tabs>`);
  if (o.before != null || o.after != null || o.line != null) {
    pp.push(`<w:spacing${o.before != null ? ` w:before="${o.before}"` : ''}${o.after != null ? ` w:after="${o.after}"` : ''}${o.line != null ? ` w:line="${o.line}" w:lineRule="auto"` : ''}/>`);
  }
  if (o.indent) pp.push(`<w:ind w:left="${o.indent}"/>`);
  if (o.align) pp.push(`<w:jc w:val="${o.align}"/>`);
  return `<w:p>${pp.length ? `<w:pPr>${pp.join('')}</w:pPr>` : ''}${runs.join('')}</w:p>`;
}

/**
 * 表格
 * @param {Array<Array<cell>>} rows cell = 字串 | { content, fill, span, vMerge:'restart'|'continue', align, b, color, sz, valign }
 * @param {number[]} widths 各欄寬（twips）
 * @param {{ headerRows?, borderColor?, sz?, cantSplit?, layoutFixed? }} o
 */
export function table(rows, widths, o = {}) {
  const bc = o.borderColor ?? LINE;
  const total = widths.reduce((a, b) => a + b, 0);
  const borders = o.noBorders
    ? '<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>'
    : `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="${bc}"/>`).join('')}</w:tblBorders>`;
  const tblPr = `<w:tblPr><w:tblW w:w="${total}" w:type="dxa"/>${o.align ? `<w:jc w:val="${o.align}"/>` : ''}${borders}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="${o.padV ?? 40}" w:type="dxa"/><w:left w:w="${o.padH ?? 100}" w:type="dxa"/><w:bottom w:w="${o.padV ?? 40}" w:type="dxa"/><w:right w:w="${o.padH ?? 100}" w:type="dxa"/></w:tblCellMar></w:tblPr>`;
  const grid = `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
  const body = rows.map((cells, ri) => {
    const isHeader = ri < (o.headerRows ?? 0);
    let col = 0;
    const tcs = cells.map((c) => {
      const cell = typeof c === 'object' && c !== null && !Array.isArray(c) ? c : { content: c };
      const span = cell.span ?? 1;
      const w = widths.slice(col, col + span).reduce((a, b) => a + b, 0);
      col += span;
      const tcPr = [`<w:tcW w:w="${w}" w:type="dxa"/>`];
      if (span > 1) tcPr.push(`<w:gridSpan w:val="${span}"/>`);
      if (cell.vMerge) tcPr.push(`<w:vMerge${cell.vMerge === 'restart' ? ' w:val="restart"' : ''}/>`);
      // cell.borders＝{ top, left, bottom, right }，每邊 { val, sz, color }；val:'nil' 是沒有框
      const sides = cell.borders ?? (cell.borderTop ? { top: { sz: 12, color: cell.borderTop } } : null);
      if (sides) tcPr.push(`<w:tcBorders>${['top', 'left', 'bottom', 'right'].filter((x) => sides[x]).map((x) => `<w:${x} w:val="${sides[x].val ?? 'single'}" w:sz="${sides[x].sz ?? 4}" w:space="0" w:color="${sides[x].color ?? 'auto'}"/>`).join('')}</w:tcBorders>`);
      if (cell.fill) tcPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${cell.fill}"/>`);
      tcPr.push(`<w:vAlign w:val="${cell.valign ?? 'center'}"/>`);
      const ps = Array.isArray(cell.paras) ? cell.paras
        : [para(cell.content ?? '', { keepNext: cell.keepNext || isHeader, align: cell.align ?? 'left', b: cell.b ?? (isHeader ? true : undefined), color: cell.color, sz: cell.sz ?? o.sz, after: 0, before: 0, line: cell.line ?? 252 })];
      return `<w:tc><w:tcPr>${tcPr.join('')}</w:tcPr>${ps.join('')}</w:tc>`;
    }).join('');
    const trPr = [];
    if (isHeader) trPr.push('<w:tblHeader/>');
    if (o.cantSplit !== false) trPr.push('<w:cantSplit/>');
    if (o.rowHeight) trPr.push(`<w:trHeight w:val="${o.rowHeight}"${o.rowRule ? ` w:hRule="${o.rowRule}"` : ''}/>`);
    return `<w:tr>${trPr.length ? `<w:trPr>${trPr.join('')}</w:trPr>` : ''}${tcs}</w:tr>`;
  }).join('');
  return `<w:tbl>${tblPr}${grid}${body}</w:tbl>`;
}

function stylesXml() {
  const f = `<w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:eastAsia="${FONT}" w:cs="${FONT}"/>`;
  const heading = (id, name, sz, color, before, after, border) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${before}" w:after="${after}"/>${border ? `<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="3" w:color="${border}"/></w:pBdr>` : ''}<w:outlineLvl w:val="${id === 'Heading1' ? 0 : 1}"/></w:pPr><w:rPr><w:b/><w:bCs/><w:color w:val="${color}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr></w:style>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr>${f}<w:color w:val="${INK}"/><w:sz w:val="${SZ.body}"/><w:szCs w:val="${SZ.body}"/><w:lang w:val="en-US" w:eastAsia="zh-TW"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="60" w:line="252" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${heading('Heading1', 'heading 1', SZ.head, INK, 180, 80, LINE)}${heading('Heading2', 'heading 2', SZ.body, INK, 140, 60, null)}<w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr><w:color w:val="${MUTE}"/><w:sz w:val="${SZ.note}"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr><w:color w:val="${MUTE}"/><w:sz w:val="${SZ.note}"/></w:rPr></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`;
}

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

/**
 * @param {{ body: string[], header?: string, footer?: string, margins?: {top,bottom,left,right}, title?: string, created?: string, landscape?: boolean }} doc
 * @returns {Uint8Array}
 */
let capture = false;
/** 合併下載用：fn 裡呼叫 buildDocx 時不打包，回傳版面規格（body、頁首頁尾、邊界），交給 buildDocxSections 合成一份 */
export function captureDocx(fn) {
  const was = capture;
  capture = true;
  try { return fn(); } finally { capture = was; }
}

const MARGINS = { top: PAGE.margin, bottom: PAGE.margin, left: PAGE.margin, right: PAGE.margin };
const fontTableXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:font w:name="${FONT}"><w:altName w:val="微軟正黑體"/><w:panose1 w:val="020B0604030504040204"/><w:charset w:val="88"/><w:family w:val="swiss"/><w:pitch w:val="variable"/></w:font></w:fonts>`;
const firstFooter = (doc, i) => (doc.titlePg && doc.footer ? `<w:footerReference w:type="first" r:id="rIdFooter${i}"/>` : '');

function sectPr(doc, i = '') {
  const m = doc.margins ?? MARGINS;
  return `<w:sectPr>${doc.header ? `<w:headerReference w:type="default" r:id="rIdHeader${i}"/>` : ''}${doc.footer ? `<w:footerReference w:type="default" r:id="rIdFooter${i}"/>` : ''}${firstFooter(doc, i)}<w:pgSz w:w="${doc.landscape ? A4.h : A4.w}" w:h="${doc.landscape ? A4.w : A4.h}"${doc.landscape ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${m.top}" w:right="${m.right}" w:bottom="${m.bottom}" w:left="${m.left}" w:header="500" w:footer="500" w:gutter="0"/>${i !== '' ? '<w:pgNumType w:start="1"/>' : ''}${doc.titlePg ? '<w:titlePg/>' : ''}</w:sectPr>`;
}

/**
 * 多份文件合成一份：每份一節（新頁開始、頁碼從 1 起算、各自的頁首頁尾與直橫向）。
 * 頁尾「共 N 頁」改成本節頁數，合併後每份仍寫自己的頁數。
 * @param {Array<object>} docs captureDocx 拿到的規格
 */
export function buildDocxSections(docs, props = {}) {
  if (!docs.length) throw new Error('沒有要合併的文件');
  const body = docs.map((d, i) => (i < docs.length - 1 ? `${d.body.join('')}<w:p><w:pPr>${sectPr(d, i + 1)}</w:pPr></w:p>` : `${d.body.join('')}${sectPr(d, i + 1)}`)).join('');
  const fix = (x) => x.replace(/ NUMPAGES /g, ' SECTIONPAGES ');
  const parts = [];
  const rels = [];
  const types = [];
  docs.forEach((d, i) => {
    if (d.header) { parts.push({ name: `word/header${i + 1}.xml`, data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:hdr ${NS}>${fix(d.header)}</w:hdr>` }); rels.push(`<Relationship Id="rIdHeader${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header${i + 1}.xml"/>`); types.push(`<Override PartName="/word/header${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>`); }
    if (d.footer) { parts.push({ name: `word/footer${i + 1}.xml`, data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr ${NS}>${fix(d.footer)}</w:ftr>` }); rels.push(`<Relationship Id="rIdFooter${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer${i + 1}.xml"/>`); types.push(`<Override PartName="/word/footer${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>`); }
  });
  return packDocx({ title: props.title ?? docs[0].title, created: props.created ?? docs[0].created }, body, rels.join(''), types.join(''), parts);
}

function packDocx(doc, bodyXml, relsXml, typesXml, extra) {
  const files = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/word/fontTable.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml"/>${typesXml}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
    { name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(doc.title ?? '')}</dc:title><dc:creator>zero-credit-checker</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${esc((doc.created ?? new Date().toISOString()).replace(/\.\d+Z$/, 'Z'))}</dcterms:created></cp:coreProperties>` },
    { name: 'word/_rels/document.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/><Relationship Id="rIdFonts" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable" Target="fontTable.xml"/>${relsXml}</Relationships>` },
    { name: 'word/styles.xml', data: stylesXml() },
    { name: 'word/fontTable.xml', data: fontTableXml },
    { name: 'word/settings.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:defaultTabStop w:val="480"/><w:characterSpacingControl w:val="compressPunctuation"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>` },
    { name: 'word/document.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${NS}><w:body>${bodyXml}</w:body></w:document>` },
    ...extra,
  ];
  return createZip(files);
}

export function buildDocx(doc) {
  if (capture) return { __docxSpec: true, ...doc };
  const m = doc.margins ?? MARGINS;
  const sect = `<w:sectPr>${doc.header ? '<w:headerReference w:type="default" r:id="rIdHeader"/>' : ''}${doc.footer ? '<w:footerReference w:type="default" r:id="rIdFooter"/>' : ''}${firstFooter(doc, '')}<w:pgSz w:w="${doc.landscape ? A4.h : A4.w}" w:h="${doc.landscape ? A4.w : A4.h}"${doc.landscape ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${m.top}" w:right="${m.right}" w:bottom="${m.bottom}" w:left="${m.left}" w:header="500" w:footer="500" w:gutter="0"/>${doc.titlePg ? '<w:titlePg/>' : ''}</w:sectPr>`;
  const extra = [];
  if (doc.header) extra.push({ name: 'word/header1.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:hdr ${NS}>${doc.header}</w:hdr>` });
  if (doc.footer) extra.push({ name: 'word/footer1.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr ${NS}>${doc.footer}</w:ftr>` });
  return packDocx(doc, `${doc.body.join('')}${sect}`,
    `${doc.header ? '<Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' : ''}${doc.footer ? '<Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' : ''}`,
    `${doc.header ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ''}${doc.footer ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}`,
    extra);
}

// ---------- 版型系統的共用區塊（每份 Word 都用同一組） ----------
/** 文件開頭：校名學期 → 標題 → 對象 → 資料狀態，下面一條粗線 */
export function docHead({ org, title, trial, who, status }) {
  return [
    org ? para(org, { sz: SZ.note, color: MUTE, after: 0 }) : '',
    para(title, { b: true, sz: SZ.title, after: 20 }),
    trial ? para(trial, { b: true, sz: SZ.body, after: 40, box: INK }) : '',
    who ? para(who, { sz: SZ.body, after: status ? 0 : 160, ...(status ? {} : { border: INK }) }) : '',
    status ? para(status, { sz: SZ.note, color: MUTE, after: 160, border: INK }) : '',
  ].join('');
}
/** 小節標題（不在大綱裡的短文件用） */
export const docSection = (text) => para(text, { style: 'Heading1' });
/** 頁尾：左邊說明、右邊頁碼 */
export function pageFooter(left, width = PAGE.width) {
  const t = (text) => ({ text, color: MUTE, sz: SZ.note });
  const f = (field) => ({ field, color: MUTE, sz: SZ.note });
  return para([t(`${left ?? ''}\t第 `), f('PAGE'), t(' 頁／共 '), f('NUMPAGES'), t(' 頁')], { tabRight: width, borderTop: LINE, after: 0, before: 0 });
}
