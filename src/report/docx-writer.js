// 極簡 .docx 產生器（無相依套件）：段落、文字樣式、表格（合併、底色、表頭重複）、頁首頁尾、頁碼、A4 版面。

import { createZip } from './zip.js';
import { esc } from './xlsx-writer.js';

export const FONT = 'Microsoft JhengHei';
export const A4 = { w: 11906, h: 16838 };

/** 文字片段：{ text, b, i, color, sz(半點), font, br } 或字串 */
export function run(r) {
  if (typeof r === 'string') r = { text: r };
  if (r.field) {
    return `<w:r>${rPr(r)}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${rPr(r)}<w:instrText xml:space="preserve"> ${r.field} </w:instrText></w:r><w:r>${rPr(r)}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${rPr(r)}<w:t>1</w:t></w:r><w:r>${rPr(r)}<w:fldChar w:fldCharType="end"/></w:r>`;
  }
  const lines = String(r.text ?? '').split('\n');
  return `<w:r>${rPr(r)}${lines.map((l, i) => `${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${esc(l)}</w:t>`).join('')}</w:r>`;
}
function rPr(r) {
  const p = [];
  if (r.font) p.push(`<w:rFonts w:ascii="${r.font}" w:hAnsi="${r.font}" w:eastAsia="${r.font}"/>`);
  if (r.b) p.push('<w:b/><w:bCs/>');
  if (r.i) p.push('<w:i/>');
  if (r.color) p.push(`<w:color w:val="${r.color}"/>`);
  if (r.sz) p.push(`<w:sz w:val="${r.sz}"/><w:szCs w:val="${r.sz}"/>`);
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
  if (o.shade) pp.push(`<w:shd w:val="clear" w:color="auto" w:fill="${o.shade}"/>`);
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
  const bc = o.borderColor ?? 'D0D5DD';
  const total = widths.reduce((a, b) => a + b, 0);
  const borders = o.noBorders
    ? '<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>'
    : `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="${bc}"/>`).join('')}</w:tblBorders>`;
  const tblPr = `<w:tblPr><w:tblW w:w="${total}" w:type="dxa"/>${o.align ? `<w:jc w:val="${o.align}"/>` : ''}${borders}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="${o.padV ?? 40}" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="${o.padV ?? 40}" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>`;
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
      if (cell.borderTop) tcPr.push(`<w:tcBorders><w:top w:val="single" w:sz="12" w:space="0" w:color="${cell.borderTop}"/></w:tcBorders>`);
      if (cell.fill) tcPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${cell.fill}"/>`);
      tcPr.push(`<w:vAlign w:val="${cell.valign ?? 'center'}"/>`);
      const ps = Array.isArray(cell.paras) ? cell.paras
        : [para(cell.content ?? '', { keepNext: cell.keepNext, align: cell.align ?? 'left', b: cell.b ?? (isHeader ? true : undefined), color: cell.color, sz: cell.sz ?? o.sz, after: 0, before: 0, line: cell.line ?? 260 })];
      return `<w:tc><w:tcPr>${tcPr.join('')}</w:tcPr>${ps.join('')}</w:tc>`;
    }).join('');
    const trPr = [];
    if (isHeader) trPr.push('<w:tblHeader/>');
    if (o.cantSplit !== false) trPr.push('<w:cantSplit/>');
    if (o.rowHeight) trPr.push(`<w:trHeight w:val="${o.rowHeight}"/>`);
    return `<w:tr>${trPr.length ? `<w:trPr>${trPr.join('')}</w:trPr>` : ''}${tcs}</w:tr>`;
  }).join('');
  return `<w:tbl>${tblPr}${grid}${body}</w:tbl>`;
}

function stylesXml() {
  const f = `<w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:eastAsia="${FONT}" w:cs="${FONT}"/>`;
  const heading = (id, name, sz, color, before, after, border) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${before}" w:after="${after}"/>${border ? `<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="3" w:color="${border}"/></w:pBdr>` : ''}<w:outlineLvl w:val="${id === 'Heading1' ? 0 : 1}"/></w:pPr><w:rPr><w:b/><w:bCs/><w:color w:val="${color}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr></w:style>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr>${f}<w:color w:val="1D2939"/><w:sz w:val="20"/><w:szCs w:val="20"/><w:lang w:val="en-US" w:eastAsia="zh-TW"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${heading('Heading1', 'heading 1', 26, '1F3A5F', 300, 120, '1F3A5F')}${heading('Heading2', 'heading 2', 21, '1F3A5F', 180, 80, null)}<w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr><w:color w:val="667085"/><w:sz w:val="16"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr><w:color w:val="667085"/><w:sz w:val="16"/></w:rPr></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`;
}

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

/**
 * @param {{ body: string[], header?: string, footer?: string, margins?: {top,bottom,left,right}, title?: string, created?: string, landscape?: boolean }} doc
 * @returns {Uint8Array}
 */
export function buildDocx(doc) {
  const m = doc.margins ?? { top: 1000, bottom: 1000, left: 1020, right: 1020 };
  const sect = `<w:sectPr>${doc.header ? '<w:headerReference w:type="default" r:id="rIdHeader"/>' : ''}${doc.footer ? '<w:footerReference w:type="default" r:id="rIdFooter"/>' : ''}<w:pgSz w:w="${doc.landscape ? A4.h : A4.w}" w:h="${doc.landscape ? A4.w : A4.h}"${doc.landscape ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${m.top}" w:right="${m.right}" w:bottom="${m.bottom}" w:left="${m.left}" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr>`;
  const files = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>${doc.header ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ''}${doc.footer ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
    { name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(doc.title ?? '')}</dc:title><dc:creator>zero-credit-checker</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${esc((doc.created ?? new Date().toISOString()).replace(/\.\d+Z$/, 'Z'))}</dcterms:created></cp:coreProperties>` },
    { name: 'word/_rels/document.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>${doc.header ? '<Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' : ''}${doc.footer ? '<Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' : ''}</Relationships>` },
    { name: 'word/styles.xml', data: stylesXml() },
    { name: 'word/settings.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:defaultTabStop w:val="480"/><w:characterSpacingControl w:val="compressPunctuation"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>` },
    { name: 'word/document.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${NS}><w:body>${doc.body.join('')}${sect}</w:body></w:document>` },
  ];
  if (doc.header) files.push({ name: 'word/header1.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:hdr ${NS}>${doc.header}</w:hdr>` });
  if (doc.footer) files.push({ name: 'word/footer1.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr ${NS}>${doc.footer}</w:ftr>` });
  return createZip(files);
}
