// 重現報表（#329，定案稿「重現報表」）：設定 → 資料與備份的清單，和比對結果的對話框。
import { html, icon } from '../ui.js';
import { findByPrint, hasEvidence } from '../proof.js';

const SHOWN = 20;
const atText = (at) => {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const printText = (r) => (r.school || r.prints.length === 1 ? (r.prints[0]?.sha256.slice(0, 16) ?? '—') : `${r.prints.length} 個班各一組`);
const fileInput = (label, action, attrs, primary = false) => html`<label class="btn${primary ? ' primary' : ''}">${icon('folder', 18)} ${label}<input type="file" class="hidden" data-action="${action}" ${attrs}></label>`;

function listBody(app, term) {
  const p = app.proofs;
  if (!p?.list) return html`<p class="small muted" role="status">${p?.error ? `✕ 讀不到報表存證：${p.error}` : '● 讀取中…'}</p>`;
  if (!p.list.length) return html`<div class="empty-state">還沒有存證。下載正式報表後會列在這裡。</div>`;
  const found = app.ui.proofQuery ? findByPrint(p.list, app.ui.proofQuery) : null;
  const rows = found?.length ? found : p.list;
  const shown = app.ui.proofAll ? rows : rows.slice(0, SHOWN);
  return html`<ul class="orig-rows">${shown.map((r) => html`<li class="orig-row">
      <span><b>${r.label}</b><br><span class="small muted">指紋 <code>${printText(r)}</code></span></span>
      <span class="small muted">${atText(r.at)} 產生${r.term && r.term !== term ? `・${r.term} 學期` : ''}</span>
      <span class="small muted">版本 ${r.version}</span>
      <span><button type="button" class="btn" data-action="proof-run" data-file="${r.file}">重現</button>${hasEvidence(r) ? html` <button type="button" class="btn fmt-word" data-action="proof-detail" data-file="${r.file}">下載詳細版（Word）</button>` : ''}</span></li>`)}</ul>
    ${rows.length > shown.length ? html`<button type="button" class="btn sm" data-action="ui-toggle" data-key="proofAll">顯示全部 ${rows.length} 筆</button>` : ''}
    <div class="actions"><span class="small muted">找不到清單上的那份？照紙本上的指紋找（至少 8 碼）：</span>
      <label class="field">資料指紋 <input id="proof-print" value="${app.ui.proofQuery ?? ''}" autocomplete="off"></label>
      <button type="button" class="btn" data-action="proof-find">找這一份</button>
      ${app.ui.proofQuery ? html`<button type="button" class="btn" data-action="proof-find-clear">列出全部</button>` : ''}</div>
    ${app.ui.proofQuery && !found?.length ? html`<div class="note warn">! 找不到這個指紋的存證。可能是改版前產生的，或在另一台電腦產生的。<div class="actions"><button type="button" class="btn" data-action="folder-change">開啟那台電腦的資料夾</button></div></div>` : ''}`;
}

export function proofCard(app, term) {
  return html`<section class="card" id="proofs">
    <h2>報表存證</h2>
    ${app.mode === 'demo' ? html`<p class="small muted">範例資料不存證。</p>` : app.mode === 'folder' ? html`
      <p class="small muted">下載正式報表時，把當時算這份報表的資料存一份到資料夾的「報表存證」，匯入過的原始檔存到「原始檔」。只存在你的電腦，不會上傳。裡面有學生資料；要清掉請直接刪這兩個子資料夾。</p>
      ${listBody(app, term)}` : html`
      <p class="small muted">這個瀏覽器不能直接存到資料夾：下載正式報表時會一併下載一個「報表存證」檔，裡面有學生資料，請和報表一起收好。要重現時選那個檔。</p>
      <div class="actions">${fileInput('選存證檔…', 'proof-file', 'accept=".json,application/json"')}</div>`}
  </section>`;
}

const sourceLine = (app, o) => {
  if (!o) return html`<p class="small muted">原始檔還沒核對。要核對就選放原始檔的資料夾。</p><div class="actions">${fileInput('選放原始檔的資料夾', 'proof-originals', 'webkitdirectory multiple')}</div>`;
  const bad = [...o.missing.map((s) => ({ ...s, why: '找不到' })), ...o.changed.map((s) => ({ ...s, why: '內容被改過' }))];
  if (!bad.length) return html`<p>原始檔：${o.ok.length ? `${o.ok.length} 個都在，雜湊相同。` : '這份資料沒有記到原始檔（手動輸入，或改版前匯入）。'}</p>`;
  return html`<div class="note warn">! 原始檔有 ${bad.length} 個對不上：${bad.map((s) => `${s.fileName}（${s.why}）`).join('、')}。存下的資料仍可重算，但無法證明它和原始檔一致。
    <div class="actions">${fileInput('選放原始檔的資料夾', 'proof-originals', 'webkitdirectory multiple')}</div></div>`;
};

export function proofDialog(app, version) {
  const o = app.ui.proof;
  if (!o) return '';
  const r = o.result;
  const same = r && !r.diffs.length && !r.failed.length;
  const title = o.busy ? '重算中' : o.error || r?.failed.length ? '無法重現' : same ? '重現一致' : `有 ${r.diffs.length} 處不同`;
  const body = o.busy ? html`<div class="note info" role="status">● 重算中…</div>`
    : o.error ? html`<div class="note danger">✕ ${o.error}</div>`
      : html`<p><b>${o.record.label}</b><br><span class="small muted">${atText(o.record.at)} 產生</span></p>
        ${o.record.version === version ? html`<p class="small muted">程式版本 ${version}（和產生時相同）。</p>` : html`<div class="note warn">! 產生時是 ${o.record.version}，現在是 ${version}。下面是用目前版本重算和當時數字的差異。</div>`}
        ${r.failed.length ? html`<div class="note danger">✕ ${r.failed.join('、')}</div>` : ''}
        ${same ? html`<p><span class="pill ok">✓ 重現一致</span> 用當時存下的資料重算，${r.fields} 個欄位全部相同。</p>` : ''}
        ${r.diffs.length ? html`<table class="t stack"><thead><tr><th scope="col">項目</th><th scope="col">報表上</th><th scope="col">重算</th></tr></thead>
          <tbody>${r.diffs.slice(0, 100).map((d) => html`<tr><td class="td-head td-full l"><b>${d.who}</b>　${d.field}</td><td data-label="報表上">${d.then}</td><td data-label="重算">${d.now}</td></tr>`)}</tbody></table>
          ${r.diffs.length > 100 ? html`<p class="small muted">只列前 100 處。</p>` : ''}
          <p class="small muted">${r.verdictChanged ? '判定有改變。' : '判定沒有改變。'}</p>` : ''}
        <p class="small">資料指紋：${r.sameFingerprint ? '相同' : '不同（目前版本整理資料的方式和當時不一樣）'}　<code>${o.record.prints[0]?.sha256.slice(0, 16) ?? '—'}</code></p>
        ${sourceLine(app, o.originals)}`;
  return html`<div class="dialog-back no-print" data-action="proof-backdrop"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="proof-title">
    <header><h2 id="proof-title" tabindex="-1">${title}</h2></header>
    <div class="body">${body}</div>
    <footer><span class="small muted">這裡只比對，不改任何資料。</span><button type="button" class="btn" data-action="proof-close">關閉</button></footer>
  </section></div>`;
}
