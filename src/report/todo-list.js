// 待處理清單（設計稿 P02「下載全校報表」）：檢核結果頁的待處理事項列成一份 Excel，給要分工處理的人。
// 不做新的判定，只照 app/issues.js 的分組、標題、說明與狀態抄出來；班級一欄依班排序。

import { Sheet, buildXlsx } from './xlsx-writer.js';

/**
 * @param {{ title: string, scopeName: string, termLabel?: string, generatedAtText: string,
 *   rows: { className: string, group: string, title: string, detail: string, state: string, lines?: string[] }[] }} m
 * @returns {Uint8Array}
 */
export function renderTodoXlsx(m) {
  const head = ['班級', '分類', '事項', '說明', '狀態'];
  const sh = new Sheet('待處理清單');
  [12, 9, 34, 58, 12].forEach((w, i) => sh.width(i + 1, w));
  sh.merge(1, 1, 1, head.length, { v: m.title, s: 'title' });
  sh.merge(2, 1, 2, head.length, { v: [m.scopeName, m.termLabel, `製表 ${m.generatedAtText}`, `共 ${m.rows.length} 件`].filter(Boolean).join('　｜　'), s: 'sub' });
  sh.row(4, head, 'th');
  sh.freeze = { row: 5, col: 1 };
  sh.printTitleRows = [4, 4];
  let r = 5;
  for (const row of m.rows) {
    const detail = [row.detail, ...(row.lines?.length > 1 ? row.lines : [])].filter(Boolean).join('\n');
    sh.row(r++, [row.className, row.group, row.title, detail, row.state], 'td');
  }
  if (!m.rows.length) { sh.merge(r, 1, r, head.length, { v: '沒有待處理的事', s: 'tdc' }); r++; }
  sh.landscape = true;
  sh.layout();
  return buildXlsx([sh], { title: m.title });
}
