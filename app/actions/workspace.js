// 資料放哪裡、哪個學期（#324）：開始頁、資料夾、手動存檔、學期切換與新學期精靈
import { ENGINE_VERSION } from '../../src/index.js';
import { saveConsent } from '../consent.js';
import { FolderStore, AutoSaver, pickFolder, rememberFolder, recallFolder, downloadData, readDataFile, unwrap, needsSwitchConfirm, termFileName, listTermFiles, migrateLegacyFile, DATA_FILE } from '../storage.js';
import { editKey } from '../tablock.js';
import { dataTermKey, termKey, longName, carryOver, termPrompt, suggestTerm, isReadOnly, snoozeUntil } from '../terms.js';
import { dataSummary, readFolder, applyFolderChoice } from '../folder.js';
import { emptyData, migrationNoteOf } from '../model.js';
import { loadData } from '../school.js';
import { demoData } from '../demo.js';
import { todayIso, resetUi } from '../ui.js';
import { syncFixed } from '../fixed.js';
import { curTerm, render, readOnlyNow, otherTabNow, OTHER_TAB, termKeys, change } from '../core.js';
import { problem, toast } from '../feedback.js';
import { startHash } from '../route.js';
import { termFileStore, editLock, setStatus, claimEditing, takeOverEditing } from '../session.js';
import { app } from '../state.js';

/**
 * 會丟掉大量資料的動作（以備份取代目前資料、刪除班級）前，先把資料夾裡目前的資料檔備份一份。
 * 先寫入還沒存的修改，備份到的才是最新內容。備份失敗時回傳 false，呼叫端應取消動作。
 */
export async function backupBeforeReplace() {
  if (app.mode !== 'folder' || !app.store) return true;
  try {
    await app.saver?.flush();
    if (!(await app.store.ensurePermission(true))) throw new Error('沒有資料夾的存取權限');
    await app.store.backupCurrent();
    return true;
  } catch (err) {
    problem(`無法先備份目前的資料（${err.message}），已取消。請先按「下載備份」另存一份。`);
    return false;
  }
}

/**
 * 使用中按「更換資料夾」：先讀兩邊、開對話框讓使用者決定；按下之前不寫任何檔案（Issue #146）。
 */
async function askFolderSwitch(dir) {
  if (await app.store.dir.isSameEntry?.(dir)) { toast(`現在用的就是資料夾「${dir.name}」`); return; }
  const probe = new FolderStore(dir, { appVersion: ENGINE_VERSION });
  if (!(await probe.ensurePermission(true))) { problem('沒有取得資料夾的存取權限'); return; }
  await app.saver.flush().catch(() => {});
  // 第 21 項：比較同一學期的檔；那邊只有舊版單一檔就比舊檔，只有別的學期就比最新那份。按下決定前不轉換、不寫檔
  let listed;
  try { listed = await listTermFiles(dir); } catch (e) { problem(`讀不了資料夾「${dir.name}」：${e.message}`); return; }
  const cur = curTerm();
  const file = listed.keys.includes(cur) ? termFileName(cur) : listed.legacy ? DATA_FILE : listed.keys[0] ? termFileName(listed.keys[0]) : termFileName(cur);
  const store = new FolderStore(dir, { file, appVersion: ENGINE_VERSION });
  let there, here;
  try {
    there = await readFolder(store);
    here = await readFolder(app.store).catch(() => null);
  } catch (e) { problem(`讀不了資料夾「${dir.name}」裡的資料檔：${e.message}`); return; }
  app.folderStore = store;
  app.ui.folderAsk = {
    kind: there ? 'has' : 'empty', name: dir.name, from: app.store.name,
    here: { savedAt: here?.savedAt ?? '', ...dataSummary(app.data) },
    there: there ? { savedAt: there.savedAt, ...dataSummary(there.data) } : null,
  };
  render();
  document.getElementById('folder-title')?.focus();
}

export function closeFolderAsk() {
  app.ui.folderAsk = null;
  app.folderStore = null;
  render();
}

