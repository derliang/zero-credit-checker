// 全選／全不選的方塊（#324；全站原則見 app/pickall.js）
import { pickState, pickCountText } from './pickall.js';
import { root } from './state.js';

export const pickBoxesOf = (group, only = '') => [...root.querySelectorAll(`[data-pick="${CSS.escape(group)}"] input[type="checkbox"]${only}:not([data-pick-skip])`)]
  .map((el) => ({ el, checked: el.checked, disabled: el.disabled, hidden: !!el.closest('[hidden]') || (el.getClientRects().length === 0 && !el.closest('details:not([open])')) }));

/** 重畫後：每個全選按鈕依畫面上那組方塊寫字（全選／全不選）、半選狀態、已選幾項；不到兩項就不出現 */
export function syncPickAll() {
  for (const btn of root.querySelectorAll('[data-action="pick-group"]')) {
    const st = pickState(pickBoxesOf(btn.dataset.group, btn.dataset.only));
    const unit = btn.dataset.unit || '項';
    const wrap = btn.closest('.pick-all-wrap');
    if (wrap) wrap.hidden = !st.show;
    btn.textContent = st.label;
    btn.setAttribute('aria-pressed', st.pressed);
    btn.setAttribute('aria-label', `${st.label}${btn.dataset.what ? `（${btn.dataset.what}）` : ''}，${pickCountText(st, unit)}`);
    const n = wrap?.querySelector('.pick-count');
    if (n) n.textContent = pickCountText(st, unit);
  }
}
