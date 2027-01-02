// 學期最終定案（#328，模擬稿「學期最終定案」）：檢核結果頁的卡片。條件與鎖定在 app/final.js。
import { html, fmtDate } from '../ui.js';
import { finalChecks, finalFacts, finalsOf, lockedFinal, canFinalize, waitOf, WAIT_UNITS } from '../final.js';
import { taiwanDate } from '../../src/report/index.js';
import { rulesOf } from '../rules.js';
import { ruleUsage } from '../ruleuse.js';
import { shortCheck } from '../finalsnap.js';

const waitText = (w) => (w.unit === 'month' ? `最後上課日起 ${w.n} 個月` : `最後上課日起 ${w.n} ${w.unit === 'school' ? '個上課日' : '天（日曆天）'}`);
const md = (d) => (d ? fmtDate(d, false) : '沒有資料');
const FIX = {
  coverage: [['匯入缺曠', '#/leave']],
  fresh: [['匯入缺曠', '#/leave'], ['改等待期', '#/settings?tab=school']],
  moves: [['到調課單', '#/moves']],
  calendar: [['到學期與行事曆', '#/calendar']],
  held: [['到待處理', '#/todo']],
  seen: [],
  slips: [['到調課單', '#/moves']],
  noclass: [['到待處理', '#/todo']],
  credits: [['到課表改學分', '#/timetable']],
  operator: [],
};
const DETAIL_SHOWN = 5;
const detailLine = (d) => html`<span class="small muted final-detail">${d}</span>`;
/** 要清的項目：先列幾筆，其餘收在「還有 N 筆」裡 */
const detailList = (list) => html`${list.slice(0, DETAIL_SHOWN).map(detailLine)}${list.length > DETAIL_SHOWN ? html`<details><summary class="small">還有 ${list.length - DETAIL_SHOWN} 筆</summary>${list.slice(DETAIL_SHOWN).map(detailLine)}</details>` : ''}`;

function freshList(facts, wait) {
  // #529：期限還沒過不列各班（重新匯出也過不了），只寫一行；過了期限仍是舊檔的班才請他重匯
  const due = facts.classes.filter((c) => !(facts.today <= c.deadline));
  const later = facts.classes.filter((c) => facts.today <= c.deadline).map((c) => c.deadline).sort().at(-1);
  return html`<h4>缺曠資料</h4>
    ${due.map((c) => {
      const stale = !c.exportedOn || c.exportedOn <= c.deadline;
      return html`<div class="final-row"><span>${stale || c.coveredTo < c.lastDay ? '●' : '✓'}</span><span>${c.name}・${c.coveredTo || c.exportedOn ? `資料到 ${md(c.coveredTo)}・匯出於 ${md(c.exportedOn)}` : '還沒有缺曠資料'}${stale ? html` <span class="pill warn">請在 ${md(c.deadline)} 之後重新匯出缺曠檔</span>` : ''}</span></div>`;
    })}
    ${later ? html`<p class="small">${md(later)} 之後才能定案。</p>` : ''}
    <p class="small muted">缺曠定案等待期：${waitText(wait)}（<a href="#/settings?tab=school">到設定改</a>）。最後一份缺曠檔要在期限之後匯出。</p>`;
}

/** 學期結束時提醒整理修正規則（#319 過期）：沒有規則就不寫 */
function rulesReminder(data) {
  const list = rulesOf(data);
  if (!list.length) return '';
  const unused = list.filter((r) => ruleUsage(data, r)?.unused).length;
  return html`<p class="small muted no-print">學期結束了，整理一下修正規則：共 ${list.length} 條${unused ? `，${unused} 條最近沒用到` : ''}。<a href="#/settings?tab=import">到「我的規則」</a></p>`;
}

