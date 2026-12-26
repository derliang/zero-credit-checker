// 測試用：以程式合成文字型 PDF（全部虛構資料）。模仿 Word「另存為 PDF」：Type0 字型＋ToUnicode、
// 框線是細長的填色矩形、FlateDecode、段落有結構標記。不需任何套件。
import { deflateSync } from 'node:zlib';

const SIZE = 8;
const LEADING = 10;
const PAGE = [842, 595];
const hex4 = (n) => n.toString(16).padStart(4, '0');

/**
 * @param {Array<Array<object>>} pages 每頁一串項目：
 *   { type: 'p', text }                              一行文字（自動往下排）
 *   { type: 'table', widths: number[], rows }        rows[r] 只列「從這一列開始」的格子：字串，或 { text, span, rowspan, diagonal }
 *                                                    字串裡 '|' 分段落；段落裡的 '^' 是自動換行（同一段落、下一行）
 * @param {object} [opts] tagged＝段落標記；compress；objStm＝非串流物件壓在 ObjStm；unicode＝附文字對照表；
 *   scanned＝整頁只有影像；encrypt＝宣告加密
 */
export function makePdf(pages, { tagged = true, compress = true, objStm = false, unicode = true, scanned = false, encrypt = false } = {}) {
  const used = new Set();
  const objects = new Map();   // num → { dict: string, stream?: Buffer }
  let next = 1;
  const reserve = () => next++;
  const set = (num, dict, stream) => { objects.set(num, { dict, stream }); return num; };
  const add = (dict, stream) => set(reserve(), dict, stream);
  const pack = (text) => (compress ? { extra: '/Filter /FlateDecode ', data: deflateSync(Buffer.from(text, 'latin1')) } : { extra: '', data: Buffer.from(text, 'latin1') });
  const addStream = (text, dict = '') => { const s = pack(text); return add(`<< ${dict}${s.extra}/Length ${s.data.length} >>`, s.data); };

  const catalog = reserve();
  const pageTree = reserve();
  const font = reserve();
  const structRoot = reserve();
  const document = reserve();
  const paragraphs = [];
  const image = add('<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 1 >>', Buffer.from([255]));

  const pageNums = pages.map((items) => {
    const num = reserve();
    let body = '';
    let mcid = 0;
    let y = PAGE[1] - 30;
    const show = (x, at, text) => {
      for (const ch of text) used.add(ch.codePointAt(0));
      body += `BT /F1 ${SIZE} Tf 1 0 0 1 ${x.toFixed(2)} ${at.toFixed(2)} Tm <${[...text].map((c) => hex4(c.codePointAt(0))).join('')}> Tj ET\n`;
    };
    /** 一個段落（可含多行）；回傳用掉的行數 */
    const paragraph = (x, at, text) => {
      const lines = String(text).split('^');
      const id = mcid++;
      if (tagged) { body += `/P <</MCID ${id}>> BDC\n`; paragraphs.push({ page: num, id }); }
      lines.forEach((line, i) => show(x, at - i * LEADING, line));
      if (tagged) body += 'EMC\n';
      return lines.length;
    };
    const rule = (x, at, w, h) => { body += `${x.toFixed(2)} ${at.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f\n`; };

    for (const item of items) {
      if (item.type === 'p') { paragraph(40, y - SIZE, item.text); y -= LEADING + 6; continue; }
      const xs = [40];
      for (const w of item.widths) xs.push(xs.at(-1) + w);
      const taken = item.rows.map(() => new Set());
      const cells = [];
      item.rows.forEach((row, r) => {
        let c = 0;
        for (const raw of row) {
          while (taken[r].has(c)) c++;
          const cell = typeof raw === 'string' ? { text: raw } : raw;
          const span = cell.span ?? 1;
          const rowspan = cell.rowspan ?? 1;
          for (let i = r; i < r + rowspan; i++) for (let k = c; k < c + span; k++) taken[i].add(k);
          cells.push({ ...cell, r, c, span, rowspan });
          c += span;
        }
      });
      const heights = item.rows.map((_, r) => {
        const lines = cells.filter((c) => c.r === r && c.rowspan === 1).map((c) => String(c.text ?? '').split(/[|^]/).length);
        return Math.max(1, ...lines) * LEADING + 6;
      });
      const ys = [y];
      for (const h of heights) ys.push(ys.at(-1) - h);
      for (const cell of cells) {
        const [l, r, t, b] = [xs[cell.c], xs[cell.c + cell.span], ys[cell.r], ys[cell.r + cell.rowspan]];
        rule(l, t - 0.25, r - l, 0.5);
        rule(l, b - 0.25, r - l, 0.5);
        rule(l - 0.25, b, 0.5, t - b);
        rule(r - 0.25, b, 0.5, t - b);
        if (cell.diagonal) body += `${l} ${b} m ${r} ${t} l S\n`;
        let line = 0;
        for (const text of String(cell.text ?? '').split('|')) {
          if (text) line += paragraph(l + 4, t - 3 - SIZE - line * LEADING, text);
          else line++;
        }
      }
      y = ys.at(-1) - 16;
    }
    if (scanned) body = 'q 800 0 0 560 20 20 cm /Im0 Do Q\n';
    const content = addStream(body);
    set(num, `<< /Type /Page /Parent ${pageTree} 0 R /Resources << /Font << /F1 ${font} 0 R >> /XObject << /Im0 ${image} 0 R >> >> /Contents ${content} 0 R >>`);
    return num;
  });

  const chars = [...used].sort((a, b) => a - b);
  const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap\n1 begincodespacerange <0000> <ffff> endcodespacerange\n${chars.length} beginbfchar\n${chars.map((c) => `<${hex4(c)}> <${hex4(c)}>`).join('\n')}\nendbfchar\nendcmap end end`;
  const toUnicode = unicode ? addStream(cmap) : null;
  const descendant = add('<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Test /DW 1000 >>');
  set(font, `<< /Type /Font /Subtype /Type0 /BaseFont /Test /Encoding /Identity-H /DescendantFonts [${descendant} 0 R]${toUnicode ? ` /ToUnicode ${toUnicode} 0 R` : ''} >>`);
  set(pageTree, `<< /Type /Pages /MediaBox [0 0 ${PAGE.join(' ')}] /Count ${pageNums.length} /Kids [${pageNums.map((n) => `${n} 0 R`).join(' ')}] >>`);
  const elements = paragraphs.map((p) => add(`<< /Type /StructElem /S /P /Pg ${p.page} 0 R /K ${p.id} >>`));
  set(document, `<< /Type /StructElem /S /Document /K [${elements.map((n) => `${n} 0 R`).join(' ')}] >>`);
  set(structRoot, `<< /Type /StructTreeRoot /K [${document} 0 R] >>`);
  set(catalog, `<< /Type /Catalog /Pages ${pageTree} 0 R${tagged ? ` /StructTreeRoot ${structRoot} 0 R` : ''} >>`);

  if (objStm) {
    const packed = [...objects].filter(([, o]) => !o.stream);
    let body = '';
    const offsets = packed.map(([num, o]) => { const at = body.length; body += `${o.dict}\n`; return `${num} ${at}`; });
    const head = `${offsets.join(' ')}\n`;
    for (const [num] of packed) objects.delete(num);
    addStream(head + body, `/Type /ObjStm /N ${packed.length} /First ${head.length} `);
  }

  const parts = [Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  for (const [num, o] of objects) {
    parts.push(Buffer.from(`${num} 0 obj\n${o.dict}\n`, 'latin1'));
    if (o.stream) parts.push(Buffer.from('stream\n'), o.stream, Buffer.from('\nendstream\n'));
    parts.push(Buffer.from('endobj\n'));
  }
  parts.push(Buffer.from(`trailer\n<< /Root ${catalog} 0 R${encrypt ? ' /Encrypt << /Filter /Standard >>' : ''} >>\n%%EOF\n`, 'latin1'));
  return new Uint8Array(Buffer.concat(parts));
}
