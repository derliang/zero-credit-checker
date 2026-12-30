// 匯出檔版型系統（DESIGN.md §35）：Word、Excel、列印 PDF 共用的字型、字級、間距。顏色在 palette.js。
// 原則：一套字型（微軟正黑體）、五級字、只用一般與粗體、任何文字不小於 9pt。

export const FONT = 'Microsoft JhengHei';

/** 字級（pt） */
export const PT = {
  title: 18,   // 文件標題
  head: 13,    // 小節標題、結論句
  body: 11,    // 內文、一般表格
  dense: 10,   // 欄位多的表格、明細
  note: 9,     // 附註、頁首頁尾（最小）
  figure: 26,  // 全校總表的人數大字（唯一例外）
};
/** Word 的 w:sz（半點） */
export const SZ = Object.fromEntries(Object.entries(PT).map(([k, v]) => [k, v * 2]));

export const PAGE = {
  margin: 850,        // 15 mm
  denseMargin: 720,   // 12.7 mm：欄位很多的全校總表
  width: 11906 - 850 * 2,         // 直式內容寬（twips）
  landscapeWidth: 16838 - 850 * 2,
};

/** 把一組欄寬等比例放大到指定總寬（最後一欄吸收進位差） */
export function fitWidths(widths, total = PAGE.width) {
  const sum = widths.reduce((a, w) => a + w, 0);
  const out = widths.map((w) => Math.floor((w * total) / sum));
  out[out.length - 1] += total - out.reduce((a, w) => a + w, 0);
  return out;
}
