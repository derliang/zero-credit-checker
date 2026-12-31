// 設定 → 計算規則：法規與校內規則版本表（#327），和報表附錄同一份資料。
import { html } from '../ui.js';
import { basisFor } from '../basis.js';

const table = (head, rows) => html`<div class="scroll"><table class="t"><thead><tr>${head.map((h, i) => html`<th class="${i ? 'l' : ''}">${h}</th>`)}</tr></thead>
  <tbody>${rows.map((r) => html`<tr>${r.map((c, i) => html`<td class="${i ? 'l' : ''}">${c}</td>`)}</tr>`)}</tbody></table></div>`;

export function rulebookCard(app) {
  const b = basisFor(app.data, null);
  return html`<section class="card" id="rulebook">
    <h2>判定依據版本表</h2>
    <p class="small muted">${b.version}。同一張表會附在報表最後一頁。${b.final ? `${b.final}。` : ''}</p>
    <h3>法規</h3>
    <p class="small muted">${b.lawName}</p>
    ${table(['條文', '本程式的用法'], b.law)}
    <h3>校內規則與本工具預設</h3>
    ${table(['依據', '規則'], b.own)}
  </section>`;
}
