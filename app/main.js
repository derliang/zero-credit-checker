// 0 學分檢核小幫手：網頁介面入口（純前端，資料只存在使用者電腦）
import { importError } from '../src/import/common.js';
import { ENGINE_VERSION, normalizeLeaveType } from '../src/index.js';
import { supportsFolderAccess, recallFolder, unsavedCount } from './storage.js';
import { watchForUpdate } from './update.js';
import { html, saveFocus, focusablesIn, tabTarget } from './ui.js';
import { leaveRoute } from './ui-state.js';
import { canStartInDownloads, pickFromDownloads } from './pickfile.js';
import { filesFromEntries } from './folderimport.js';
import { BRUSHES, cellKey, planBrush, strokeMode } from './roll.js';
import { nextTrail, fitCrumbs } from './trail.js';
import { noteListFrom } from './listorder.js';
import { pickState } from './pickall.js';
import { renderDl, FORMAL_DOCS, blockedByStale, closeDl } from './actions/download.js';
import { readImport, closeImport, readImportFolder, dropImport } from './actions/import.js';
import { CLICK, INPUT, CHANGE } from './actions/index.js';
import { rollCellOf, rollCtx, rollBrushCode, rollMenuTool, rollOpenMenu, rollCommit, rollApplySeats, rollUndo, rollApplyCells, rollStepWeek, rollStepStudent } from './actions/roll.js';
import { ttUndo } from './actions/timetable.js';
import { closeFolderAsk } from './actions/workspace.js';
import { render, cls, ReadOnlyError } from './core.js';
import { setAnchor, problem } from './feedback.js';
import { setClicked, modalDialog } from './focus.js';
import { pickBoxesOf, syncPickAll } from './pickboxes.js';
import { stampPrintTime } from './printhead.js';
import { paint } from './render.js';
import { parseRoute } from './route.js';
import { host, app, painting, root, input } from './state.js';
import { setTheme, readTheme } from './theme.js';

// 各模組呼叫的 render() 接到整頁重畫
host.paint = paint;

// 關閉分頁前：資料夾模式有還沒寫入的修改、手動模式有還沒下載的修改，都先提醒
window.addEventListener('beforeunload', (e) => {
  if (!unsavedCount(app)) return;
  if (app.mode === 'folder') app.saver.flush();
  e.preventDefault(); e.returnValue = '';
});
// 圖表卡分頁籤：左右方向鍵、Home、End 換頁（role=tablist）
document.addEventListener('keydown', (e) => {
  const tab = e.target.closest?.('.chart-tabs [role="tab"]');
  if (!tab || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
  e.preventDefault();
  const all = [...tab.parentElement.children];
  const i = all.indexOf(tab);
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length;
  all[next].focus();   // 重繪後焦點照 id 找回這一顆
  all[next].click();
});
// 首頁折線圖依寬度畫兩種版本
window.matchMedia?.('(max-width: 719px)').addEventListener?.('change', () => { if (app.data && parseRoute().name === 'home') render(); });
async function pickAllOf(btn) {
  const boxes = pickBoxesOf(btn.dataset.group, btn.dataset.only);
  const { next } = pickState(boxes);
  painting.batch = { render: false, dl: false, fns: new Set() };
  try {
    for (const b of boxes) if (!b.disabled && !b.hidden && b.el.checked !== next) { b.el.checked = next; await applyChange(b.el); }
  } finally {
    const done = painting.batch; painting.batch = null;
    for (const fn of done.fns) fn();
    setAnchor(saveFocus(root, btn));
    if (done.render) render(); else if (done.dl) renderDl(); else syncPickAll();
  }
}

let lastRoute = '';
/** 剛剛點的連結是哪一種：root＝步驟條等主導覽（足跡重來）、same＝上一位／下一位（不加一層） */
let navKind = '';
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href^="#/"]');
  if (a) navKind = a.dataset.nav ?? '';
}, true);
/* 捲動後頂端收成一行（步驟列收進「第 n 步／6 ▾」）；進出用不同門檻，避免來回跳 */
window.addEventListener('scroll', () => {
  const y = window.scrollY;
  if (y > 220) document.body.classList.add('scrolled'); else if (y < 20) document.body.classList.remove('scrolled');
}, { passive: true });

