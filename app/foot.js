// 全站固定頁尾（使用者 2026-12-30）：版本與版本日期、版權聲明、回報連結。列印不印。
import { html } from './ui.js';
import { COPYRIGHT_HREF } from './copyright.js';
import { VERSION, RELEASE_DATE } from '../src/version.js';

export const ISSUES_URL = 'https://github.com/derliang/zero-credit-checker/issues';

export function appFoot() {
  return html`<footer class="app-foot small muted no-print">
    <p>0 學分檢核小幫手　版本 ${VERSION}（${RELEASE_DATE}）</p>
    <p>本程式是替聖功女中量身打造的工具。歡迎非商業用途自由使用，不得修改原始碼或作為商業用途。<a href="${COPYRIGHT_HREF}">版權聲明</a></p>
    <p>如有任何建議與功能需求，歡迎<a href="${ISSUES_URL}" target="_blank" rel="noopener noreferrer">提交 Issue</a>（公開頁面，請勿附上學生資料）。</p>
  </footer>`;
}
