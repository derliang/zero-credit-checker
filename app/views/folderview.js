// 資料位置浮層與換資料夾對話框（Issue #146；DESIGN.md §5〈資料夾設定〉、mockups/資料夾設定.html）
import { html, icon, fmtDate, todayIso } from '../ui.js';
import { localDate } from '../dashboard.js';
import { dataSummary } from '../folder.js';
import { fileButton, choiceCards } from './shell.js';

/** 「今天 09:05」「3/13 09:05」；沒有時間顯示 — */
export function savedText(savedAt, today = todayIso()) {
  if (!savedAt) return '—';
  const at = new Date(savedAt);
  if (Number.isNaN(at.getTime())) return '—';
  const day = localDate(at.toISOString());
  const time = at.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
  return `${day === today ? '今天' : fmtDate(day, false)} ${time}`;
}

const throughText = (iso) => (iso ? fmtDate(iso, false) : '—');

export function folderPopover(app, savedAt) {
  const s = dataSummary(app.data);
  return html`<div class="scope-pop folder-pop" role="dialog" aria-labelledby="folder-pop-title">
    <div class="small muted" id="folder-pop-title" tabindex="-1">資料位置</div>
    <div class="strong">資料夾「${app.store?.name ?? ''}」</div>
    <p class="small">上次儲存 ${savedText(savedAt)}・${s.classes} 班、${s.students} 位學生・${s.through ? `缺曠到 ${throughText(s.through)}` : '還沒有缺曠紀錄'}</p>
    <button class="btn" data-action="folder-change">${icon('folder', 18)} 更換資料夾…</button>
    ${fileButton('backup', '從備份檔載入…', '.json,application/json')}
    <button class="btn" data-action="export-backup">${icon('download', 18)} 匯出備份</button>
    <p class="small muted">瀏覽器只讓網頁看到資料夾名稱，看不到完整路徑。</p>
  </div>`;
}

const dialog = (title, body, foot) => html`<div class="dialog-back" data-action="folder-backdrop">
  <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="folder-title">
    <header><h2 id="folder-title" tabindex="-1">${title}</h2></header>
    <div class="body">${body}</div>
    <footer>${foot}</footer>
  </section></div>`;

/** ask＝{ kind: 'has'|'empty', name, from, here, there } */
export function folderDialog(ask) {
  if (!ask) return '';
  const cancel = html`<button class="btn" data-action="folder-cancel">取消</button>`;
  if (ask.kind === 'empty') {
    return dialog(`「${ask.name}」是空的資料夾`, choiceCards({
      title: '把目前的資料搬過去', desc: `複製到「${ask.name}」，之後都存在那裡。原資料夾「${ask.from}」保留一份。`,
      action: html`<button class="btn primary" data-action="folder-apply" data-how="move">搬過去</button>`,
    }, {
      title: '在那裡建立新資料', desc: `從空白開始。目前的資料留在原資料夾「${ask.from}」。`,
      action: html`<button class="btn" data-action="folder-apply" data-how="blank">建立空白資料</button>`,
    }), cancel);
  }
  const { here, there } = ask;
  const newer = (a, b) => (a && b && a > b ? '（比較新）' : '');
  const row = (label, x, y) => html`<tr><td class="l strong">${label}</td><td>${x}</td><td>${y}</td></tr>`;
  return dialog(`「${ask.name}」裡已經有資料`, html`<p class="small">先比一下哪一份是你要的。按下之前不會改動任何資料。</p>
    <div class="scroll"><table class="t folder-compare"><thead><tr><th></th><th>目前「${ask.from}」</th><th>你選的「${ask.name}」</th></tr></thead><tbody>
      ${row('最後儲存', `${savedText(here.savedAt)}${newer(here.savedAt, there.savedAt)}`, `${savedText(there.savedAt)}${newer(there.savedAt, here.savedAt)}`)}
      ${row('班級／學生', `${here.classes} 班／${here.students} 人`, `${there.classes} 班／${there.students} 人`)}
      ${row('缺曠紀錄到', throughText(here.through), throughText(there.through))}
    </tbody></table></div>
    <div class="note warn">! 資料放在雲端硬碟時：另一台電腦請先關掉，等同步完再載入。</div>`,
  html`<span class="small muted">沒選中的那份不會刪除。</span><span class="spacer"></span>${cancel}
    <button class="btn" data-action="folder-apply" data-how="overwrite">用目前的覆蓋那裡（原檔進備份）</button>
    <button class="btn primary" data-action="folder-apply" data-how="load">載入那裡的資料</button>`);
}