window.addEventListener('hashchange', (e) => {
  const r = parseRoute();
  if (e.oldURL) noteListFrom(app, new URL(e.oldURL).hash, location.hash);
  const key = `${r.name}/${r.args.join('/')}`;
  if (app.ui.problem) app.ui.problem = Date.now() - app.ui.problem.time < 800 ? { ...app.ui.problem, route: location.hash, at: null } : null;
  // 位置列的足跡（設計稿第 7 項）：回到剛才那頁時，捲動位置也還原
  const moved = nextTrail(app.ui.trail ?? [], { from: app.ui.here ? { ...app.ui.here, y: window.scrollY } : null, to: location.hash, kind: navKind });
  navKind = '';
  app.ui.trail = moved.trail;
  // 第 14 項：進出明細頁（學生頁、單科明細）時保留名單頁的搜尋字
  const detail = (n) => ['student', 'subject'].includes(n);
  const keepQuery = detail(r.name) || detail(lastRoute.split('/')[0]);
  if (key !== lastRoute) {
    leaveRoute(app.ui, { keepList: keepQuery });
    window.scrollTo(0, 0);
    if (app.ui.creditFrom && parseRoute().name !== 'settings') { app.ui.cross = true; app.ui.range = app.ui.creditFrom.range; app.ui.creditFrom = null; render(); }
  }
  // 算法比較與重大變故事假切換只在學生頁、科目頁；離開就回到正式判定，不影響其他頁（設計稿第 9 項）
  if (!['student', 'subject'].includes(r.name)) { app.ui.variant = 'noExclusion'; }
  if (app.ui.calNext) { app.ui.calForm = app.ui.calNext; app.ui.calNext = null; }   // 從別頁「修改」行事曆項目：換頁後打開編輯
  lastRoute = key;
  if (r.name === 'settings' && r.query.get('backup')) { app.ui.setTab = 'data'; history.replaceState(null, '', '#/settings'); render(); document.getElementById('backup')?.focus(); return; }
  render();
  if (moved.restoreY != null) {
    // 頂端在捲動後會收成一行：先套上收起的版面再捲，否則頂端變矮時畫面會往上跑
    if (moved.restoreY > 220) document.body.classList.add('scrolled');
    window.scrollTo(0, moved.restoreY);
  }
  const ded = r.name === 'subject' && r.query.get('at') === 'ded' ? document.getElementById('ded') : null;
  if (ded) {   // 頂部導覽列固定在上方、高度隨寬度換行而變
    ded.style.scrollMarginTop = `${(document.querySelector('.nav')?.offsetHeight ?? 0) + 12}px`;
    ded.scrollIntoView({ block: 'start' });
  }
  if (r.query.get('at') || r.query.get('move') || r.query.get('item')) {   // 「前往處理」帶來的那一筆：捲到畫面中間並聚焦
    // 從問題清單按「在調課紀錄看這幾筆」：停在紀錄表那一列，不是清單裡同一筆（#493）
    const row = (app.ui.mvBack && document.querySelector('.moves-t .row-focus')) || document.querySelector('.row-focus');
    row?.scrollIntoView({ block: 'center' });
    row?.focus({ preventScroll: true });
  }
});

root.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-action]');
  const clicked = e.target.closest('button, a[href], input, select, textarea, [tabindex]') ?? t;
  setClicked(clicked);
  setAnchor(saveFocus(root, clicked));
  // 行事曆檔是剛下載的：支援的瀏覽器直接把選檔視窗開在「下載」資料夾
  const icsInput = e.target.closest('label.btn')?.querySelector('input[data-kind="ics"]');
  if (icsInput && e.target !== icsInput && canStartInDownloads(window)) {
    e.preventDefault();
    const file = await pickFromDownloads(window, { description: '行事曆檔（.ics）', accept: { 'text/calendar': ['.ics'] } });
    if (file === undefined) icsInput.click();
    else if (file) await readImport('ics', [file]).catch((err) => { console.error(err); problem(`發生錯誤：${importError(err).message}`); });
    return;
  }
  if (!t || t.tagName === 'INPUT' || t.tagName === 'SELECT') return;
  const a = t.dataset.action;
  const d = t.dataset;
  const c = cls();
  try {
    if (FORMAL_DOCS.has(a) && blockedByStale(a)) return;
    if (a === 'pick-group') await pickAllOf(t);
    else if (Object.hasOwn(CLICK, a)) await CLICK[a]({ t, d, c, e, a });
  } catch (err) {
    if (err instanceof ReadOnlyError) { problem(err.message); render(); return; }
    console.error(err);
    problem(`發生錯誤：${err.message}`);
  }
});

