// 測試用：以程式合成 .xlsx（全部虛構資料）。
import { makeZip } from './docx-builder.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (c) => (c >= 26 ? colName(Math.floor(c / 26) - 1) : '') + String.fromCharCode(65 + (c % 26));

/**
 * @param {Array<{ name: string, rows: Array<Array<string|number|{v: string, struck: boolean}|null>>, hiddenRows?: number[], hidden?: boolean }>} sheets
 */
export function makeXlsx(sheets) {
  const shared = [];
  const files = {};
  const sheetXml = (sh) => `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sh.rows.map((row, r) => `<row r="${r + 1}"${sh.hiddenRows?.includes(r) ? ' hidden="1"' : ''}>${row.map((cell, c) => {
    if (cell == null || cell === '') return '';
    const ref = `${colName(c)}${r + 1}`;
    if (typeof cell === 'number') return `<c r="${ref}"><v>${cell}</v></c>`;
    const o = typeof cell === 'string' ? { v: cell } : cell;
    let i = shared.indexOf(o.v);
    if (i < 0) i = shared.push(o.v) - 1;
    return `<c r="${ref}" t="s"${o.struck ? ' s="1"' : ''}><v>${i}</v></c>`;
  }).join('')}</row>`).join('')}</sheetData></worksheet>`;
  sheets.forEach((sh, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(sh); });
  files['xl/workbook.xml'] = `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((sh, i) => `<sheet name="${esc(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"${sh.hidden ? ' state="hidden"' : ''}/>`).join('')}</sheets></workbook>`;
  files['xl/_rels/workbook.xml.rels'] = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`;
  files['xl/sharedStrings.xml'] = `<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${shared.map((v) => `<si><t>${esc(v)}</t></si>`).join('')}</sst>`;
  files['xl/styles.xml'] = '<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts><font/><font><strike/></font></fonts><cellXfs><xf fontId="0"/><xf fontId="1"/></cellXfs></styleSheet>';
  return makeZip(files);
}
