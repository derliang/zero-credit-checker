// 匯出檔共用色票：與網站淺色 tokens 同一套（DESIGN.md「匯出檔版型」）。
// 標題與表頭不用彩色；狀態色只給狀態格與狀態標籤。

export const INK = '1E2430';     // 主文字、標題
export const MUTE = '4A5260';    // 資訊列、說明
export const LINE = 'B8BEC8';    // 框線
export const HEAD = 'EEF0F3';    // 表頭底色（淺灰，字用 INK 粗體）
export const ZEBRA = 'F8F9FA';   // 隔行
export const NOTE_BG = 'F5F5F5'; // 補充說明的淺灰底
export const WHITE = 'FFFFFF';   // 實心狀態底上的字

/** 狀態色：text＝字色、strong＝實心底（白字）、bg＝淺底 */
export const STATUS = {
  reached: { text: '7D2A23', strong: 'A8382F', bg: 'F9E5E2' }, // 已達 1/3
  near: { text: '6E4A0C', strong: 'B07A1F', bg: 'FBF1DC' },    // 預警
  remind: { text: '6E4A0C', strong: 'B07A1F', bg: 'FDF8EC' },  // 提醒
  ok: { text: '24583F', strong: '2F7352', bg: 'E5F1EA' },      // 完成／未達
  paused: { text: '3A4556', strong: '4E5B6E', bg: 'EAEDF1' },  // 暫停判定、無資料
};

/** 全校總表（DESIGN.md §27）：黑白列印要分得出來，比網頁的 --danger、--warn 深 */
export const SCHOOL = {
  reached: '8E2A22',   // 已達 1/3：實心底白字
  nearBg: 'F6E3B8',    // 預警：淺底
  nearLine: '8A5C10',  // 預警框、提醒虛線框
  barNear: 'C08A2E',   // 長條第二段
  barRemind: 'EBCF93', // 長條第三段
  tileLine: '878E99',
};

/** 預警單缺課比例的灰階進度條（DESIGN.md §53.5，模擬稿 E1）：填色、已達、外框 */
export const GAUGE = { fill: '8A919C', reached: INK, frame: MUTE };

/** 全校總表圖表頁的熱度格（灰階，第 4、5 階白字；DESIGN.md §53.3）與請假長條 */
export const HEAT = ['E6E8EC', 'C9CED5', '878E99', '4F5765', '2E3A4B'];
export const LEAVE_BAR = '878E99';
