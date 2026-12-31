// 使用前同意（使用者 2026-12-31）：自行承擔風險、同意版權聲明後才能開始用。
// 只記在這個瀏覽器；聲明條文一改，指紋就變，要重新同意。
import { html } from './ui.js';
import { COPYRIGHT_HREF, copyrightText } from './copyright.js';

export const CONSENT_KEY = 'zcc-consent';

/** 條文指紋（FNV-1a）：不用人記得改版號 */
export function termsStamp(text = copyrightText()) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16);
}

/** 瀏覽器不給寫入（隱私模式等）時，這個分頁內仍記得 */
let accepted = false;

export function hasConsent(storage = globalThis.localStorage) {
  if (accepted) return true;
  try { return storage.getItem(CONSENT_KEY) === termsStamp(); } catch { return false; }
}

export function saveConsent(storage = globalThis.localStorage) {
  accepted = true;
  try { storage.setItem(CONSENT_KEY, termsStamp()); } catch { /* 下次開啟再問一次 */ }
}

/** 沒有「取消」：不同意就不能用，只能去看版權聲明 */
export function consentDialog() {
  return html`<div class="dialog-back no-print">
    <section class="dialog consent" role="dialog" aria-modal="true" aria-labelledby="consent-title">
      <header><h2 id="consent-title" tabindex="-1">使用前請先同意</h2></header>
      <div class="body">
        <p>請先閱讀<a href="${COPYRIGHT_HREF}">版權聲明</a>。不同意請不要使用。</p>
        <label class="consent-check"><input type="checkbox" id="consent-check">
          <span>我已閱讀版權聲明，同意自行承擔使用本程式的一切風險，並自行核對檢核結果；不修改原始碼，不作為商業用途。</span></label>
        <p class="small muted">同意紀錄只存在這個瀏覽器；聲明修訂後會再問一次。</p>
      </div>
      <footer><button type="button" class="btn primary" id="consent-ok" data-action="consent-accept" disabled>同意並開始使用</button></footer>
    </section></div>`;
}
