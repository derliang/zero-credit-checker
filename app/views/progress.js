// 處理中的進度（#480）：匯入的每一種、整個資料夾共用；下載也可以用（#506）。
// 有總數時顯示「第 done／total」的進度條，沒有總數時只是跑動的條。
import { html } from '../ui.js';

export function progressBlock({ text, done = 0, total = 0 }) {
  return html`<div class="note info busy-box" role="status"><span>● ${text}</span>${total
    ? html`<progress max="${total}" value="${done}" aria-label="處理進度 ${done}／${total}"></progress>`
    : html`<progress aria-label="處理中"></progress>`}</div>`;
}