/** 對話框按下決定：寫得進去才換過去，失敗就留在原資料夾 */
async function switchFolder(how) {
  const store = app.folderStore;
  if (!store) return;
  await app.saver.flush().catch(() => {});
  // 換過去後目前這份就不在畫面上了：還有沒寫進原資料夾的修改時不能換
  if ((how === 'load' || how === 'blank') && app.saver.dirty) { problem('目前資料夾還有修改沒寫入。請先按右上角重新允許或下載存檔，再換資料夾。'); return; }
  if (how === 'load') {
    // 載入那邊的資料：照打開資料夾的流程（舊版單一檔先轉成學期檔、打開最新學期）
    app.folderStore = null; app.ui.folderAsk = null;
    const before = app.store;
    await useFolder(store.dir, { intent: 'open' });
    if (app.store !== before) { location.hash = startHash(); toast(`已換到資料夾「${store.name}」`); }
    return;
  }
  // 寫過去的是學期檔（目前學期；建立空白資料就是今天所在的學期）
  const target = termFileStore(store.dir, how === 'blank' ? dataTermKey(emptyData()) : curTerm());
  if (!(await editLock.claim(editKey(target)))) { problem('沒有換資料夾：另一個分頁正在編輯那個資料夾，請先把那個分頁關掉。'); return; }
  let out;
  try {
    out = await applyFolderChoice(target, how, { current: app.data, blank: emptyData });
  } catch (e) { editLock.keepOnly(editKey(app.store)); problem(`沒有換資料夾：${e.message}`); return; }
  app.store = target;
  app.otherTab = false;
  editLock.keepOnly(editKey(target));
  app.terms = (await listTermFiles(target.dir).catch(() => ({ keys: [target.term] }))).keys;
  app.termKey = null;
  app.unlocked = new Set();
  app.saver = new AutoSaver(target, { onStatus: setStatus });
  app.folderStore = null;
  app.ui.folderAsk = null;
  if (how === 'load' || how === 'blank') { app.data = out.data; app.ui = resetUi(app.ui); }
  app.save = how === 'load' ? { state: 'saved', savedAt: null, loaded: true } : { state: 'saved', savedAt: new Date(out.savedAt) };
  app.rev++;
  await rememberFolder(store.dir).catch(() => {});
  if (how === 'blank') location.hash = '#/classes';
  else if (how === 'load') location.hash = startHash();
  render();
  toast(`已換到資料夾「${store.name}」`);
}

async function useFolder(dir, { fresh = false, intent = '' } = {}) {
  if (app.saver) await app.saver.flush().catch(() => {});   // 換資料夾前先把舊資料夾還沒寫入的修改寫完
  const probe = new FolderStore(dir, { appVersion: ENGINE_VERSION });
  if (!(await probe.ensurePermission(true))) { problem('沒有取得資料夾的存取權限'); return; }
  let listed;
  try { listed = await listTermFiles(dir); } catch (e) { problem(`讀取失敗：${e.message}`); return; }
  // 第 21 項：舊版單一檔（0學分資料.json）依開學日判斷學期，改名成學期檔，原檔留在備份資料夾
  let converted = '';
  if (listed.legacy) {
    try {
      const old = loadData(unwrap(await probe.readCurrent()).data);
      const out = await migrateLegacyFile(dir, dataTermKey(old));
      converted = out.existed ? `資料夾裡已經有「${out.file}」，舊的 ${DATA_FILE} 已移到「備份」資料夾。` : `舊存檔已轉成學期檔「${out.file}」，原檔留在「備份」資料夾。`;
      listed = await listTermFiles(dir);
    } catch (e) { problem(`舊存檔轉成學期檔失敗（${e.message}），沒有開啟。請先把資料夾裡的 ${DATA_FILE} 另存一份再試。`); return; }
  }
  let store = listed.keys.length ? termFileStore(dir, listed.keys[0]) : null;   // 打開最新的學期
  let data = null;
  try { if (store) { data = await store.load(); if (data) data = loadData(data); } } catch (e) { problem(`讀取失敗：${e.message}`); return; }
  // 要接著做之前的工作卻選到空資料夾：不建立任何東西，請使用者重選
  if (!data && intent === 'open') { problem(`資料夾「${dir.name}」裡沒有存檔（0學分資料-學期.json），請選放資料的那個資料夾。要建立新資料請按「開始建立…」。`); return; }
  await rememberFolder(dir).catch(() => {});
  if (data && intent === 'new') problem('這個資料夾裡已經有資料，已經載入，沒有覆蓋。');
  if (!data && (!app.data || fresh)) { app.data = emptyData(); app.ui = resetUi(app.ui); }   // 沿用目前資料（換到空資料夾）時畫面暫存不動
  if (!data) store = termFileStore(dir, dataTermKey(app.data));
  await claimEditing(store);
  app.store = store;
  app.saver = new AutoSaver(store, { onStatus: setStatus });
  app.mode = 'folder';
  app.recalled = null;
  app.terms = listed.keys;
  app.termKey = null;
  app.unlocked = new Set();
  const moved = data && migrationNoteOf(data);
  if (moved && !app.otherTab && !isReadOnly(store.term, listed.keys)) {
    // 一次性移轉（改成全校檢核）：先把資料夾裡移轉前的存檔備份一份，再存新版
    try { await store.backupCurrent(); } catch (e) { problem(`無法先備份移轉前的存檔（${e.message}），沒有開啟。請先把資料夾裡的存檔另存一份再試。`); return; }
  }
  if (data) { app.data = data; app.save = { state: 'saved', savedAt: null, loaded: true }; app.ui = resetUi(app.ui); if (moved && !readOnlyNow()) app.saver.schedule(app.data); }
  else if (!app.otherTab) app.saver.schedule(app.data);
  app.rev++;
  if (!location.hash || location.hash === '#/setup') location.hash = app.data.classes.length ? startHash() : '#/classes';
  render();
  if (data) showMigration(data);
  if (converted) toast(converted);
}

