// 開始頁（DESIGN.md §5〈開始頁〉）：第一次使用三步引導、接著之前的工作、試用範例。已有未存的修改時，換資料來源要再按一次確認（同刪除班級的「再按一次」）。
import { html, icon } from '../ui.js';
import { unsavedCount } from '../storage.js';
import { STEPS } from '../flow.js';

// 要先準備的檔案（#145）：名稱、格式、哪裡拿、第幾步、多久一次
const FILES = [
  ['學生名單', '名單檔（Excel、CSV、Word、PDF），或貼上「學號、座號、姓名」', '從 Excel 或校務系統複製', '第 1 步', '每學期；也可由缺曠檔建立（只含有缺曠的學生）'],
  ['全校課表', html`Word <code>.docx</code> 或文字型 PDF，一班一張表`, '學校發的全校課表檔', '第 2 步', '每學期；課表有改再新增版本'],
  ['學校行事曆', html`行事曆 <code>.ics</code>`, '從學校的 Google 日曆匯出', '第 3 步', '每學期'],
  ['調課單', html`Word <code>.docx</code> 或文字型 PDF，可一次多個`, '學校每週發的調課單', '第 4 步', '每週；沒有調課可略過'],
  ['缺曠紀錄', html`Excel <code>.xls</code>`, '學務處的缺曠紀錄匯出檔', '第 5 步', '每週'],
];

const fileTable = () => html`<div class="scroll full"><table class="t stack files">
  <thead><tr><th class="l">檔案與格式</th><th class="l">哪裡拿</th><th class="l">什麼時候匯入</th></tr></thead>
  <tbody>${FILES.map(([name, format, from, step, often]) => html`<tr><td class="l" data-label="檔案"><strong>${name}</strong><div class="small muted">${format}</div></td><td class="l" data-label="哪裡拿">${from}</td><td class="l" data-label="匯入">${step}<div class="small muted">${often}</div></td></tr>`)}</tbody>
</table></div>`;

const stepGroup = (phase, title) => html`<div><span class="small muted">${title}</span><ul>${STEPS.filter((s) => s.phase === phase).map((s) => html`<li>${s.num} ${s.label}</li>`)}</ul></div>`;

/**
 * @param {object} app 介面狀態（data、mode、recalled、ui.confirmSource）
 * @param {{ folderAccess: boolean }} opts 這個瀏覽器能不能直接存到資料夾
 */
