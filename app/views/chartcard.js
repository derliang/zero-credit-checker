// 圖表卡（DESIGN.md §53.3），全站共用：標題列（收合）→ 分頁籤（左右方向鍵可換）→ 圖（可切「看表格」）→「重點：」一句結論。
// 每張卡給自己的 id；收合、選中分頁、看表格記在 app.ui 的 `${id}Fold`、`${id}Tab`、`${id}Table`，
// 按鈕走 main.js 既有的通用動作（ui、ui-toggle），新頁面用它不必改 main.js。id 不要用 roll 開頭（週課表補登的鍵）。
import { html, raw } from '../ui.js';

/**
 * @param {object} o
 * @param {string} o.id    這張卡的代號（同一頁不可重複）
 * @param {object} o.ui    app.ui
 * @param {string} o.title
 * @param {{ key: string, label: string, body: any, table?: any, point: string }[]} o.tabs
 *   table＝圖的表格版（圖本身就是表格的不用給）；只有一個分頁時不畫分頁籤
 * @param {string} [o.initial] 使用者還沒選分頁時開哪一個（沒給＝第一個）
 */
export function chartCard({ id, ui, title, tabs, initial }) {
  const tab = tabs.find((t) => t.key === ui[`${id}Tab`]) ?? tabs.find((t) => t.key === initial) ?? tabs[0];
  const many = tabs.length > 1;
  const folded = !!ui[`${id}Fold`];
  const asTable = !!tab.table && ui[`${id}Table`] === tab.key;
  const tabId = (key) => `chart-${id}-tab-${key}`;
  const panelId = `chart-${id}-panel`;
  return html`<section class="card chart-card" aria-label="${title}">
    <div class="card-head"><h2>${title}</h2><button type="button" class="btn sm ghost no-print" data-action="ui-toggle" data-key="${id}Fold" aria-expanded="${!folded}">${folded ? '展開 ▾' : '收合 ▴'}</button></div>
    ${folded ? '' : html`${many || tab.table ? html`<div class="chart-tabs no-print">
      ${many ? html`<div class="seg" role="tablist" aria-label="${title}的圖">${tabs.map((t) => html`<button type="button" role="tab" id="${tabId(t.key)}" aria-selected="${t === tab}" tabindex="${t === tab ? '0' : '-1'}" aria-controls="${panelId}" data-action="ui" data-key="${id}Tab" data-value="${t.key}">${t.label}</button>`)}</div>` : html`<span></span>`}
      ${tab.table ? html`<button type="button" class="btn sm ghost" data-action="ui" data-key="${id}Table" data-value="${asTable ? '' : tab.key}" aria-pressed="${asTable}">${asTable ? '看圖' : '看表格'}</button>` : ''}</div>` : ''}
    <h3 class="print-only">${tab.label}</h3>
    <div id="${panelId}" class="chart-body" ${many ? raw(`role="tabpanel" aria-labelledby="${tabId(tab.key)}"`) : ''}>${asTable ? tab.table : tab.body}</div>
    <p class="chart-point"><b>重點：</b>${tab.point}</p>`}
  </section>`;
}

/** 量的色階 0～5：0＝沒有，其餘依占最大值的比例分五級（樣式 heat1～heat5） */
export const heatLevel = (n, max) => (n > 0 && max > 0 ? Math.min(5, Math.max(1, Math.ceil((n / max) * 5))) : 0);
/** 色階表格的一格。格內要寫數字或符號，不能只靠深淺 */
export const heatCell = (level, text, label = '') => html`<td class="heat${level}" ${label ? raw(`title="${label}"`) : ''}>${text}</td>`;