/** 第 21 項：換到同一個資料夾裡的另一個學期檔（範例模式換分頁裡的另一份） */
async function openTerm(key) {
  app.ui.termMenu = false;
  app.ui.stepMenu = false;
  if (key === curTerm()) { render(); return; }
  if (app.mode === 'folder') {
    await app.saver?.flush().catch(() => {});
    if (app.saver?.dirty) { problem('目前的學期還有修改沒寫入，請先按右上角重新允許或下載存檔，再換學期。'); render(); return; }
    const store = termFileStore(app.store.dir, key);
    let data;
    try { data = await store.load(); } catch (e) { problem(`讀不了 ${termFileName(key)}：${e.message}`); render(); return; }
    if (!data) { problem(`資料夾裡找不到 ${termFileName(key)}`); render(); return; }
    await claimEditing(store);
    app.store = store;
    app.saver = new AutoSaver(store, { onStatus: setStatus });
    app.data = loadData(data);
    app.save = { state: 'saved', savedAt: null, loaded: true };
    app.terms = (await listTermFiles(store.dir).catch(() => ({ keys: app.terms }))).keys;
  } else if (app.mode === 'demo') {
    app.demoTerms.set(curTerm(), app.data);
    const d = app.demoTerms.get(key);
    if (!d) return;
    app.data = d; app.termKey = key;
  } else return;
  app.ui = resetUi(app.ui);
  app.ui.cross = undefined;
  app.rev++;
  render();
  toast(`已切換到 ${longName(key)}${readOnlyNow() ? '（唯讀）' : ''}`);
}

/** 開始新學期精靈：預先選下一個學期 */
async function openTermWizard() {
  app.ui.termMenu = false;
  app.ui.stepMenu = false;
  if (otherTabNow()) { problem(OTHER_TAB); render(); return; }
  try { app.ui.termWizBase = await termWizBase(); } catch (e) { problem(`讀不了最新學期的存檔：${e.message}`); render(); return; }
  const newest = termKeys()[0];
  const sug = suggestTerm(newest, todayIso());
  app.ui.termWiz = { step: 1, year: sug.to.year, term: sug.to.term, roster: null };
  render();
  document.getElementById('tw-title')?.focus();
}

/** 精靈要用的上下文：帶過去的那份資料是最新學期的（看舊學期時也一樣） */
async function termWizBase() {
  const keys = termKeys();
  if (keys[0] === curTerm()) return app.data;
  if (app.mode === 'demo') return app.demoTerms.get(keys[0]);
  if (app.mode === 'folder') return loadData(await termFileStore(app.store.dir, keys[0]).load());
  return app.data;
}

export function termWizCtx() {
  const keys = termKeys();
  const base = app.ui.termWizBase ?? app.data;
  return { base, from: dataTermKey(base), keys, where: app.mode, suggest: suggestTerm(keys[0], todayIso()) };
}