// 點浮層以外的地方就收起。只拿掉浮層、不重畫：重畫會把正要打開的選單換掉
document.addEventListener('click', (e) => {
  if (!e.target.isConnected) return;
  if (app.ui.termMenu && !e.target.closest('.term-wrap')) {
    app.ui.termMenu = false;
    document.querySelector('.term-pop')?.remove();
    document.querySelector('.term-btn')?.setAttribute('aria-expanded', 'false');
  }

});

// 對話框打開時，Tab／Shift+Tab 只在對話框裡循環
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey) return;
  const dlg = modalDialog();
  if (!dlg) return;
  const to = tabTarget(focusablesIn(dlg), document.activeElement, e.shiftKey, (x) => dlg.contains(x));
  if (to) { e.preventDefault(); to.focus(); }
});

// 整列可點的表格（課表版本）：鍵盤 Enter／空白鍵等同點擊
document.addEventListener('keydown', (e) => {
  if ((e.key !== 'Enter' && e.key !== ' ') || !e.target.matches?.('tr[data-action]')) return;
  e.preventDefault(); e.target.click();
});

// #303：頁首「更多 ▾」點外面或按 Esc 收起
const closeMore = (keep) => document.querySelectorAll('details.head-more[open]').forEach((d) => { if (!d.contains(keep)) d.open = false; });
// 選單裡的動作已經重畫頁面時（例如「再按一次確定刪除班級」），原本的按鈕不在頁面上了，不能拿它判斷「點在外面」
document.addEventListener('click', (e) => { if (e.target.isConnected) closeMore(e.target); });
// 「更多」收起就取消「再按一次確定刪除班級」
document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (!d.matches?.('details.head-more') || !d.isConnected || d.open || !app.ui.confirmDelClass) return;
  app.ui.confirmDelClass = '';
  render();
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMore(null); });
window.addEventListener('resize', () => fitCrumbs(document));
window.addEventListener('beforeprint', () => stampPrintTime(document));

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (app.ui.rollMenu || app.ui.rollAnchor) { app.ui.rollMenu = null; app.ui.rollAnchor = null; render(); return; }
  if (app.ui.movesAsk) { app.ui.movesAsk = null; render(); }
  else if (app.ui.origAccept) { app.ui.origAccept = null; render(); }
  else if (app.ui.verdictLog) { app.ui.verdictLog = false; render(); }
  else if (app.ui.orig) { app.ui.orig = null; render(); }
  else if (app.ui.proof) { app.ui.proof = null; render(); }
  else if (app.ui.attWipe) { app.ui.attWipe = false; render(); }
  else if (app.ui.rosterWipe) { app.ui.rosterWipe = false; render(); }
  else if (app.ui.verDlg) { app.ui.verDlg = null; render(); }
  else if (app.ui.openAsk) { app.ui.openAsk = null; render(); }
  else if (app.ui.resetDlg) { app.ui.resetDlg = ''; render(); }
  else if (app.ui.dl) closeDl();
  else if (app.ui.folderAsk) closeFolderAsk();
  else if (app.ui.termWiz) { app.ui.termWiz = null; app.ui.termWizBase = null; render(); }
  else if (app.ui.termMenu) { app.ui.termMenu = false; render(); document.querySelector('.term-btn')?.focus(); }
  else if (Object.values(app.ui.imp ?? {}).some(Boolean)) closeImport();
  else if (app.ui.gcal) { app.ui.gcal = null; render(); }
  else if (app.ui.calForm) { app.ui.calForm = null; render(); }
  else if (app.ui.fxDate) { app.ui.fxDate = null; render(); }
  else if (app.ui.fxNew) { app.ui.fxNew = null; render(); }
  else if (app.ui.dedDel) { app.ui.dedDel = ''; render(); }
  else if (app.ui.mvOpen) { app.ui.mvOpen = false; render(); }
  else if (app.ui.pick) { app.ui.pick = null; render(); }
  else if (app.ui.drawer) { app.ui.drawer = null; render(); }
  else if (app.ui.peek) { app.ui.peek = null; render(); }
  else if (app.ui.ttSel && parseRoute().name === 'timetable') { app.ui.ttSel = ''; render(); }
  else if (app.ui.todoAt) { app.ui.todoAt = ''; render(); }
  else if (app.ui.stepMenu) { app.ui.stepMenu = false; render(); }
  else if (app.ui.helpSide) { app.ui.helpSide = ''; render(); }
  else if (app.ui.todoSide) { app.ui.todoSide = false; render(); }
});

