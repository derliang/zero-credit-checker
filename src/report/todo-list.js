// 待處理清單（設計稿 P02「下載全校報表」）：檢核結果頁的待處理事項列成一份 Excel，給要分工處理的人。
// 不做新的判定，只照 app/issues.js 的分組、標題、說明與狀態抄出來；班級一欄依班排序。

import { Sheet, buildXlsx } from './xlsx-writer.js';
import { buildDocx, para, table, pageFooter } from './docx-writer.js';
import { PAGE, SZ } from './theme.js';
import { cleanOmit, picker } from './items.js';

/**
 * @param {{ title: string, scopeName: string, termLabel?: string, generatedAtText: string,
 *   rows: { className: string, group: string, title: string, detail: string, state: string, lines?: string[] }[], omit?: string[] }} m
 *   omit：取消勾選的欄（items.js 的 todo）；「事項」固定印出
 * @returns {Uint8Array}
 */
export function renderTodoXlsx(m) {
  const has = picker(cleanOmit('todo', m.omit));
  const keys = ['table.class', 'table.group', null, 'table.detail', 'table.state'];
  const pick = (cells) => cells.filter((_, i) => keys[i] == null || has(keys[i]));
  const head = pick(['班級', '分類', '事項', '說明', '狀態']);
  const sh = new Sheet('待處理清單');
  pick([12, 9, 34, 58, 12]).forEach((w, i) => sh.width(i + 1, w));
  const top = (row, cell) => (head.length > 1 ? sh.merge(row, 1, row, head.length, cell) : sh.set(row, 1, cell));
  top(1, { v: m.title, s: 'title' });
  top(2, { v: [m.scopeName, m.termLabel, `製表 ${m.generatedAtText}`, `共 ${m.rows.length} 件`].filter(Boolean).join('　｜　'), s: 'sub' });
  sh.row(4, head, 'th');
  sh.freeze = { row: 5, col: 1 };
  sh.printTitleRows = [4, 4];
  let r = 5;
  for (const row of m.rows) {
    const detail = [row.detail, ...(row.lines?.length > 1 ? row.lines : [])].filter(Boolean).join('\n');
    sh.row(r++, pick([row.className, row.group, row.title, detail, row.state]), 'td');
  }
  if (!m.rows.length) {
    if (head.length > 1) sh.merge(r, 1, r, head.length, { v: '沒有待處理的事', s: 'tdc' });
    else sh.set(r, 1, { v: '沒有待處理的事', s: 'tdc' });
    r++;
  }
  sh.landscape = true;
  sh.layout();
  return buildXlsx([sh], { title: m.title });
}

/** 待處理清單的 PDF 版面（沒有 Word 下載；只拿來轉列印頁，欄位與勾選和 Excel 同一套） */
export function renderTodoDocx(m) {
  const has = picker(cleanOmit('todo', m.omit));
  const keys = ['table.class', 'table.group', null, 'table.detail', 'table.state'];
  const pick = (cells) => cells.filter((_, i) => keys[i] == null || has(keys[i]));
  const W = PAGE.landscapeWidth;
  const share = pick([12, 9, 34, 58, 12]);
  const sum = share.reduce((a, b) => a + b, 0);
  const widths = share.map((w) => Math.floor((W * w) / sum));
  widths[widths.length - 1] += W - widths.reduce((a, b) => a + b, 0);
  const head = pick(['班級', '分類', '事項', '說明', '狀態']).map((c) => ({ content: c, b: true, align: 'center', sz: SZ.dense }));
  const rows = m.rows.map((r) => pick([r.className, r.group, r.title, [r.detail, ...(r.lines?.length > 1 ? r.lines : [])].filter(Boolean).join('\n'), r.state])
    .map((c) => ({ content: c ?? '', sz: SZ.dense })));
  const body = [
    para({ text: m.title, b: true, sz: SZ.title }),
    para({ text: [m.scopeName, m.termLabel, `製表 ${m.generatedAtText}`, `共 ${m.rows.length} 件`].filter(Boolean).join('　｜　'), sz: SZ.note }),
    table([head, ...(rows.length ? rows : [[{ content: '沒有待處理的事', span: head.length, align: 'center' }]])], widths, { headerRows: 1 }),
  ];
  return buildDocx({ body, footer: pageFooter('', W), landscape: true, title: m.title });
}
