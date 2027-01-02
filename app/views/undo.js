// 套用後的摘要與「復原這次匯入／登記…」（按鈕寫清楚復原什麼，第三批回饋規則 14、免學習方案 6）。之後資料又改過就收起，避免把後來的修改一起蓋掉。
import { html } from '../ui.js';

export function undoBar(app) {
  const u = app.ui.undo;
  if (!u || u.rev !== app.rev) return '';
  // 要注意的細節留在這一列（設計稿第二份第 28 項）：浮動提示只寫一句話
  const notes = u.notes ?? [];
  const warn = notes.some((n) => n.tone === 'warn');
  return html`<div class="undo-bar no-print"><div class="note ${warn ? 'warn' : 'info'}" role="status"><span>✓ ${u.label}</span>
    ${notes.map((n) => html`<span>${n.tone === 'warn' ? '! ' : ''}${n.text}${n.href ? html` <a class="fix-link" href="${n.href}">${n.link ?? '去看'} ›</a>` : ''}</span>`)}
    <button type="button" class="btn sm" data-action="apply-undo">${u.undoText ?? '復原這次修改'}</button>
    <button type="button" class="btn ghost sm" data-action="apply-undo-close">知道了</button></div></div>`;
}