// 拖曳刷格（滑鼠與觸控筆）：一次拖曳＝一批，放開時才寫入並重繪；觸控改用點選（拖曳要留給捲動）
let stroke = null;
let hoverCell = null;   // 滑鼠停著的補登格（停著按 1～9 直接套用）
root.addEventListener('mouseover', (e) => { const b = e.target.closest?.('[data-action="roll-cell"]'); hoverCell = b && !b.disabled ? rollCellOf(b) : null; });
root.addEventListener('pointerdown', (e) => {
  const b = e.target.closest?.('[data-action="roll-cell"]');
  if (!b || b.disabled || e.pointerType === 'touch' || e.button !== 0) return;
  const ctx = rollCtx();
  if (!ctx) return;
  const brush = rollBrushCode();
  const cell = rollCellOf(b);
  const key = cellKey(cell.studentId, cell.date, cell.period);
  stroke = { ctx, brush, mode: strokeMode(key, brush, ctx.overlay, ctx.base), cells: new Map([[key, cell]]) };
  b.classList.add('stroke');
});
root.addEventListener('pointermove', (e) => {
  if (!stroke) return;
  const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-action="roll-cell"]');
  if (!el || el.disabled) return;
  const cell = rollCellOf(el);
  const key = cellKey(cell.studentId, cell.date, cell.period);
  if (stroke.cells.has(key)) return;
  stroke.cells.set(key, cell);
  stroke.last = el;
  el.classList.add('stroke');
});
const endStroke = (commit) => {
  if (!stroke) return;
  const s = stroke;
  stroke = null;
  document.querySelectorAll('.stroke').forEach((x) => x.classList.remove('stroke'));
  // 只有一格＝一般點擊，交給 click 處理（鍵盤的 Enter、空白鍵也走同一條）
  if (commit && s.cells.size > 1) {
    if (rollMenuTool()) rollOpenMenu([...s.cells.values()], s.last ?? document.querySelector('.rc.stroke') ?? root);
    else rollCommit(planBrush([...s.cells.values()], s.brush, s.ctx.overlay, s.ctx.base, s.mode));
  }
};
document.addEventListener('pointerup', () => endStroke(true));
document.addEventListener('pointercancel', () => endStroke(false));

document.addEventListener('click', (e) => {
  if (!app.ui.rollMenu || !e.target.isConnected || e.target.closest('.roll-menu, [data-action="roll-cell"], [data-action="roll-day"], [data-action="roll-row"]')) return;
  app.ui.rollMenu = null; render();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'gcal-url') { e.preventDefault(); document.querySelector('[data-action="gcal-go"]')?.click(); }
});

// 課表頁 Ctrl+Z：輸入欄打到一半的內容留給瀏覽器自己復原
document.addEventListener('keydown', (e) => {
  if (parseRoute().name !== 'timetable' || e.altKey || e.shiftKey || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return;
  const t = e.target;
  if ((['INPUT', 'TEXTAREA'].includes(t.tagName) && t.value !== t.defaultValue) || modalDialog()) return;
  e.preventDefault(); ttUndo();
});

// 補登頁的鍵盤：↑↓ 換學生、←→ 換週、1～8 選筆刷、Ctrl+Z 復原；座號欄 Enter 套用
document.addEventListener('keydown', (e) => {
  if (parseRoute().name !== 'roll' || e.altKey) return;
  const t = e.target;
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable;
  if (e.key === 'Enter' && t.id === 'roll-seats') { e.preventDefault(); rollApplySeats(); return; }
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
    if (typing && t.value) return;   // 文字欄有內容時，Ctrl+Z 留給輸入欄自己的復原
    e.preventDefault(); rollUndo(); return;
  }
  if (typing || e.ctrlKey || e.metaKey || modalDialog()) return;
  const brushes = BRUSHES.map((b) => b.code);
  if (/^[1-9]$/.test(e.key) && brushes[Number(e.key) - 1]) {
    const code = brushes[Number(e.key) - 1];
    if (rollMenuTool()) {
      // 選單開著＝套用到選取的格子；沒開＝套用到滑鼠停著的那一格（不必移動滑鼠）
      const m = app.ui.rollMenu;
      const cells = m ? m.cells : hoverCell ? [hoverCell] : [];
      if (cells.length) { app.ui.rollMenu = null; rollApplyCells(cells, code); }
    } else { app.ui.rollBrush = code; render(); }
    return;
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); rollStepWeek(e.key === 'ArrowLeft' ? -7 : 7); return; }
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && app.ui.rollMode !== 'period') { e.preventDefault(); rollStepStudent(e.key === 'ArrowUp' ? -1 : 1); }
});