export function finalCard(app, term) {
  const data = app.data;
  const locked = lockedFinal(data);
  if (locked) {
    const version = finalsOf(data).length;
    return html`<section class="card final-card" id="final" aria-label="學期最終定案">
      <div class="card-head"><h2>${term} 已最終定案</h2><span class="pill ok">✓ 正式${version > 1 ? `（第 ${version} 版）` : ''}</span></div>
      <p>${fmtDate(taiwanDate(locked.at), false)} 定案${locked.by ? `，定案人 ${locked.by}` : ''}。資料已鎖定，不能匯入或修改；下載的報表標「正式」。</p>
      ${locked.check ? html`<p class="small">定案快照檢查碼 <code>${shortCheck(locked.check)}</code>（抄在簽核紙本上；快照在「設定 → 資料與備份」的報表存證，手動存檔模式是定案時下載的那個檔）</p>` : ''}
      <div class="toolbar no-print"><label class="field">解除人姓名（必填）<input type="text" value="${app.ui.finalBy ?? data.operator ?? ''}" data-action="ui-input" data-key="finalBy" maxlength="30"></label><label class="field">解除原因（必填）<input type="text" value="${app.ui.finalReason ?? ''}" data-action="ui-input" data-key="finalReason" maxlength="60" placeholder="例如：學生補請假，假別改變"></label><button type="button" class="btn" data-action="final-unlock">解除定案</button></div>
      <p class="small muted">解除會記在人工決定紀錄。重新定案後的報表標下一版。</p>
      ${rulesReminder(data)}
    </section>`;
  }
  if (!data.semester.startDate || !data.semester.endDate) return '';
  const facts = finalFacts(data, app.rev);
  if (!facts.classes.length) return '';
  const checks = finalChecks(facts);
  const bad = checks.filter((c) => !c.ok);
  const good = checks.filter((c) => c.ok);
  const armed = app.ui.armed === 'final';
  return html`<section class="card final-card no-print" id="final" aria-label="學期最終定案">
    <div class="card-head"><h2>學期最終定案</h2>${bad.length ? html`<span class="pill warn">還差 ${bad.length} 項</span>` : html`<span class="pill ok">✓ 條件都符合</span>`}</div>
    <p class="small muted">定案前下載的報表標「暫定」。定案後資料鎖定，報表標「正式」。</p>
    ${bad.map((c) => html`<div class="final-row"><span>●</span><span>${c.label}${detailList(c.detail)}</span><span class="actions">${(FIX[c.code] ?? []).map(([label, href]) => html`<a class="btn sm" href="${href}">${label}</a>`)}</span></div>`)}
    ${good.length ? html`<div class="final-row"><span>✓</span><span class="muted">${good.map((c) => c.label).join('・')}</span></div>` : ''}
    <div class="toolbar"><label class="field">定案人（操作者姓名，必填）<input type="text" value="${data.operator ?? ''}" data-action="operator" maxlength="30"></label></div>
    <div class="actions"><button type="button" class="btn primary" data-action="final-do" ${canFinalize(checks) ? '' : 'disabled'}>${armed ? '再按一次確認定案（資料會鎖定）' : '最終定案'}</button></div>
    ${freshList(facts, waitOf(data.settings))}
    ${checks.find((c) => c.code === 'coverage')?.ok ? rulesReminder(data) : ''}
  </section>`;
}

/** 年級、班級視角（三視角清單 F）：定案是全校的動作，只寫狀態，到全校才看條件與按鈕 */
export function finalLine(app, term) {
  const data = app.data;
  const locked = lockedFinal(data);
  if (!locked && !(data.semester.startDate && data.semester.endDate)) return '';
  return html`<div class="note info no-print" id="final" role="status">● ${term} 學期最終定案：${locked ? '已定案（全校資料已鎖定）' : '尚未定案'}。<button type="button" class="btn sm" data-action="view-school">到全校查看</button></div>`;
}

/** 設定 → 學校與報表：缺曠定案等待期 */
export function finalWaitCard(app) {
  const w = waitOf(app.data.settings);
  return html`<section class="card" id="final-wait">
    <h2>缺曠定案等待期</h2>
    <div class="toolbar"><label class="field">最後上課日起<input class="w100" type="number" min="0" max="366" value="${w.n}" data-action="final-wait" data-key="n"></label>
      <label class="field">單位<select data-action="final-wait" data-key="unit">${Object.entries(WAIT_UNITS).map(([k, l]) => html`<option value="${k}" ${k === w.unit ? 'selected' : ''}>${l}</option>`)}</select></label></div>
    <p class="small muted">預設 7 個上課日（請假手續的期限）。學期最終定案要求最後一份缺曠檔在期限之後匯出；定案後若有補假使假別改變，要解除定案、重新定案。</p>
  </section>`;
}
