// 圖表卡（DESIGN.md §36.3）：標題列（收合）→ 分頁籤 → 圖（可切「看表格」）→「重點：」一句結論。
import { html, raw } from '../ui.js';

/**
 * @param {object} o
 * @param {string} o.title
 * @param {{ key: string, label: string, body: any, table?: any, point: string }[]} o.tabs
 *   table＝圖的表格版（圖本身就是表格的不用給）
 * @param {string} [o.active] 選中的分頁 key
 * @param {boolean} [o.folded]
 * @param {boolean} [o.asTable]
 */
export function chartCard({ title, tabs, active, folded = false, asTable = false }) {
  const tab = tabs.find((t) => t.key === active) ?? tabs[0];
  return html`<section class="card chart-card" aria-label="${title}">
    <div class="card-head"><h2>${title}</h2><button type="button" class="btn sm ghost no-print" data-action="ui-toggle" data-key="homeFold" aria-expanded="${!folded}">${folded ? '展開 ▾' : '收合 ▴'}</button></div>
    ${folded ? '' : html`<div class="chart-tabs no-print">
      <div class="seg" role="tablist" aria-label="${title}的圖">${tabs.map((t) => html`<button type="button" role="tab" id="chart-tab-${t.key}" aria-selected="${t === tab}" tabindex="${t === tab ? '0' : '-1'}" aria-controls="chart-panel" data-action="home-tab" data-v="${t.key}">${t.label}</button>`)}</div>
      ${tab.table ? html`<button type="button" class="btn sm ghost" data-action="ui-toggle" data-key="homeTable" aria-pressed="${!!asTable}">${asTable ? '看圖' : '看表格'}</button>` : ''}</div>
    <div id="chart-panel" class="chart-body" role="tabpanel" aria-labelledby="chart-tab-${tab.key}">${asTable && tab.table ? tab.table : tab.body}</div>
    <p class="chart-point"><b>重點：</b>${tab.point}</p>`}
  </section>`;
}

/** 量的色階格子（1～5 用 heat1～heat5，0 不上色） */
export const heatCell = (level, text, label = '') => html`<td class="heat${level}" ${label ? raw(`title="${label}"`) : ''}>${text}</td>`;