// 打字中的欄位
root.addEventListener('input', (e) => applyInput(e.target));
function applyInput(t) {
  const a = t.dataset?.action;
  if (Object.hasOwn(INPUT, a)) INPUT[a]({ t, a });
}

root.addEventListener('change', (e) => applyChange(e.target));
// 使用前同意：勾了才能按「同意並開始使用」
root.addEventListener('change', (e) => { if (e.target.id === 'consent-check') document.getElementById('consent-ok').disabled = !e.target.checked; });
// 匯入預覽「和前一版不同的地方」：記住使用者開合過的班，重畫（改日期、選取代或保留）後照舊
root.addEventListener('toggle', (e) => {
  const key = e.target.dataset?.diff;
  if (key) app.ui.impDiffOpen = { ...app.ui.impDiffOpen, [key]: e.target.open };
  const sheet = e.target.dataset?.sheet;
  if (sheet) {
    app.ui.sheetOpen = { ...app.ui.sheetOpen, [sheet]: e.target.open };
    if (!e.target.open) app.ui.sheetPin = null;
  }
}, true);
root.addEventListener('click', (e) => { input.shiftDown = e.shiftKey; }, true);
/** 一個方塊或欄位改了：照它的 data-action 處理（全選時也逐個走這裡） */
async function applyChange(t) {
  const a = t.dataset?.action;
  if (!a) return;
  setAnchor(saveFocus(root, t));
  const d = t.dataset;
  const c = cls();
  try {
    if (Object.hasOwn(CHANGE, a)) await CHANGE[a]({ t, d, c, a });
  } catch (err) {
    if (err instanceof ReadOnlyError) { problem(err.message); render(); return; }
    console.error(err);
    problem(`發生錯誤：${err.message}`);
  }
}
const DROP_HINT = 'drop-hint';
function showDropHint(on) {
  const el = document.getElementById(DROP_HINT);
  if (!on) { el?.remove(); return; }
  if (el) return;
  const box = document.createElement('div');
  box.id = DROP_HINT; box.className = 'dialog-back no-print'; box.setAttribute('aria-hidden', 'true');
  box.style.pointerEvents = 'none';   // 不擋住底下的 dragover／drop
  box.innerHTML = String(html`<section class="dialog"><header><h2>放開滑鼠就匯入</h2><span class="small muted">調課單、缺曠檔可以一次放多個，也可以兩種一起放；課表、行事曆、備份檔一次一個。會先出預覽，按套用前不改動資料。</span></header></section>`);
  document.body.appendChild(box);
}
// 一律擋下瀏覽器的預設動作：否則檔案沒對準就會直接開啟檔案、離開本頁，還沒存檔的修改會不見
// 行事曆兩步驟視窗本來就說可以把檔案拖進來
const dropBlocked = () => !!modalDialog() && !app.ui.gcal;
const draggingFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
window.addEventListener('dragover', (e) => {
  if (!draggingFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  if (app.data && !dropBlocked()) showDropHint(true);
});
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) showDropHint(false); });
window.addEventListener('drop', (e) => {
  showDropHint(false);
  if (!draggingFiles(e)) return;
  e.preventDefault();
  const fail = (err) => { console.error(err); problem(`發生錯誤：${importError(err).message}`); };
  // 拖進來的是資料夾：items 只在事件當下讀得到，要先取出來
  const entries = [...(e.dataTransfer.items ?? [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (entries.some((x) => x.isDirectory)) {
    if (!app.data || modalDialog()) { problem(app.data ? '請先關閉目前的視窗，再把資料夾拖進來' : '請先建立或開啟資料，再把資料夾拖進來匯入'); return; }
    filesFromEntries(entries).then(readImportFolder).catch(fail);
    return;
  }
  const files = [...e.dataTransfer.files];
  if (files.length) dropImport(files).catch(fail);
});

// ---------- 啟動 ----------
(async function start() {
  setTheme(readTheme());
  if (supportsFolderAccess()) app.recalled = await recallFolder().catch(() => null);
  render();
  window.zccBooted?.();
  watchForUpdate({ current: ENGINE_VERSION, box: document.getElementById('update-bar') });
})();

export { app, normalizeLeaveType };
