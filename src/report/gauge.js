// 缺課比例的灰階進度條（DESIGN.md §53.5，模擬稿 E1、E3）：預警單與班級總表的 Word 共用。用表格格子畫，不嵌圖片。
import { para, table } from './docx-writer.js';
import { SZ } from './theme.js';
import { INK, GAUGE } from './palette.js';

/** s＝{ fraction（0～1）, ratio（百分比文字）, level }。黑線是 1/3 門檻，右邊寫百分比 */
export function gaugeCell(s, cellWidth) {
  const label = 640;
  const width = Math.max(400, cellWidth - label - 200);
  const third = Math.round(width / 3);
  const fill = Math.round(width * Math.min(1, s.fraction ?? 0));
  const edges = [0, third, width];
  if (fill > 30 && fill < width - 30 && Math.abs(fill - third) > 30) edges.push(fill);
  edges.sort((a, b) => a - b);
  const thin = { sz: 6, color: GAUGE.frame };
  const nil = { val: 'nil' };
  const color = s.level === 'reached' ? GAUGE.reached : GAUGE.fill;
  const blank = '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>';
  const parts = edges.slice(1).map((to, i) => {
    const from = edges[i];
    return {
      paras: [blank], ...((from + to) / 2 < fill ? { fill: color } : {}),
      borders: { top: thin, bottom: thin, left: i === 0 ? thin : from === third ? { sz: 16, color: INK } : nil, right: to === width ? thin : nil },
    };
  });
  const text = { paras: [para(s.ratio, { sz: SZ.note, after: 0, before: 0, line: 200, align: 'right' })], borders: { top: nil, bottom: nil, left: thin, right: nil } };
  const widths = [...edges.slice(1).map((to, i) => to - edges[i]), label];
  return { paras: [table([[...parts, text]], widths, { noBorders: true, padV: 0, padH: 0, rowHeight: 230, rowRule: 'exact' }) + blank], align: 'center' };
}
