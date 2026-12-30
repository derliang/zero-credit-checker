// 測試用：以程式合成 docx（全部虛構資料）。不需任何套件。
import { deflateRawSync } from 'node:zlib';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** files: { name: string|Uint8Array }；compress=true 用 deflate，否則 stored */
export function makeZip(files, { compress = true } = {}) {
  const enc = new TextEncoder();
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = typeof content === 'string' ? enc.encode(content) : content;
    const nameBytes = enc.encode(name);
    const comp = compress ? new Uint8Array(deflateRawSync(data)) : data;
    const crc = crc32(data);
    const method = compress ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8); local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBytes.length, 26);
    locals.push(local, nameBytes, comp);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10); central.writeUInt32LE(crc, 16); central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBytes.length, 28); central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + comp.length;
  }
  const cdSize = centrals.reduce((s, b) => s + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(centrals.length / 2, 8); end.writeUInt16LE(centrals.length / 2, 10);
  end.writeUInt32LE(cdSize, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, ...centrals, end]));
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function p(text) {
  return `<w:p><w:r><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
}

/**
 * 儲存格：text 可為字串（以 | 分段落）或 { text, span, vMerge:'restart'|'continue', diagonal:true, struck:'有刪除線的字',
 * nested:[[格,…],…]（儲存格裡再放一個表格） }
 */
export function tc(c) {
  const o = typeof c === 'string' ? { text: c } : c;
  const pr = [];
  if (o.span > 1) pr.push(`<w:gridSpan w:val="${o.span}"/>`);
  if (o.vMerge === 'restart') pr.push('<w:vMerge w:val="restart"/>');
  if (o.vMerge === 'continue') pr.push('<w:vMerge/>');
  if (o.diagonal) pr.push('<w:tcBorders><w:tr2bl w:val="single" w:sz="4"/></w:tcBorders>');
  else pr.push('<w:tcBorders><w:tr2bl w:val="nil"/></w:tcBorders>');
  const gone = o.struck ? `<w:p><w:r><w:rPr><w:strike/></w:rPr><w:t>${esc(o.struck)}</w:t></w:r></w:p>` : '';
  const paras = String(o.text ?? '').split('|').map(p).join('') + gone + (o.nested ? `${tbl(o.nested)}<w:p/>` : '');
  return `<w:tc><w:tcPr>${pr.join('')}</w:tcPr>${paras}</w:tc>`;
}

/** 列：儲存格陣列，或 { cells, before, after }（w:gridBefore／w:gridAfter） */
export function tbl(rows) {
  const tr = (r) => {
    const { cells, before, after } = Array.isArray(r) ? { cells: r } : r;
    const pr = `${before ? `<w:gridBefore w:val="${before}"/>` : ''}${after ? `<w:gridAfter w:val="${after}"/>` : ''}`;
    return `<w:tr>${pr ? `<w:trPr>${pr}</w:trPr>` : ''}${cells.map(tc).join('')}</w:tr>`;
  };
  return `<w:tbl><w:tblPr/>${rows.map(tr).join('')}</w:tbl>`;
}

export function docx(bodyXml, opts) {
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${bodyXml}<w:sectPr/></w:body></w:document>`;
  return makeZip({
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    'word/document.xml': xml,
  }, opts);
}

const DAYS = ['週一', '週二', '週三', '週四', '週五'];
const ROWS = [
  ['第0節', '07:25', '07:55'], ['第1節', '08:00', '08:50'], ['第2節', '09:00', '09:50'], ['第3節', '10:00', '10:50'],
  ['第4節', '11:00', '11:50'], null, ['第5節', '12:55', '13:45'], ['第6節', '13:50', '14:40'], ['第7節', '14:45', '15:35'],
  ['課後輔導', '15:50', '16:40'], ['課後營隊', '16:45', '17:30'],
];

/**
 * 合成一張與樣本同格式的課表（高中部欄＋初中部欄＋週一～五，週三占兩格）。
 * grid[weekday 1..5][period '0'..'7','8','9'] = 儲存格內容（字串或 tc 物件）
 */
