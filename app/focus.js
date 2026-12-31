// 重畫前後的焦點與對話框（#324）
import { saveFocus, findFocus, initialFocusIn } from './ui.js';
import { root } from './state.js';

export function setClicked(el) { lastClicked = el; }

/** 重繪前記下焦點的穩定鍵（id，或 data-action 等 data-* 屬性），重繪後找回同一個元件 */
export function captureFocus() {
  const active = document.activeElement;
  const focused = active && active !== document.body && root.contains(active) ? active : null;
  return {
    saved: saveFocus(root, focused),
    caret: focused && typeof focused.selectionStart === 'number' ? [focused.selectionStart, focused.selectionEnd] : null,
    opener: saveFocus(root, focused ?? (lastClicked?.isConnected ? lastClicked : null)),
  };
}

export function restoreFocus({ saved, caret, opener }) {
  const restored = findFocus(root, saved);
  let el = restored;
  // 對話框（aria-modal）：打開時聚焦第一個欄位或標題，關閉後回到打開它的按鈕
  const dlgNow = modalDialog();
  const nowKey = dlgNow ? dialogKeyOf(dlgNow) : null;
  if (nowKey && nowKey !== dialogFocus.key) {
    dialogFocus = { key: nowKey, opener: dialogFocus.key ? dialogFocus.opener : opener };
    if (!el || !dlgNow.contains(el)) el = initialFocusIn(dlgNow);
  } else if (!nowKey && dialogFocus.key) {
    el = findFocus(root, dialogFocus.opener) ?? el;
    dialogFocus = { key: null, opener: null };
  }
  if (el && el !== document.activeElement) el.focus({ preventScroll: true });
  if (el && caret && el === restored) try { el.setSelectionRange(caret[0], caret[1]); } catch { /* 日期欄等不支援選取範圍 */ }
}

/** 目前開著的對話框（aria-modal） */
let dialogFocus = { key: null, opener: null };

let lastClicked = null;   // Safari 點按鈕不會給焦點：記下最後點的元件，當作對話框的開啟者

export const modalDialog = () => [...root.querySelectorAll('[role=dialog][aria-modal="true"]')].at(-1) ?? null;

const dialogKeyOf = (dlg) => dlg.getAttribute('aria-labelledby') || dlg.getAttribute('aria-label') || 'dialog';
