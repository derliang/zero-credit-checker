// 網頁列印的頁首（DESIGN.md §53.6）：學校與學期、列印時間、資料到哪天；投影模式開著時寫「姓名已隱藏」。只在列印時出現。
import { html, raw, fmtDate } from './ui.js';
import { projectionOn } from './projection.js';

const two = (n) => String(n).padStart(2, '0');
export const printTime = (now = new Date()) => `${now.getMonth() + 1}/${now.getDate()}（${'日一二三四五六'[now.getDay()]}）${two(now.getHours())}:${two(now.getMinutes())}`;

/** term=false：頁面副標已經寫了學期的（檢核結果），這裡只補學校名稱 */
export function printHead(data, through, { term = true } = {}) {
  const title = [data.settings?.schoolName, term ? data.semester?.label : ''].filter(Boolean).join(' ');
  return html`<div class="print-only print-head">${title ? html`<p>${title}</p>` : ''}<p>列印 ${raw(`<span class="print-time">${printTime()}</span>`)}　資料到 ${through ? fmtDate(through) : '（沒有缺曠資料）'}${projectionOn() ? '　投影模式：姓名已隱藏' : ''}</p></div>`;
}

/** 按下列印的當下才填時間（頁面可能開了很久） */
export function stampPrintTime(root, now = new Date()) {
  for (const el of root.querySelectorAll('.print-time')) el.textContent = printTime(now);
}
