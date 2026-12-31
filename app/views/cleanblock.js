// 匯入預覽上方的清洗區塊（DESIGN.md §41，#318）：要勾選才套用 → 請確認 → 收合的「已自動整理」。什麼都沒有就整塊不出現。
import { html } from '../ui.js';

const GROUPS = [
  ['value', '學號、座號、班名整理（全形、引號、空白）', '格'],
  ['header', '欄名去掉空白與括號', '欄'],
  ['date', '日期去掉星期、時間與「民國」', '格'],
  ['skipped', '略過換頁重複標題與頁尾', '列'],
];

/** 幾個檔的清洗紀錄合併成一份：每種整理的處數與一兩個例子 */
function groupsOf(list) {
  return GROUPS.map(([key, label, unit]) => {
    const parts = list.map((c) => c?.[key]).filter((x) => x?.n);
    const n = parts.reduce((a, x) => a + x.n, 0);
    if (key === 'skipped') {
      const rows = parts.flatMap((x) => x.rows);
      const text = rows.every((r) => typeof r === 'number')
        ? `第 ${rows.slice(0, 8).join('、')} 列`
        : rows.slice(0, 8).join('、');
      return { label, unit, n, rows: rows.length > 8 ? `${text}等` : text };
    }
    return { label, unit, n, examples: parts.flatMap((x) => x.examples).slice(0, 2) };
  }).filter((g) => g.n);
}

/**
 * @param {object} o
 * @param {Array<{ key, checked, label, count, unit, example }>} [o.optIns] 會改到「是誰的紀錄」的整理（count 0 的不列）
 * @param {string[]} [o.warnings] 照樣收、但要看一下的事
 * @param {object[]} [o.cleaned] 解析器的清洗紀錄（一個檔一份）
 */
export function cleanBlock({ optIns = [], warnings = [], cleaned = [] }) {
  const asks = optIns.filter((x) => x.count);
  const groups = groupsOf(cleaned);
  if (!asks.length && !warnings.length && !groups.length) return '';
  const total = groups.reduce((a, g) => a + g.n, 0);
  return html`<div class="clean-block">
    ${asks.length ? html`<div class="note warn"><span class="strong">這 ${asks.length} 項會改到「是誰的紀錄」，勾選後才套用</span>
      ${asks.map((x) => html`<label class="check clean-ask"><input type="checkbox" data-action="att-clean" data-key="${x.key}" ${x.checked ? 'checked' : ''}> <span>${x.label}　${x.count} ${x.unit}<br><span class="small">${x.example}</span></span></label>`)}
      <span class="small">沒勾的列不採用，該生各科暫停判定。</span></div>` : ''}
    ${warnings.length ? html`<div class="clean-group"><span class="pill warn">! 請確認</span>${warnings.map((w) => html`<span class="small">${w}</span>`)}</div>` : ''}
    ${groups.length ? html`<details><summary>已自動整理 ${total} 處</summary>${groups.map((g) => html`<div class="clean-group"><span class="strong">${g.label}　${g.n} ${g.unit}</span>
      <span class="small muted">${g.rows ?? g.examples.map(([from, to], i) => html`${i ? '・' : ''}<code>${from}</code> → <code>${to}</code>`)}</span></div>`)}</details>` : ''}
  </div>`;
}
