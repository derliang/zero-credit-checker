// 套用後的提醒與「復原這次匯入／登記…」（按鈕寫清楚復原什麼，第三批回饋規則 14、免學習方案 6）。之後資料又改過就收起，避免把後來的修改一起蓋掉。
import { html } from '../ui.js';

export function undoBar(app) {
  const u = app.ui.undo;
  if (!u || u.rev !== app.rev) return '';
  // 放在「位置」列右邊，不另占一列（Issue 478 方案 C）；要注意的細節留在這裡，浮動提示只寫一句話
  const notes = u.notes ?? [];
  const note = (n) => {
    const text = `${n.tone === 'warn' ? '! ' : ''}${n.text}`;
    const cls = `pill ${n.tone === 'warn' ? 'warn' : 'info'} undo-note`;
    return n.href ? html`<a class="${cls}" href="${n.href}">${text}・${n.link ?? '去看'} ›</a>` : html`<span class="${cls}">${text}</span>`;
  };
  return html`<div class="undo-inline no-print" role="status"><span class="small">✓ ${u.label}</span>
    ${notes.map(note)}
    <button type="button" class="btn sm" data-action="apply-undo">${u.undoText ?? '復原這次修改'}</button>
    <button type="button" class="btn ghost sm" data-action="apply-undo-close" aria-label="知道了，收起這個提醒" title="知道了">✕</button></div>`;
}