/** 精靈按「建立」：新學期的資料以最新學期為底，依規則帶過去／清空；舊學期的檔不動 */
async function createTerm() {
  if (otherTabNow()) { problem(OTHER_TAB); render(); return; }
  const w = app.ui.termWiz;
  const to = { year: Number(w.year), term: Number(w.term) };
  const key = termKey(to);
  const base = await termWizBase();
  const next = carryOver(base, to, w.roster === null ? {} : { roster: w.roster });
  syncFixed(next);
  if (app.mode === 'folder') {
    await app.saver?.flush().catch(() => {});
    const store = termFileStore(app.store.dir, key);
    if (!(await store.ensurePermission(true))) { problem('沒有取得資料夾的存取權限'); render(); return; }
    if ((await store.readCurrent()) !== null) { problem(`資料夾裡已經有 ${termFileName(key)}，沒有覆蓋。到頁首學期選單切過去。`); render(); return; }
    if (!(await editLock.claim(editKey(store)))) { problem(`另一個分頁正在建立或編輯 ${termFileName(key)}，沒有建立。`); render(); return; }
    try { await store.save(next); } catch (e) { editLock.release(editKey(store)); problem(`建立 ${termFileName(key)} 失敗：${e.message}`); render(); return; }
    editLock.keepOnly(editKey(store));
    app.store = store;
    app.saver = new AutoSaver(store, { onStatus: setStatus });
    app.save = { state: 'saved', savedAt: new Date() };
    app.terms = (await listTermFiles(store.dir).catch(() => ({ keys: [...app.terms, key] }))).keys;
  } else if (app.mode === 'demo') {
    app.demoTerms.set(curTerm(), app.data);
    app.demoTerms.set(key, next);
    app.termKey = key;
  } else {
    app.termKey = key;
    app.manualDirty = 1; app.manualDownloaded = false;
  }
  const from = dataTermKey(base);
  app.data = next;
  app.unlocked = new Set();
  app.ui = resetUi(app.ui);
  app.ui.cross = undefined;
  app.rev++;
  location.hash = next.classes.length ? '#/timetable' : '#/classes';
  render();
  toast(`已建立 ${longName(key)}${app.mode === 'folder' ? `（${termFileName(key)}）` : ''}；${from} 的資料不動。${next.classes.length ? '接著匯入這學期的課表。' : '接著匯入這學年的名冊。'}${app.mode === 'manual' ? '記得下載存檔。' : ''}`);
}

/** 讀進舊存檔時做過的一次性移轉，畫面上說一次 */
export function showMigration(data) {
  const m = migrationNoteOf(data);
  const say = [];
  if (m?.schoolWide) say.push('已轉成全校檢核：有名單的班全部檢核。');
  if (m?.resumed) say.push(`${m.resumed} 班的補充課表到期後原本沒有課表，已接回原課表。`);
  if (m?.calRules) say.push(`已依行事曆判讀規則整理行事曆：${[m.calRules.activity ? `${m.calRules.activity} 筆活動照常上課` : '', m.calRules.exam ? `${m.calRules.exam} 筆考試改成有考的年級整天不上課` : ''].filter(Boolean).join('、')}。規則可在「設定」逐條關掉。`);
  if (say.length) toast(say.join(''));
}

/**
 * 換整份資料（從空白開始、開啟存檔、試用範例）前：資料夾模式先把還沒寫入的修改寫完；
 * 仍有未存的修改時，第一次按只把按鈕換成「再按一次確定…」，第二次按才換。可以換時回傳 true。
 */
async function okToSwitchSource(kind) {
  if (app.mode === 'folder' && app.saver?.dirty) await app.saver.flush().catch(() => {});
  if (needsSwitchConfirm(app, kind)) { app.ui.confirmSource = kind; render(); return false; }
  app.ui.confirmSource = '';
  return true;
}

