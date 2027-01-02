// 資料變更與存檔（#324）：所有修改都經過這裡（唯讀檔住、記錄判定、排入自動儲存、重畫），
// 以及各動作模組共用的小工具。
import { dataTermKey, parseTermKey, isReadOnly } from './terms.js';
import { ensureSchoolClass } from './model.js';
import { trackDecisions } from './decisions.js';
import { lockedFinal } from './final.js';
import { todayIso } from './ui.js';
import { syncFixed } from './fixed.js';
import { currentVerdicts, sourceSignature, updateVerdicts, verdictChanges } from './verdicts.js';
import { problem, toast } from './feedback.js';
import { host, app, painting } from './state.js';

export function render() { host.paint(); }
let debounceTimer = null;
/** 打字中：停手一下才做（同時只排一件） */
export function debounce(fn, ms) {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(fn, ms);
}

/** 目前開著的學期（115-1） */
export function curTerm() {
  if (!app.data) return '';
  if (app.mode === 'folder' && app.store?.term) return app.store.term;
  return app.termKey ?? dataTermKey(app.data);
}

/** 有哪些學期（新的在前） */
export function termKeys() {
  const cur = curTerm();
  const keys = app.mode === 'folder' ? app.terms : app.mode === 'demo' ? [...(app.demoTerms?.keys() ?? [])] : [];
  const n = (k) => { const t = parseTermKey(k); return t ? t.year * 10 + t.term : 0; };
  return [...new Set([...keys, cur])].filter(Boolean).sort((a, b) => n(b) - n(a));
}

/** 舊學期唯讀：開了新學期才鎖（手動存檔看不到別的學期檔，不鎖） */
export function readOnlyNow() {
  return otherTabNow() || oldTermNow() || finalNow();
}

/** 學期最終定案（#328）：鎖定中只能解除定案 */
export const finalNow = () => !!app.data && !!lockedFinal(app.data);

export function oldTermNow() {
  return app.mode !== 'manual' && !!app.data && isReadOnly(curTerm(), termKeys(), app.unlocked.has(curTerm()));
}

export function otherTabNow() { return app.mode === 'folder' && app.otherTab; }

export const OTHER_TAB = '另一個分頁正在編輯，這裡只能看。要在這裡改請按上方的「改由這裡編輯」。';

const readOnlyMessage = () => otherTabNow() ? OTHER_TAB : !oldTermNow() && finalNow() ? `${curTerm()} 已最終定案，資料已鎖定。要修改請到「檢核結果」解除定案（要寫原因）。` : `${curTerm()} 是唯讀的舊學期，資料不能修改。要改請到「設定 → 資料與備份」解除唯讀。`;

/** 唯讀時擋下所有會改資料的動作（畫面上的按鈕已停用；這裡是最後一道） */
export class ReadOnlyError extends Error {}

export function cls() { return app.data?.classes.find((c) => c.id === app.data.currentClassId) ?? null; }

/** 目前班級在全校資料裡的課表與調課（必要時建立） */
export function sch(c) { return ensureSchoolClass(app.data, c.classKey, c.name); }

export function change(fn, { rerender = true, unlocking = false, manual = false } = {}) {
  if (unlocking ? otherTabNow() || oldTermNow() : readOnlyNow()) throw new ReadOnlyError(readOnlyMessage());
  app.ui.problem = null;
  const recordDecisions = trackDecisions(app.data, { manual });   // #330；manual＝名單、課表的手動修改也記
  fn(app.data);
  syncFixed(app.data);   // 第 20 項：固定行事表產生的扣除項目跟著資料重算
  recordDecisions(app.data);
  app.rev++;
  if (app.mode === 'folder' && app.saver) app.saver.schedule(app.data);
  else if (app.mode === 'manual') app.manualDirty++;
  if (rerender) render();
}

/**
 * 判定改變（#321）：打開檢核結果時記下目前判定並和基準比。這是程式自己記的，不算使用者的修改
 * （不動 app.rev、不讓手動存檔變成「有未下載的修改」）；唯讀的舊學期只比對、不寫。
 */
export function syncVerdicts() {
  const current = currentVerdicts(app.data, app.rev);
  const ro = readOnlyNow();
  const store = ro ? { verdicts: app.data.verdicts, verdictLog: app.data.verdictLog } : app.data;
  const wrote = updateVerdicts(store, current, sourceSignature(app.data, todayIso()));
  if (wrote && !ro && app.mode === 'folder') app.saver?.schedule(app.data);
  return verdictChanges(store, current);
}

/**
 * 套用類動作（匯入、貼上、手動新增）：先留一份套用前的資料；之後沒再改過就能整批復原（規則 14）。
 * summary 在套用完才知道，所以由呼叫端事後填 app.ui.undo.label；undoText＝按鈕的字，要寫清楚復原什麼（「復原這次匯入」）。
 * @param {() => void} [restoreUi] 復原時一併還原畫面暫存（例如貼上框的內容）
 */
export function applyUndoable(fn, restoreUi) {
  const before = structuredClone(app.data);
  change(fn, { rerender: false });
  app.ui.undo = { label: '已套用', before, rev: app.rev, restore: restoreUi };
  return app.ui.undo;
}

export function undoApply() {
  const u = app.ui.undo;
  app.ui.undo = null;
  if (!u || u.rev !== app.rev) { problem('之後又改過資料，沒辦法整批復原'); render(); return; }
  change(() => { app.data = u.before; }, { rerender: false });
  u.restore?.();
  render();
  toast(u.undoText?.startsWith('復原這') ? `已${u.undoText}` : '已復原');
}

/** 按一下就做、提示裡給「復原」（#302）：之後沒再改過資料才能復原 */
export function changeUndoable(fn, msg, { manual = false } = {}) {
  if (readOnlyNow()) throw new ReadOnlyError(readOnlyMessage());
  const before = JSON.stringify(app.data);
  change(fn, { manual });
  const rev = app.rev;
  toast(typeof msg === 'function' ? msg() : msg, { label: '復原', run: () => {
    if (app.rev !== rev) { toast('之後又改過資料，沒辦法復原了'); return; }
    change(() => { app.data = JSON.parse(before); }, { manual });
    toast('已復原');
  } });
}

/** 難復原的刪除按兩下才執行（DESIGN.md §4）。第一下只記住是哪一顆，按鈕改成確認字樣 */
export function armed(key) {
  if (app.ui.armed !== key) { app.ui.armed = key; render(); return false; }
  app.ui.armed = '';
  return true;
}

// 整批勾選時，每個方塊照它自己的處理方式改資料，但畫面只在最後重畫一次
/** 整批進行中先記下、最後做一次（重算預覽等比較重的動作） */
export const later = (fn) => { if (painting.batch) painting.batch.fns.add(fn); else fn(); };

export const val = (id) => document.getElementById(id)?.value ?? '';

export const checkedValue = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value ?? '';

export const semesterOrNull = () => (app.data.semester.startDate && app.data.semester.endDate ? { startDate: app.data.semester.startDate, endDate: app.data.semester.endDate } : undefined);
