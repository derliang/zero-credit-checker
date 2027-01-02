// 開始頁（設計稿 P01）：三個入口並排、要準備的檔案攤成小卡。已有未存的修改時，換資料來源要再按一次確認（同刪除班級的「再按一次」）。
import { fileLabel } from '../filebtn.js';
import { html, icon } from '../ui.js';
import { unsavedCount } from '../storage.js';

// 要先準備的檔案（#145）：名稱、格式、第幾步、多久一次（設計稿 P01：5 張小卡，不收在摺疊裡）
const FILES = [
  ['學生名冊', '第 1 步', '每學期', 'info', html`Excel、CSV、Word、PDF，或貼上「學號、座號、姓名」`],
  ['全校課表', '第 2 步', '每學期', 'info', html`Word <code>.docx</code>、文字型 PDF，或整包 <code>.zip</code>`],
  ['學校行事曆', '第 3 步', '每學期', 'info', html`Google 日曆匯出 <code>.ics</code>`],
  ['調課單', '第 4 步', '每週', 'warn', html`Word <code>.docx</code>、文字型 PDF，或整包 <code>.zip</code>`],
  ['缺曠紀錄', '第 5 步', '每週', 'warn', html`學務處匯出的 <code>.xls</code> 或 <code>.xlsx</code>`],
];

const fileCards = () => html`<section class="card start-files" aria-labelledby="start-files-h">
  <div class="start-files-head"><h2 id="start-files-h">要準備的 5 種檔案</h2><span class="small muted">第 6 步檢核結果自動產生。缺的可以之後再補，每一步都能回頭匯入。</span></div>
  <ol class="file-cards">${FILES.map(([name, step, often, tone, format]) => html`<li><span class="pill ${tone}">${step}・${often}</span><b>${name}</b><span class="small muted">${format}</span></li>`)}</ol>
</section>`;

/**
 * 開始頁（設計稿 P01，2026-12-28 定案）：三個入口並排、各一個按鈕；要準備的檔案攤成 5 張小卡。
 * 記住上次的資料夾時，「接著之前的工作」變成主要入口（粗框、主按鈕），其他兩個入口照樣看得到。
 * @param {object} app 介面狀態（data、mode、recalled、ui.confirmSource）
 * @param {{ folderAccess: boolean }} opts 這個瀏覽器能不能直接存到資料夾
 */
export function setupView(app, { folderAccess }) {
  const fs = folderAccess;
  const unsaved = app.data ? unsavedCount(app) : 0;
  const ask = app.ui?.confirmSource ?? '';
  const lose = app.mode === 'manual' ? '未下載的修改會遺失' : '未寫入的修改會遺失';
  const again = (kind, label) => (unsaved && ask === kind ? `再按一次確定${label}（${lose}）` : label);
  const danger = (kind) => (unsaved && ask === kind ? 'danger' : '');
  // 手動開檔是選檔按鈕：有未存的修改時先換成一般按鈕，按一次後才出現選檔
  const openBtn = unsaved && ask !== 'manual-open'
    ? html`<button class="btn" data-action="confirm-source" data-value="manual-open">${icon('upload')} 開啟資料檔…</button>`
    : html`<label class="btn ${unsaved ? 'danger' : ''}">${icon('upload')} ${unsaved ? `再按一次選擇資料檔（${lose}）` : '開啟資料檔…'}<input type="file" accept=".json,application/json" data-action="manual-open" class="hidden"></label>`;
  const recalled = fs && app.recalled;
  const newBtn = fs
    ? html`<button class="btn ${recalled ? '' : 'primary'}" data-action="pick-folder" data-intent="new">${icon('folder')} 開始建立…</button>`
    : html`<button class="btn ${danger('manual-new') || 'primary'}" data-action="manual-new">${again('manual-new', '開始建立（從空白）')}</button>`;
  const entry = (id, chip, tone, title, text, actions, main) => html`<section class="card start-entry ${main ? 'start-main' : ''}" id="${id}" aria-labelledby="${id}-h">
    <span class="pill ${tone}">${chip}</span>
    <h2 id="${id}-h">${title}</h2>
    <p class="small muted">${text}</p>
    <div class="actions">${actions}</div>
  </section>`;
  const first = entry('first', '第一次使用', 'warn', fs ? '建立新的資料夾' : '開一份新資料',
    fs ? '選一個資料夾放資料，之後每次修改都自動存檔。'
      : '這個瀏覽器不能直接存到資料夾，改完按右上角「下載存檔」。要自動存檔請用電腦版 Chrome 或 Edge。',
    newBtn, !recalled);
  const resume = entry('resume', '用過了', 'info', '接著之前的工作',
    !fs ? html`開啟之前下載的存檔（例如 <code>0學分資料-115-1.json</code>）。`
      : recalled ? '瀏覽器詢問能否存取時按「允許」。兩台電腦不要同時開同一份。'
      : html`開啟放有學期檔（例如 <code>0學分資料-115-1.json</code>）的資料夾；舊版的 <code>0學分資料.json</code> 會自動改成學期檔。兩台電腦不要同時開同一份。`,
    !fs ? openBtn : recalled
      ? html`<button class="btn primary" data-action="use-recalled">開啟上次的資料夾（${app.recalled.name}）</button><button class="btn" data-action="pick-folder" data-intent="open">${icon('folder')} 開啟其他資料夾…</button>`
      : html`<button class="btn" data-action="pick-folder" data-intent="open">${icon('folder')} 開啟資料夾…</button>`,
    recalled);
  const demo = entry('demo-entry', '還在考慮', 'info', '用範例看看', '虛構班級試用所有功能，不需要檔案，也不會存檔。',
    html`<button class="btn ${danger('demo')}" data-action="demo">${again('demo', '進入範例')}</button>`);
  return html`<div class="page start">
    <div class="start-head">
      <h1>0 學分檢核小幫手</h1>
      <p class="sub muted">檢查每位學生各科缺課有沒有達到 1/3。資料只存在你的電腦，不會上傳。</p>
    </div>
    ${unsaved ? html`<div class="note warn" role="status">! ${app.mode === 'manual' ? `目前的資料有 ${unsaved} 項修改還沒下載` : '目前的資料還有修改沒寫入資料夾'}。換成其他資料前請先下載存檔，否則這些修改會遺失。<button class="u-ml8 btn sm" data-action="manual-download">${fileLabel('save')}</button></div>` : ''}
    <div class="start-entries">${recalled ? html`${resume}${first}` : html`${first}${resume}`}${demo}</div>
    ${fileCards()}
  </div>`;
}