export const workspaceClick = {
  'consent-accept': () => { saveConsent(); render(); },
  'confirm-source': ({ d }) => { app.ui.confirmSource = d.value; render(); },
  'demo': async () => {
    if (!(await okToSwitchSource('demo'))) return;
    app.data = demoData(); app.mode = 'demo'; app.demoTerms = new Map([[dataTermKey(app.data), app.data]]); app.termKey = null; app.unlocked = new Set(); app.rev++; app.ui = resetUi(app.ui); app.ui.ttDate = '2026-11-23'; app.ui.absDate = '2026-11-26'; location.hash = startHash(); render();
  },
  'goto-setup': async () => { app.recalled = await recallFolder().catch(() => null); location.hash = '#/setup'; render(); },
  'pick-folder': async ({ d }) => {
    let dir; try { dir = await pickFolder(); } catch (err) { if (err.name !== 'AbortError') problem(`無法開啟資料夾：${err.message}`); return; }
    await useFolder(dir, { fresh: app.mode === 'demo', intent: d.intent });
  },
  // 第 21 項：學期選單、開新學期提示、精靈、解除唯讀
  'term-menu': () => { app.ui.termMenu = !app.ui.termMenu; render(); if (app.ui.termMenu) document.querySelector('.term-pop .term-item.on, .term-pop .term-item')?.focus(); },
  'term-open': async ({ d }) => { await openTerm(d.key); },
  'term-new': async () => { await openTermWizard(); },
  'term-later': () => {
    const next = termPrompt(curTerm(), termKeys(), todayIso())?.next ?? ''; change((data) => { data.settings.termSnooze = { next, until: snoozeUntil(todayIso()) }; }); toast('兩週後再提示；頁首「學期」選單隨時可以開始新學期');
  },
  // 解除唯讀要確認兩次：第一下換成「再按一次確定」，第二下換成「最後一次確定」，第三下才解除
  'term-unlock': () => {
    const stage = app.ui.armed === 'term-unlock' ? 1 : app.ui.armed === 'term-unlock-2' ? 2 : 0;
    if (stage < 2) { app.ui.armed = stage ? 'term-unlock-2' : 'term-unlock'; render(); document.querySelector('[data-action="term-unlock"]')?.focus(); return; }
    app.ui.armed = ''; app.unlocked.add(curTerm()); render(); toast(`${curTerm()} 已解除唯讀，這次可以修改；重新打開後又會唯讀`);
  },
  'term-unlock-cancel': () => { app.ui.armed = ''; render(); },
  'tab-takeover': async () => { await takeOverEditing(); },
  'tw-backdrop': ({ t, e }) => { if (e.target === t) { app.ui.termWiz = null; app.ui.termWizBase = null; render(); } },
  'tw-cancel': () => { app.ui.termWiz = null; app.ui.termWizBase = null; render(); },
  'tw-next': () => { app.ui.termWiz.step = 2; render(); document.getElementById('tw-title')?.focus(); },
  'tw-back': () => { app.ui.termWiz.step = 1; render(); },
  'tw-create': async () => { await createTerm(); },
  'folder-change': async () => {
    app.ui.stepMenu = false;
    let dir; try { dir = await pickFolder(); } catch (err) { if (err.name !== 'AbortError') problem(`無法開啟資料夾：${err.message}`); render(); return; }
    render(); await askFolderSwitch(dir);
  },
  'folder-apply': async ({ d }) => { await switchFolder(d.how); },
  'folder-cancel': () => { closeFolderAsk(); },
  'folder-backdrop': ({ t, e }) => { if (e.target === t) closeFolderAsk(); },
  'use-recalled': async () => { await useFolder(app.recalled, { fresh: app.mode === 'demo' }); },
  'regrant': async () => { if (await app.store.ensurePermission(true)) { await app.saver.flush(); } },
  'manual-new': async () => {
    if (!(await okToSwitchSource('manual-new'))) return;
    app.data = emptyData(); app.ui = resetUi(app.ui); app.mode = 'manual'; app.termKey = null; app.manualDirty = 0; app.manualDownloaded = false; app.rev++; location.hash = '#/classes'; render();
  },
  'manual-download': () => {
    downloadData(app.data, { filename: termFileName(curTerm()), appVersion: ENGINE_VERSION }); app.manualDirty = 0; app.manualDownloaded = true; render();
  },
  'export-backup': () => { downloadData(app.data, { filename: `0學分資料-${curTerm()}-備份-${todayIso()}.json`, appVersion: ENGINE_VERSION }); },
};

export const workspaceChange = {
  'tw-year': ({ t }) => { app.ui.termWiz.year = t.value.trim(); app.ui.termWiz.roster = null; render(); },
  'tw-term': ({ t }) => { app.ui.termWiz.term = t.value; app.ui.termWiz.roster = null; render(); },
  'tw-roster': ({ t }) => { app.ui.termWiz.roster = t.checked; render(); },
  'manual-open': async ({ t }) => {
    const f = t.files?.[0]; if (!f) return;
    t.value = '';
    if (!(await okToSwitchSource('manual-open'))) return;
    try { app.data = loadData(await readDataFile(f)); app.ui = resetUi(app.ui); app.mode = 'manual'; app.termKey = null; app.manualDirty = 0; app.manualDownloaded = false; app.rev++; location.hash = startHash(); render(); showMigration(app.data); }
    catch (err) { problem(err.message); }
  },
};