export function timetableTable(grid) {
  const header = [tc('高中部|時間'), tc('初中部|時間'), ...DAYS.map((d, i) => (i === 2 ? { text: d, span: 2 } : d))];
  const rows = [header];
  for (const r of ROWS) {
    if (!r) { rows.push([{ text: '午餐與午休', span: 2 }, { text: '午餐11:50-12:20', span: 6 }]); continue; }
    const key = r[0] === '課後輔導' ? '8' : r[0] === '課後營隊' ? '9' : r[0].replace(/\D/g, '');
    const label = `${r[0]}|${r[1]}|${r[2]}`;
    const row = [label, label];
    for (let wd = 1; wd <= 5; wd++) {
      const v = grid[wd]?.[key] ?? '';
      const cell = typeof v === 'string' ? { text: v } : { ...v };
      if (wd === 3 && !cell.split) cell.span = 2;
      if (cell.split) { row.push(...cell.split); continue; }
      row.push(cell);
    }
    rows.push(row);
  }
  return tbl(rows);
}

/**
 * 合成一張調課單。rows: [subject, [m,d,wd,p], [m,d,wd,p], note?, 班級欄?]
 * full：資料填滿，最後一筆寫在「此　致」那一列；teacher：任課教師聯，表尾署名是老師、每列自帶班級
 */
export function movesTable({ className, sheetNo, rows, range, issued = [10, 1], full = false, teacher = null }) {
  const header = ['班級', '科目', { text: '原訂時間', span: 10 }, { text: '改訂時間', span: 9 }, '備註'];
  const data = rows.map(([subj, f, t, note, cls]) => {
    const slot = (s, first) => [String(s[0]), first ? { text: '月', span: 2 } : '月', String(s[1]), '日', '星期', String(s[2]), '第', String(s[3]), '節'];
    return [cls ?? '', subj, ...slot(f, true), ...slot(t, false), note ?? ''];
  });
  const blank = ['', '', '', { text: '月', span: 2 }, '', '日', '星期', '', '第', '', '節', '', '月', '', '日', '星期', '', '第', '', '節', ''];
  const cls = teacher ?? `${className}${sheetNo ? `|(${sheetNo})` : ''}`;
  const footer1 = [{ text: cls, span: 2, vMerge: 'restart' }, { text: '老師', span: 2 }, { text: '', span: 10, vMerge: 'restart' }, { text: '教務處', span: 3, vMerge: 'restart' }, String(issued[0]), '月', String(issued[1]), '日', ''];
  const footer2 = [{ text: '', span: 2, vMerge: 'continue' }, { text: '班', span: 2 }, { text: '', span: 10, vMerge: 'continue' }, { text: '', span: 3, vMerge: 'continue' }, '', '', '', '', ''];
  const rangeRow = [{ text: '※調動日期自', span: 2 }, String(range[0]), { text: '年', span: 2 }, String(range[1]), '月', String(range[2]), { text: '日至', span: 2 }, String(range[3]), '月', String(range[4]), { text: '日止。', span: 2 }, { text: '', span: 7 }];
  return p('調　課　通　知　單') + tbl([header, ...(full ? [...data.slice(0, -1), ['此　致', ...data.at(-1).slice(1)]] : [...data, blank, ['此　致', ...Array(20).fill('')]]), footer1, footer2, rangeRow]);
}

/**
 * 文字方塊（放在段落的 run 裡）。Word 會同時寫在 mc:Choice（wps）與 mc:Fallback（VML），兩邊內容相同。
 * 用法：pWith(['標題文字', textBox('導師：王')])
 */
export function textBox(text) {
  const inner = `<w:txbxContent>${p(text)}</w:txbxContent>`;
  return `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wps:wsp><wps:txbx>${inner}</wps:txbx></wps:wsp></w:drawing></mc:Choice>`
    + `<mc:Fallback><w:pict><v:shape><v:textbox>${inner}</v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;
}

/** 一個段落，內容依序為文字（字串）或已組好的 run（以 <w:r 開頭的 XML） */
export function pWith(parts) {
  return `<w:p>${parts.map((x) => (x.startsWith('<w:r') ? x : `<w:r><w:t xml:space="preserve">${esc(x)}</w:t></w:r>`)).join('')}</w:p>`;
}
