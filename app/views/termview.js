// 第 21 項：頁首學期選單、開新學期提示、舊學期唯讀提示、開始新學期精靈（學期切換-設計稿.html）
import { html, fmtDate } from '../ui.js';
import { longName, termKey, parseTermKey, carryPlan } from '../terms.js';
import { termName } from '../../src/fixed-events.js';

const wdDate = (iso) => fmtDate(iso, true);
const noWdDate = (iso) => fmtDate(iso, false);

/**
 * 頁首「學期 115-2 ▾」：和「目前查看」並排。點開列出所有學期檔，最下面「＋ 開始新學期…」。
 * t＝{ cur, keys（新的在前）, open, where（folder|demo|manual） }
 */
export function termMenu(t) {
  const newest = t.keys[0] ?? t.cur;
  const foot = t.where === 'folder' ? '學期檔都放在目前選的資料夾裡'
    : t.where === 'demo' ? '範例模式：學期只在這個分頁裡，不會存檔'
      : '手動存檔：下載的檔名會帶學期';
  return html`<span class="term-wrap">
    <button type="button" class="term-btn" data-action="term-menu" aria-haspopup="menu" aria-expanded="${!!t.open}" title="切換學期、開始新學期"><span class="lbl">學期</span> <span class="term-key">${t.cur}</span> <span aria-hidden="true">▾</span></button>
    ${t.open ? html`<div class="scope-pop term-pop" role="menu" aria-label="學期">
      ${t.keys.map((k) => html`<button type="button" role="menuitemradio" aria-checked="${k === t.cur}" class="term-item ${k === t.cur ? 'on' : ''}" data-action="term-open" data-key="${k}"><span class="${k === t.cur ? 'strong' : ''}">${longName(k)}</span><span class="small muted">${k === newest ? '目前' : '唯讀・已結束'}</span></button>`)}
      <hr>
      <button type="button" role="menuitem" class="term-item" data-action="term-new">＋ 開始新學期…</button>
      <p class="small muted">${foot}</p>
    </div>` : ''}
  </span>`;
}

/** 手機的步驟選單（頁首放不下學期選單）：直接列學期，點了就切換 */
export function termSheetRows(t) {
  const newest = t.keys[0] ?? t.cur;
  return html`<div class="lbl">學期</div>
    <div class="sheet-terms">${t.keys.map((k) => html`<button type="button" class="term-item ${k === t.cur ? 'on' : ''}" aria-current="${k === t.cur}" data-action="term-open" data-key="${k}"><span class="${k === t.cur ? 'strong' : ''}">${longName(k)}</span><span class="small muted">${k === newest ? '目前' : '唯讀・已結束'}</span></button>`)}
      <button type="button" class="term-item" data-action="term-new">＋ 開始新學期…</button></div>`;
}

/** 開新學期提示（只在起始頁、檢核結果頁）：p＝termPrompt 的結果 */
export function termPromptBar(p, cur) {
  if (!p) return '';
  const next = parseTermKey(p.next);
  const when = next.term === 2 ? `已在 ${noWdDate(p.startDate)} 開學` : `已在 ${noWdDate(p.startDate)} 開學滿一個月`;
  return html`<div class="banner note warn term-prompt no-print" role="status">
    <span class="tp-text"><span class="strong">! ${p.next} ${when}。</span> <span>要開始 ${termName(next)}嗎？${cur} 的資料會原封不動保留。</span></span>
    <span class="tp-act"><button class="btn sm primary" data-action="term-new">開始新學期…</button><button class="btn sm" data-action="term-later">之後再說</button></span>
  </div>`;
}

