// 清單的批次勾選（#302、DESIGN.md §36.7）：每列一個勾選方塊，清單上方一顆全選，勾了才出現動作按鈕。
// 勾選記在 app.ui.sel = { 清單名: [鍵] }，換頁就清掉。鍵不可含逗號。
import { html, raw } from './ui.js';
import { pickToggle } from './pickall.js';

/** 這份清單裡目前勾了哪些（只算還在畫面清單 keys 裡的） */
export const selected = (app, list, keys) => {
  const s = new Set(app.ui.sel?.[list] ?? []);
  return keys.filter((k) => s.has(k));
};

export const pickRowBox = (app, list, key, label) => html`<input type="checkbox" class="row-pick no-print" data-action="sel-box" data-list="${list}" data-key="${key}" ${app.ui.sel?.[list]?.includes(key) ? raw('checked') : ''} aria-label="選取 ${label}">`;

/**
 * @param {Array<{action: string, label: (n: number) => string, primary?: boolean, del?: boolean, keys?: string[]}>} actions
 *   keys＝這個動作能處理哪幾筆（預設全部）；勾選的裡面沒有就不出現
 */
export function batchBar(app, list, keys, actions) {
  if (keys.length < 2) return '';
  const on = selected(app, list, keys);
  const all = keys.join(',');
  return html`<div class="batch-bar no-print ${on.length ? '' : 'idle'}" role="toolbar" aria-label="批次處理">
    ${pickToggle('sel-all', on.length, keys.length, { unit: '筆', data: { list, keys: all } })}
    ${on.length ? html`${actions.map((a) => {
      const hit = a.keys ? on.filter((k) => a.keys.includes(k)) : on;
      return hit.length ? html`<button type="button" class="btn sm ${a.primary ? 'primary' : ''} ${a.del ? 'row-del' : ''}" data-action="${a.action}" data-list="${list}" data-keys="${hit.join(',')}">${a.label(hit.length)}</button>` : '';
    })}<button type="button" class="btn sm ghost" data-action="sel-clear" data-list="${list}">清除選取</button>` : ''}</div>`;
}

/** 勾選一個方塊；range＝按著 Shift，從上一個勾的到這個（照 order 的順序）一起設成同樣狀態 */
export function toggleSel(sel, list, key, checked, { last = '', order = [] } = {}) {
  const next = new Set(sel?.[list] ?? []);
  const a = order.indexOf(last), b = order.indexOf(key);
  const keys = a >= 0 && b >= 0 ? order.slice(Math.min(a, b), Math.max(a, b) + 1) : [key];
  for (const k of keys) if (checked) next.add(k); else next.delete(k);
  return { ...sel, [list]: [...next] };
}
