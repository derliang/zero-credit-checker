// 第一次準備：選資料夾、手動存檔、試用範例。已有未存的修改時，換資料來源要再按一次確認（同刪除班級的「再按一次」）。
import { html, icon } from '../ui.js';
import { unsavedCount } from '../storage.js';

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
  return html`<div class="page" style="max-width:1000px">
    <div><h1>0 學分檢核小幫手</h1><p class="sub muted">檢核學生各科曠課、事假（含缺）是否達全學期總節數 1/3。資料只存在你選的本機資料夾，不會上傳，也不放在瀏覽器裡（避免清除瀏覽資料或瀏覽器更新時遺失）。</p></div>
    ${unsaved ? html`<div class="note warn" role="status">! ${app.mode === 'manual' ? `目前的資料有 ${unsaved} 項修改還沒下載` : '目前的資料還有修改沒寫入資料夾'}。換成其他資料前請先下載存檔，否則這些修改會遺失。<button class="btn sm" data-action="manual-download" style="margin-left:8px">${icon('download', 16)} 下載存檔</button></div>` : ''}
    <div class="cols">
      ${fs ? html`<div class="main setup-folders">
        <section class="card setup-resume">
          <h2>接著之前的工作</h2>
          ${app.recalled ? html`<button class="btn primary" data-action="use-recalled">繼續使用資料夾「${app.recalled.name}」</button>` : ''}
          <button class="btn ${app.recalled ? '' : 'primary'}" data-action="pick-folder" data-intent="open">${icon('folder')} ${app.recalled ? '開啟其他資料夾…' : '開啟資料夾…'}</button>
          <p class="small">換電腦時，選雲端硬碟裡放資料的資料夾（裡面有 <code>0學分資料.json</code>）。第一次要選一次，之後會記住。下次開啟時瀏覽器會詢問是否允許存取，按「允許」即可。</p>
        </section>
        <section class="card">
          <h2>第一次使用</h2>
          <button class="btn" data-action="pick-folder" data-intent="new">${icon('folder')} 選資料夾，建立新資料…</button>
          <p class="small">想在別台電腦接著做，就選雲端硬碟裡的資料夾。每次修改約 1 秒內自動存成 <code>0學分資料.json</code>，並在「備份」子資料夾保留最近 10 份。</p>
        </section>
        <div class="note warn">! 兩台電腦不要同時開著同一份資料：一台關掉、等雲端硬碟同步完，再到另一台開。</div>
      </div>` : html`<section class="card main" style="background:var(--warn-soft);border-color:var(--warn)">
        <h2 style="color:var(--warn-text)">! 這個瀏覽器不能直接存到資料夾</h2>
        <p style="color:var(--warn-text)">自動存到資料夾需要電腦版 Chrome 或 Edge。目前的瀏覽器只能用「手動存檔」：開啟之前下載的 <code>0學分資料.json</code>，修改後按右上角「下載存檔」。關閉分頁前若有未下載的修改，會提醒你。</p>
        <div class="actions">${openBtn}<button class="btn ${unsaved && ask === 'manual-new' ? 'danger' : ''}" data-action="manual-new">${again('manual-new', '從空白開始')}</button></div>
      </section>`}
      <section class="card side">
        <h2>先看看</h2>
        <p class="small">用一個虛構班級的範例資料試用所有功能。範例模式不會存檔。</p>
        <button class="btn ${unsaved && ask === 'demo' ? 'danger' : ''}" data-action="demo" style="align-self:flex-start">${again('demo', '試用範例資料')}</button>
      </section>
    </div>
  </div>`;
}