/** 舊學期唯讀（或這次解除唯讀）的提示列 */
export function readOnlyBar({ cur, newest, readOnly, unlocked, otherTab = false, final = false }) {
  if (otherTab) return html`<div class="banner note ro-bar no-print" role="status">
    <span><span class="strong">● 另一個分頁正在編輯，這裡只能看</span>　那邊存檔後，這裡會跟著更新。</span>
    <button class="btn sm" data-action="tab-takeover">改由這裡編輯</button>
  </div>`;
  if (final) return html`<div class="banner note ro-bar no-print" role="status">
    <span><span class="strong">● ${cur} 已最終定案（唯讀）</span>　資料已鎖定。要修改請先解除定案。</span>
    <a class="btn sm" href="#/overview">到檢核結果</a>
  </div>`;
  if (!readOnly && !unlocked) return '';
  return html`<div class="banner note ro-bar no-print" role="status">
    <span>${readOnly
      ? html`<span class="strong">● 正在看 ${cur}（唯讀）</span>　這學期已結束，資料不能修改，只能查詢、下載報告。`
      : html`<span class="strong">● ${cur} 已解除唯讀</span>　這次可以修改；重新打開後又會唯讀。`}</span>
    <button class="btn sm" data-action="term-open" data-key="${newest}">回到 ${newest}</button>
  </div>`;
}

/** 設定頁「資料與備份」：舊學期的解除唯讀（按下後確認兩次）。armed＝0／1／2 */
export function unlockCard({ cur, readOnly, unlocked, armed }) {
  if (!readOnly && !unlocked) return '';
  return html`<section class="card" id="term-unlock">
    <h2>舊學期唯讀</h2>
    ${readOnly
      ? html`<p>${cur} 已經開了新學期，資料不能修改。真的要改（例如補登漏掉的缺曠），先解除唯讀；改完的報告和之前下載的可能不同。</p>
        <div><button class="btn ${armed ? 'danger' : ''}" data-action="term-unlock">${armed === 2 ? '最後一次確認：解除唯讀' : armed ? '確認解除唯讀（還要再確認一次）' : '解除唯讀…'}</button>${armed ? html` <button class="btn" data-action="term-unlock-cancel">取消</button>` : ''}</div>
        ${armed ? html`<p class="small muted" role="status">${armed === 2 ? '再按一次就解除唯讀。' : '要確認兩次才會解除。'}</p>` : ''}`
      : html`<p>${cur} 這次已解除唯讀，可以修改。重新打開後又會唯讀。</p>`}
  </section>`;
}

/**
 * 開始新學期精靈。w＝{ step, year, term, roster }，ctx＝{ base（帶過去的那份資料）, from（115-1）, keys, where }
 * 第 1 步選學期；第 2 步看帶過去／清空，只有名冊可以勾。
 */
