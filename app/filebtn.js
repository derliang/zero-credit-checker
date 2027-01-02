// 下載按鈕的圖示與字樣（#499，DESIGN.md「下載按鈕」）：圖示是自己畫的線條圖（不用各家商標）。
// 格式色只有 Word、Excel、PDF 三種（fmtClass），其餘中性。
import { html, raw } from './ui.js';

const NAMES = { word: 'Word', excel: 'Excel', pdf: 'PDF', zip: 'ZIP', csv: 'CSV', ics: '行事曆', backup: '備份', save: '存', rules: '規則', files: '' };
// 紙張外框＋右下角折角以外的記號：W、X、P、拉鍊、橫列
const MARKS = { word: 'M8 12l1.5 6L12 13l2.5 5L16 12', excel: 'M9 12l6 6M15 12l-6 6', pdf: 'M9.5 18v-6H13a2 2 0 0 1 0 4H9.5', zip: 'M12 11v1M12 14v1M12 17v1' };
const CLASSES = { word: 'fmt-word', excel: 'fmt-excel', pdf: 'fmt-pdf', docx: 'fmt-word', xlsx: 'fmt-excel' };
const KINDS = { docx: 'word', xlsx: 'excel' };

export const fmtClass = (kind) => CLASSES[kind] ?? '';

export function fileIcon(kind, size = 16) {
  const mark = MARKS[KINDS[kind] ?? kind] ?? 'M12 11v6M9 15l3 3 3-3';
  return raw(`<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h9l5 5v13H5zM14 3v5h5"></path><path d="${mark}"></path></svg>`);
}

/** 「[圖示] 下載○○檔」。subject 是要下載的東西（可省略）；kind 可以是 docx／xlsx */
export function fileLabel(kind, subject = '', size = 16) {
  const name = NAMES[KINDS[kind] ?? kind] ?? '';
  // 還不知道格式（沒有檔案可下載，或一次好幾種）只寫「下載」
  return html`${fileIcon(kind, size)}下載${subject}${name ? `${name}檔` : ''}`;
}
