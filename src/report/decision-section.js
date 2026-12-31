// 報表的「學校決定」與「人工決定清單」（#330）：Word、Excel、缺課明細表、總表共用。沒有決定就什麼都不加。
import { para, table } from './docx-writer.js';
import { Sheet } from './xlsx-writer.js';
import { SZ, fitWidths } from './theme.js';
import { HEAD, INK } from './palette.js';

const HEAD_ROW = ['時間', '操作者', '決定', '依據'];
const th = (content) => ({ content, fill: HEAD, color: INK, b: true, align: 'center', sz: SZ.dense });
const td = (content) => ({ content: content ?? '', sz: SZ.dense });
const cells = (r) => [r.time, r.by, r.what, r.basis];

/** 事實與學校決定兩欄並列（單科缺課明細表用） */
export const comparisonDocx = (fact, decision, W) => table([
  [th('依校務系統資料計算'), th('學校決定')],
  [td(fact), td(`${decision.text}${decision.basis ? `\n依據：${decision.basis}` : ''}`)],
], fitWidths([1, 1], W), { headerRows: 1 });

/** 人工決定清單的表格；沒有紀錄回傳空陣列 */
export const decisionListDocx = (list, W) => (list?.length ? [
  table([HEAD_ROW.map(th), ...list.map((r) => cells(r).map(td))], fitWidths([1700, 1100, 4500, 2566], W), { headerRows: 1 }),
] : []);

export function decisionSheet(list) {
  const sh = new Sheet('人工決定清單');
  [18, 12, 48, 36].forEach((w, i) => sh.width(i + 1, w));
  sh.merge(1, 1, 1, 4, { v: '人工決定清單', s: 'title' });
  sh.row(3, HEAD_ROW, 'th');
  sh.freeze = { row: 4, col: 1 };
  sh.printTitleRows = [3, 3];
  list.forEach((r, i) => sh.row(4 + i, cells(r), 'td'));
  sh.layout();
  return sh;
}

export const decisionTitle = () => para({ text: '人工決定清單（本系統登記的人工決定與依據）', b: true, color: INK }, { before: 120, after: 40, keepNext: true, sz: SZ.body });