export function termWizard(w, ctx) {
  if (!w) return '';
  const to = { year: Number(w.year), term: Number(w.term) };
  const key = Number.isInteger(to.year) && to.year > 0 ? termKey(to) : '';
  const newest = ctx.keys[0] ?? ctx.from;
  const nn = (k) => { const t = parseTermKey(k); return t ? t.year * 10 + t.term : 0; };
  const err = !key ? '請填學年度'
    : ctx.keys.includes(key) ? `已經有 ${key} 的學期檔，到頁首學期選單切過去就好`
      : nn(key) <= nn(newest) ? `只能開比 ${newest} 新的學期`
        : '';
  const plan = key ? carryPlan(ctx.base, to, { roster: w.roster ?? undefined }) : null;
  const sug = ctx.suggest;
  const hint = sug && termKey(sug.to) === key
    ? (sug.passed ? `依今天的日期判斷：已過 ${key} 開學日，所以預先選好。` : `預先選好下一個學期；${key} 依規定 ${noWdDate(sug.startDate)} 開學。`)
    : '';
  const pill = (n, label) => html`<span class="tw-pill ${w.step >= n ? 'on' : ''}" aria-current="${w.step === n ? 'step' : 'false'}">${n} ${label}</span>`;
  const top = html`<div class="tw-pick">
      <label class="field"><span>學年度</span><input type="number" inputmode="numeric" min="100" max="200" value="${w.year}" data-action="tw-year" aria-label="學年度"></label>
      <label class="field"><span>學期</span><select data-action="tw-term" aria-label="學期"><option value="1" ${String(w.term) === '1' ? 'selected' : ''}>第一學期</option><option value="2" ${String(w.term) === '2' ? 'selected' : ''}>第二學期</option></select></label>
      <span class="small muted tw-hint">${err ? html`<span class="danger-text">${err}</span>` : hint}</span>
    </div>
    ${plan && !err ? html`<p class="note tw-note">● 這次是 <span class="strong">${plan.same ? '同一學年換下學期' : '換新學年'}</span>，${plan.same ? '名冊預設帶過去。換新學年時，名冊預設不帶。' : `名冊預設不帶：班級會重編，請匯入 ${to.year} 學年度名冊。`}</p>` : ''}`;
  const where = ctx.where === 'folder' ? html`會在目前的資料夾新增 <span class="strong">${plan?.file}</span>；${ctx.from} 的檔案不動。`
    : ctx.where === 'demo' ? html`範例模式：只在這個分頁建立 ${key}，不會存檔；${ctx.from} 的資料不動。`
      : html`建立後請按頁首「下載存檔」，檔名是 <span class="strong">${plan?.file}</span>；${ctx.from} 的存檔不動。`;
  const table = plan && !err ? html`<table class="t tw-table">
      <thead><tr><th scope="col">項目</th><th scope="col">這次的做法</th><th scope="col">說明</th></tr></thead>
      <tbody>
        <tr><td>計算設定、校名、簽核人、缺曠代碼對照</td><td class="tw-how keep">帶過去</td><td class="small">照 ${ctx.from} 的設定</td></tr>
        <tr><td>固定行事表</td><td class="tw-how keep">換成${to.term === 2 ? '下' : '上'}學期那組</td><td class="small">你刪掉或新增的項目也一起套用</td></tr>
        <tr><td>開學日、休業式、國定假日</td><td class="tw-how keep">依規定推算</td><td class="small">開學日 ${wdDate(plan.startDate)}、休業式 ${wdDate(plan.endDate)}；匯入行事曆後換成行事曆的日期</td></tr>
        <tr><td>學生名冊</td><td class="tw-how"><label class="tw-check"><input type="checkbox" data-action="tw-roster" ${plan.roster ? 'checked' : ''}> 帶過去</label></td><td class="small">${plan.same ? '轉學、休學的學生之後再匯入新名冊更新' : `班級會重編，建議匯入 ${to.year} 學年度名冊；要沿用就勾選`}</td></tr>
        <tr><td>課表、調課單、行事曆、缺曠、週課表補登</td><td class="tw-how clear">不帶過去</td><td class="small">每學期都不同，新學期要重新匯入；舊學期的資料原樣保留</td></tr>
      </tbody></table>` : '';
  return html`<div class="dialog-back" data-action="tw-backdrop">
  <section class="dialog tw" role="dialog" aria-modal="true" aria-labelledby="tw-title">
    <header><div class="row"><h2 id="tw-title" tabindex="-1">開始新學期</h2><button class="btn sm" data-action="tw-cancel">取消</button></div>
      <div class="tw-pills">${pill(1, '選學期')}${pill(2, '帶過去的資料')}${pill(3, '確認')}</div></header>
    <div class="body">${top}${w.step >= 2 ? table : ''}</div>
    <footer class="actions">
      ${w.step >= 2 ? html`<span class="small tw-where">${err ? '' : where}</span><button class="btn" data-action="tw-back">上一步</button><button class="btn primary" data-action="tw-create" ${err ? 'disabled' : ''}>建立 ${key}</button>`
        : html`<span class="spacer"></span><button class="btn primary" data-action="tw-next" ${err ? 'disabled' : ''}>下一步</button>`}
    </footer>
  </section></div>`;
}