export function setupView(app, { folderAccess }) {
  const fs = folderAccess;
  const unsaved = app.data ? unsavedCount(app) : 0;
  const ask = app.ui?.confirmSource ?? '';
  const lose = app.mode === 'manual' ? '未下載的修改會遺失' : '未寫入的修改會遺失';
  const again = (kind, label) => (unsaved && ask === kind ? `再按一次確定${label}（${lose}）` : label);
  // 手動開檔是選檔按鈕：有未存的修改時先換成一般按鈕，按一次後才出現選檔
  const openBtn = unsaved && ask !== 'manual-open'
    ? html`<button class="btn" data-action="confirm-source" data-value="manual-open">${icon('upload')} 開啟存檔檔案</button>`
    : html`<label class="btn ${unsaved ? 'danger' : ''}">${icon('upload')} ${unsaved ? `再按一次選擇存檔檔案（${lose}）` : '開啟存檔檔案'}<input type="file" accept=".json,application/json" data-action="manual-open" class="hidden"></label>`;
  const recalled = fs && app.recalled;
  const danger = (kind) => (unsaved && ask === kind ? 'danger' : '');
  const newBtn = fs
    ? html`<button class="btn ${recalled ? '' : 'primary'}" data-action="pick-folder" data-intent="new">${icon('folder')} 選資料夾，建立新資料…</button>`
    : html`<button class="btn ${danger('manual-new') || 'primary'}" data-action="manual-new">${again('manual-new', '從空白開始')}</button>`;
  const resume = html`<section class="card ${recalled ? 'start-primary resume-banner' : ''}" id="resume">
    <div>
      <h2>接著之前的工作</h2>
      <p class="small muted">${!fs ? html`開啟之前下載的 <code>0學分資料.json</code>。`
        : recalled ? `上次用的是資料夾「${app.recalled.name}」。瀏覽器若詢問是否允許存取，按「允許」。`
        : html`換電腦時，選雲端硬碟裡放資料的資料夾（裡面有 <code>0學分資料.json</code>）。`}</p>
    </div>
    ${!fs ? openBtn : recalled
      ? html`<div class="actions"><button class="btn primary" data-action="use-recalled">繼續使用資料夾「${app.recalled.name}」</button><button class="btn" data-action="pick-folder" data-intent="open">${icon('folder')} 開啟其他資料夾…</button></div>`
      : html`<button class="btn" data-action="pick-folder" data-intent="open">${icon('folder')} 開啟資料夾…</button>`}
  </section>`;
  const steps = html`<ol class="start-steps">
    <li><span class="start-no">1</span><div class="start-body">
      <h3>先把檔案準備好</h3>
      <p class="small muted">缺的可以之後再補，每一步都能回頭匯入。</p>
      ${fileTable()}
    </div></li>
    <li class="now"><span class="start-no">2</span><div class="start-body">
      <h3>${fs ? '選一個資料夾放資料' : '開一份新資料'}</h3>
      ${fs
        ? html`<p class="small muted">每次修改約 1 秒內自動存成 <code>0學分資料.json</code>，並在「備份」子資料夾保留最近 10 份。想換電腦接著做，就選雲端硬碟裡的資料夾。</p>`
        : html`<div class="note warn full">! 這個瀏覽器不能直接存到資料夾（要自動存檔請用電腦版 Chrome 或 Edge）。現在用「手動存檔」：改完按右上角「下載存檔」，關閉分頁前若有未下載的修改會提醒你。</div>`}
      ${newBtn}
    </div></li>
    <li><span class="start-no">3</span><div class="start-body">
      <h3>一步步匯入，最後看檢核結果</h3>
      <p class="small muted">進去後照畫面上方的步驟走，每一步都會告訴你要匯入什麼、完成了沒。</p>
      <div class="flow-mini">${stepGroup('prep', '一次準備（學期初做一次）')}${stepGroup('weekly', '每週例行')}</div>
    </div></li>
  </ol>`;
  return html`<div class="page start">
    <div>
      <h1>0 學分檢核小幫手</h1>
      <p class="sub muted">檢查每位學生各科的曠課、事假（含缺）有沒有達到全學期總節數的 1/3。資料只存在你的電腦（或你選的雲端硬碟資料夾），不會上傳。</p>
      ${recalled ? '' : html`<button class="btn ghost start-jump" data-action="setup-jump">用過了？接著之前的工作 ↓</button>`}
    </div>
    ${unsaved ? html`<div class="note warn" role="status">! ${app.mode === 'manual' ? `目前的資料有 ${unsaved} 項修改還沒下載` : '目前的資料還有修改沒寫入資料夾'}。換成其他資料前請先下載存檔，否則這些修改會遺失。<button class="btn sm" data-action="manual-download" style="margin-left:8px">${icon('download', 16)} 下載存檔</button></div>` : ''}
    ${recalled ? resume : ''}
    <div class="start-grid">
      <div class="start-col">
        ${recalled
          ? html`<details class="card start-guide"><summary>第一次使用的步驟與要準備的檔案</summary>${steps}</details>`
          : html`<section class="card"><h2>第一次使用，照這三步</h2>${steps}</section>`}
      </div>
      <div class="start-col">
        ${recalled ? '' : resume}
        <section class="card">
          <h2>先看看</h2>
          <p class="small muted">用虛構班級的範例資料試用所有功能，不需要任何檔案，也不會存檔。</p>
          <button class="btn ${danger('demo')}" data-action="demo">${again('demo', '試用範例資料')}</button>
        </section>
        ${fs ? html`<div class="note warn">! 兩台電腦不要同時開著同一份資料：一台關掉、等雲端硬碟同步完，再到另一台開。</div>` : ''}
      </div>
    </div>
  </div>`;
}
