// 資料位置卡與換資料夾對話框（Issue #146；DESIGN.md §5〈資料夾設定〉、mockups/資料夾設定.html）
import { html, icon, fmtDate, todayIso } from '../ui.js';
import { localDate } from '../dashboard.js';
import { dataSummary } from '../folder.js';
import { choiceCards } from './shell.js';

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

/** 「上次儲存」：這次開頁後存過就用那個時間，剛載入就用資料檔裡記的時間 */
function lastSavedAt(app) {
  if (app.save?.savedAt) return new Date(app.save.savedAt).toISOString();
  try { return app.store?.lastText ? JSON.parse(app.store.lastText).savedAt ?? '' : ''; } catch { return ''; }
}

/** 設定 → 資料與備份最上面的「資料位置」卡（2026-12-30 從頁首浮層移過來） */
export function dataPlaceCard(app) {
  if (app.mode !== 'folder') return '';
  const s = dataSummary(app.data);
  return html`<section class="card data-place" id="data-place">
    <div class="card-head"><h2>資料位置</h2></div>
    <div class="data-place-row"><div><div class="strong">資料夾「${app.store?.name ?? ''}」</div>
      <p class="small muted">上次儲存 ${savedText(lastSavedAt(app))}・${s.classes} 班、${s.students} 位學生・${s.through ? `缺曠到 ${throughText(s.through)}` : '還沒有缺曠紀錄'}</p></div>
      <button type="button" class="btn primary" data-action="folder-change">${icon('folder', 18)} 更換資料夾…</button></div>
    <p class="small muted">瀏覽器只讓網頁看到資料夾名稱，看不到完整路徑。匯出與從備份還原在下面。</p>
  </section>`;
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
      title: '把目前的資料複製過去', desc: `複製到「${ask.name}」，之後都存在那裡。原資料夾「${ask.from}」保留一份。`,
      action: html`<button class="btn primary" data-action="folder-apply" data-how="move">複製並改用這個資料夾</button>`,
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
  html`<span class="small muted">兩個資料夾都不會刪除；選「覆蓋」時，那裡原本的資料檔會先存進備份再換掉。</span><span class="spacer"></span>${cancel}
    <button class="btn" data-action="folder-apply" data-how="overwrite">用目前資料覆蓋「${ask.name}」（原檔存入備份）</button>
    <button class="btn primary" data-action="folder-apply" data-how="load">改用「${ask.name}」裡的資料</button>`);
}
