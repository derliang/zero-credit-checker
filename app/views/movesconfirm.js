// 「本學期的調課單都已匯入」：影響判定前提的確認，是單獨、明確、可撤銷的動作（第三批回饋第 28 項、規則 15）。
// 不藏在下載按鈕的第二次點擊裡；確認框列出依據，記下確認時間，同一處可以撤銷。
import { html, fmtDate } from '../ui.js';
import { movesConfirmed } from '../model.js';
import { issuedDateOf } from '../../src/schedule.js';

/** 依據：匯入的調課單張數、調課筆數、最後一張發單日（手動新增的另計） */
export function movesFacts(data) {
  const all = Object.values(data.school?.classes ?? {}).flatMap((c) => c.moves ?? []);
  const imported = all.filter((m) => m.sheetId !== '人工');
  const latest = imported.map((m) => issuedDateOf(m)).filter(Boolean).sort().at(-1) ?? '';
  return { sheets: new Set(imported.map((m) => m.sheetId ?? m.id)).size, moves: imported.length, manual: all.length - imported.length, latest };
}

const atText = (at) => {
  const [d, t] = String(at ?? '').split(' ');
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${fmtDate(d)}${t ? ` ${t}` : ''}` : '';
};
const factsText = (f) => (f.moves ? `匯入 ${f.sheets} 張調課單、${f.moves} 筆調課${f.latest ? `，最後一張 ${fmtDate(f.latest)} 發出` : '（沒有發單日資料）'}` : '還沒有匯入任何調課單') + (f.manual ? `；另有手動新增 ${f.manual} 筆` : '');

/** 已確認的那一句（狀態列尾端與提示共用） */
export function movesConfirmedText(data) {
  const at = atText(data.settings.movesConfirmed?.at);
  return `✓ 本學期調課單都已匯入${at ? `（${at} 確認）` : ''}`;
}

/** 狀態列：已確認（附時間、撤銷）或還沒確認（開確認框） */
export function movesStatus(data) {
  if (movesConfirmed(data)) {
    const at = atText(data.settings.movesConfirmed.at);
    return html`<div class="note ok moves-status">✓ 已確認本學期的調課單都已匯入${at ? `（${at} 確認）` : ''}。<button type="button" class="btn sm ghost no-print" data-action="moves-revoke">撤銷確認</button></div>`;
  }
  // 還沒確認不算待處理（2026-12-29 第五批第 3 項）：灰字，不用警示色
  return html`<p class="small muted moves-status no-print">調課單是否都匯入了，下載報告時會再問一次。<button type="button" class="btn sm" data-action="moves-confirm">確認都匯入了…</button></p>`;
}

export function movesAskDialog(app) {
  const ask = app.ui.movesAsk;
  if (!ask) return '';
  const f = movesFacts(app.data);
  return html`<div class="dialog-back no-print"><section class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="moves-ask-title">
    <header><h2 id="moves-ask-title" tabindex="-1">本學期的調課單都匯入了嗎？</h2></header>
    <div class="body">
      <p>目前的依據：<b>${factsText(f)}</b>。</p>
      <p>判定與缺課明細表是照這些調課算的。如果還有調課單沒匯入，請先取消，到「調課單」匯入。</p>
      <p class="small muted">確認後會記下時間；之後匯入新的調課單或缺曠檔會再問一次，也可以隨時撤銷。</p>
    </div>
    <footer><button type="button" class="btn" data-action="moves-ask-no">取消</button>
      <a class="btn" href="#/moves" data-action="moves-ask-no">到調課單</a>
      <button type="button" class="btn primary" data-action="moves-ask-yes">確認都匯入了${ask.action ? '，並下載' : ''}</button></footer>
  </section></div>`;
}
