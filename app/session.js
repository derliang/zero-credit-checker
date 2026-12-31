// 分頁編輯權與存檔狀態（#323、#324）
import { ENGINE_VERSION } from '../src/index.js';
import { FolderStore, termFileName } from './storage.js';
import { EditLock, editKey } from './tablock.js';
import { loadData } from './school.js';
import { render, otherTabNow } from './core.js';
import { toast, problem } from './feedback.js';
import { saveQuiet, saveStatus } from './nav.js';
import { app } from './state.js';

export const termFileStore = (dir, key) => new FolderStore(dir, { file: termFileName(key), appVersion: ENGINE_VERSION });

export const editLock = new EditLock({ onYield: yieldEditing, onSaved: reloadFromFolder });

/** 換到某個資料檔：拿得到編輯權就能改，拿不到就唯讀 */
export async function claimEditing(store) {
  app.otherTab = !(await editLock.claim(editKey(store)));
  editLock.keepOnly(editKey(store));
}

/** 另一個分頁要接手：先擋住新的修改，把還沒寫入的寫完；寫不進去就不交出 */
async function yieldEditing(key) {
  if (!app.store || editKey(app.store) !== key) return true;
  app.otherTab = true;
  await app.saver?.flush().catch(() => {});
  if (app.saver?.dirty) { app.otherTab = false; return false; }
  app.rev++;          // 讓先前的「復原」失效
  app.ui.undo = null;
  if (app.mode === 'folder') { render(); toast('編輯權已交給另一個分頁'); }
  return true;
}

/** 編輯中的分頁存檔後，唯讀分頁重讀資料檔 */
async function reloadFromFolder(key) {
  const store = app.store;
  if (!otherTabNow() || !store || editKey(store) !== key) return;
  let data;
  try { data = await store.load(); if (data) data = loadData(data); } catch { return; }   // 下次存檔通知再讀
  if (!data || app.store !== store || !otherTabNow()) return;
  showReloaded(data);
  render();
}

/** 目前看的班級不跟著另一個分頁跳 */
function showReloaded(data) {
  const here = app.data?.currentClassId;
  if (data.classes.some((c) => c.id === here)) data.currentClassId = here;
  app.data = data;
  app.save = { state: 'saved', savedAt: null, loaded: true };
  app.rev++;
}

/** 唯讀分頁按「改由這裡編輯」：對方存檔交出後，重讀資料檔才開放修改 */
export async function takeOverEditing() {
  const store = app.store;
  const key = editKey(store);
  if (!(await editLock.takeOver(key))) { problem('無法改由這裡編輯：另一個分頁沒有回應，或還有修改沒寫入。請切到那個分頁看一下，或把它關掉後再按一次。'); render(); return; }
  let data;
  try { data = await store.load(); if (data) data = loadData(data); } catch (e) { editLock.release(key); problem(`讀取失敗：${e.message}`); render(); return; }
  if (app.store !== store) { editLock.release(key); return; }
  if (data) showReloaded(data);
  app.otherTab = false;
  render();
  toast('已改由這個分頁編輯');
}

export function setStatus(s) {
  app.save = s;
  if (s.state === 'saved' && app.store) editLock.saved(editKey(app.store));
  if (s.conflict) problem(`資料夾裡的存檔被另一台電腦或另一個瀏覽器改過。那一份已備份成「${s.conflict}」，目前存的是這個分頁的內容。請只留一處編輯。`);
  const el = document.getElementById('save-status');
  if (!el) return;
  el.parentElement.classList.toggle('quiet', saveQuiet());
  el.outerHTML = String(saveStatus());
}
