// 位置列（DESIGN.md §38，#298）：麵包屑表示階層（app/crumbs.js），「‹ 返回」表示剛才那頁（這裡的足跡）。
// 從 A 頁點連結到 B 頁，B 頁的返回鈕回到 A 頁，捲動位置也還原。
// 從步驟條、品牌、步驟選單、上一步／下一步列、頂端「設定」進來（data-nav="root"）：足跡重新開始。
// 點麵包屑往上層（data-nav="up"）：回到足跡裡的那一頁；足跡裡沒有就清掉，返回鈕不指向下層。
// 學生頁「上一位／下一位」（data-nav="same"）與只改網址參數：不算換頁，不加一層。
import { html, raw } from './ui.js';

export const TRAIL_MAX = 10;

/** 路由本身（不含 ?參數）：#/student/s1?tab=leave → #/student/s1 */
export const routeKey = (hash = '') => (hash.split('?')[0] || '#/overview');

/**
 * 換頁後的足跡。純函式，方便測試。
 * @param {{hash:string,label:string,y:number}[]} trail 目前足跡（最後一個是上一頁）
 * @param {{ from?: {hash:string,label:string,y:number}|null, to: string, kind?: 'root'|'same'|'up'|'' }} move
 * @returns {{ trail: {hash:string,label:string,y:number}[], restoreY: number|null }}
 */
export function nextTrail(trail = [], { from = null, to, kind = '' }) {
  if (kind === 'root') return { trail: [], restoreY: null };
  const toKey = routeKey(to);
  if (!from || kind === 'same' || routeKey(from.hash) === toKey) return { trail, restoreY: null };
  // 回到足跡裡的某一頁（按「‹ 回」或瀏覽器返回）：那一頁之後的都拿掉，捲回原位置
  const i = trail.findLastIndex((x) => routeKey(x.hash) === toKey);
  if (i >= 0) return { trail: trail.slice(0, i), restoreY: trail[i].y ?? 0 };
  if (kind === 'up') return { trail: [], restoreY: null };
  return { trail: [...trail, { hash: from.hash, label: from.label, y: from.y ?? 0 }].slice(-TRAIL_MAX), restoreY: null };
}

/**
 * 位置列：左邊「‹ 返回」（上一頁正好是麵包屑上一層時不出現），右邊麵包屑。
 * @param {{hash:string,label:string}|null} back 足跡最後一頁
 * @param {{label:string,href?:string,action?:string}[]} crumbs 最後一層是本頁
 * @param {boolean} open 手機上是否展開完整路徑
 */
export function locBar(back, crumbs, open = false) {
  const parent = crumbs.at(-2);
  const showBack = back && !(parent?.href && routeKey(parent.href) === routeKey(back.hash));
  const item = (c, i) => {
    const last = i === crumbs.length - 1;
    const sep = i ? html`<span class="sep" aria-hidden="true">›</span>` : '';
    const body = last || !c.href ? html`<b ${raw(last ? 'aria-current="page"' : '')}>${c.label}</b>`
      : html`<a href="${c.href}" data-nav="up" ${c.action ? raw(`data-action="${c.action}"`) : ''}>${c.label}</a>`;
    return html`<li class="${last ? 'now' : i === crumbs.length - 2 ? 'up' : 'mid'}">${sep}${body}</li>`;
  };
  return html`<nav class="crumbs loc no-print${open ? ' open' : ''}" aria-label="位置">${showBack ? html`<a class="btn sm loc-back" href="${back.hash}" data-nav="back" title="回到：${back.label}">‹ 返回</a>` : ''}<ol>${crumbs.map(item)}</ol>${crumbs.length > 2 ? html`<button type="button" class="btn sm ghost loc-more" data-action="ui-toggle" data-key="crumbOpen" aria-expanded="${!!open}" aria-label="${open ? '收合' : '展開'}完整路徑">…</button>` : ''}</nav>`;
}

/**
 * 桌機路徑一行放不下時，中間層收成「…」（第一層、上一層、本頁照顯示；手機另有 CSS 版型）。
 * 畫完與視窗改變寬度時呼叫；使用者按「…」展開時不收。
 */
export function fitCrumbs(root) {
  const nav = root?.querySelector('.crumbs.loc');
  if (!nav) return;
  nav.classList.remove('tight');
  const items = nav.querySelectorAll('li');
  if (nav.classList.contains('open') || items.length < 4) return;
  if (items[items.length - 1].offsetTop > items[0].offsetTop) nav.classList.add('tight');
}
