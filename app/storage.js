// 本機儲存：資料只存在使用者選的資料夾（File System Access API，Chrome／Edge 電腦版）。
// 不支援的瀏覽器改用「手動存檔」：開啟／下載 JSON 檔。
// 瀏覽器內部儲存（IndexedDB）只記住「是哪個資料夾」的授權代號，不放任何資料。

export const DATA_FILE = '0學分資料.json';   // 舊版：一個資料夾一份（第 21 項起改成一學期一份，打開時自動轉換）
/** 第 21 項：學期檔名 0學分資料-115-1.json */
export const termFileName = (key) => `0學分資料-${key}.json`;
const TERM_FILE_RE = /^0學分資料-(\d{2,3}-[12])\.json$/;
/** 檔名是學期檔就回傳學期代號（115-1），否則 null */
export function termOfFile(name) {
  const m = TERM_FILE_RE.exec(String(name ?? ''));
  return m ? m[1] : null;
}
/** 學期代號由新到舊排序（115-2 在 115-1 前面） */
export function sortTermKeys(keys) {
  const n = (k) => { const [y, t] = k.split('-').map(Number); return y * 10 + t; };
  return [...new Set(keys)].sort((a, b) => n(b) - n(a));
}
export const BACKUP_DIR = '備份';
export const FORMAT = 'zero-credit-checker';
export const SCHEMA_VERSION = 1;
export const DEFAULT_KEEP_BACKUPS = 10;
/** 最近幾份之外，每天第一份另外保留的天數 */
export const DAILY_BACKUP_DAYS = 14;
export const DEFAULT_BACKUP_INTERVAL_MS = 10 * 60 * 1000;
/** 設定頁可以選的保留份數、天數；只能比預設多，改壞也不會比原來少 */
export const BACKUP_KEEP_CHOICES = Object.freeze([DEFAULT_KEEP_BACKUPS, 20, 30, 50]);
export const BACKUP_DAY_CHOICES = Object.freeze([DAILY_BACKUP_DAYS, 30, 60, 90]);

const atLeast = (value, floor) => (Number.isInteger(Number(value)) && Number(value) > floor ? Number(value) : floor);
/** 一份資料的備份保留設定；沒改過就是預設 */
export const retentionOf = (data) => ({ keep: atLeast(data?.settings?.backupKeep, DEFAULT_KEEP_BACKUPS), days: atLeast(data?.settings?.backupDays, DAILY_BACKUP_DAYS) });
/** 資料檔內容裡的保留設定；讀不懂就當預設 */
function retentionOfText(text) {
  try { return retentionOf(unwrap(text).data); } catch { return retentionOf(null); }
}

/** 這個瀏覽器能不能直接存到資料夾 */
export function supportsFolderAccess(g = globalThis) {
  return typeof g.showDirectoryPicker === 'function';
}

/** 包成存檔格式 */
export function wrap(data, { now = new Date(), appVersion = '' } = {}) {
  return { format: FORMAT, schemaVersion: SCHEMA_VERSION, savedAt: now.toISOString(), appVersion, data };
}

/** 讀存檔文字並檢查格式；錯誤時丟出中文訊息 */
export function unwrap(text) {
  let obj;
  try { obj = JSON.parse(text); } catch { throw new Error('檔案不是有效的 JSON，可能已損壞。'); }
  if (!obj || obj.format !== FORMAT) throw new Error('這不是 0 學分檢核小幫手的存檔檔案。');
  if (!Number.isInteger(obj.schemaVersion) || obj.schemaVersion > SCHEMA_VERSION) {
    throw new Error(`存檔版本 ${obj.schemaVersion} 比程式新，請更新程式後再開啟。`);
  }
  if (!obj.data || typeof obj.data !== 'object' || Array.isArray(obj.data)) throw new Error('存檔裡沒有資料。');
  return obj;
}

/** 存檔文字：不縮排（30 班缺曠時檔案小約 3.8 倍，寫入、讀回比對與備份都比較快）；舊的縮排檔照樣能讀 */
export function serialize(data, opts) {
  return JSON.stringify(wrap(data, opts));
}

function pad(n) { return String(n).padStart(2, '0'); }
/** 備份檔名：0學分資料-20261205-160233.json（本地時間）；學期檔的備份帶學期：0學分資料-115-1-20261205-160233.json */
export function backupName(d, term = null) {
  return `0學分資料-${term ? `${term}-` : ''}${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.json`;
}
const BACKUP_RE = /^0學分資料-(?:(\d{2,3}-[12])-)?\d{8}-\d{6}\.json$/;
/** 備份檔屬於哪個學期；舊版（不帶學期）回傳 null，不是備份檔回傳 undefined */
export function termOfBackup(name) {
  const m = BACKUP_RE.exec(String(name ?? ''));
  return m ? m[1] ?? null : undefined;
}
/** 舊版存檔轉成學期檔時，原檔留在備份資料夾的檔名（不會被自動清掉） */
export const legacyBackupName = (d) => `0學分資料-轉換前-${backupName(d).slice(6)}`;

async function writeText(dir, name, text) {
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();   // 瀏覽器先寫暫存檔，close 時才一次取代，不會留下寫一半的檔案
  await w.write(text);
  await w.close();
  return fh;
}

async function readText(dir, name) {
  const fh = await dir.getFileHandle(name);
  const f = await fh.getFile();
  return f.text();
}

/** 資料夾存放：讀、寫、備份 */
export class FolderStore {
  constructor(dirHandle, { file = DATA_FILE, keepBackups = DEFAULT_KEEP_BACKUPS, backupIntervalMs = DEFAULT_BACKUP_INTERVAL_MS, now = () => new Date(), appVersion = '' } = {}) {
    this.dir = dirHandle;
    this.file = file;                      // 這個存放讀寫的檔名（學期檔或舊版單一檔）
    this.term = termOfFile(file);          // 學期代號；舊版單一檔為 null
    this.keepBackups = keepBackups;
    this.backupIntervalMs = backupIntervalMs;
    this.now = now;
    this.appVersion = appVersion;
    this.lastBackupAt = null;
    this.lastText = undefined;   // 這個分頁上次讀到或寫入的內容；undefined＝還沒讀過，null＝讀過但沒有檔案
  }

  get name() { return this.dir.name; }

  /** 確認（必要時要求）讀寫權限。request=false 時只查詢，不跳出詢問。 */
  async ensurePermission(request = true) {
    const opts = { mode: 'readwrite' };
    if (typeof this.dir.queryPermission !== 'function') return true;
    if ((await this.dir.queryPermission(opts)) === 'granted') return true;
    if (!request) return false;
    return (await this.dir.requestPermission(opts)) === 'granted';
  }

  /** 讀取資料；資料夾內沒有存檔時回傳 null */
  async load() {
    const text = await this.readCurrent();
    this.lastText = text;
    return text === null ? null : unwrap(text).data;
  }

  /** 磁碟上目前的資料檔內容；沒有檔案時回傳 null */
  async readCurrent() {
    try { return await readText(this.dir, this.file); } catch (e) {
      if (e && e.name === 'NotFoundError') return null;
      throw e;
    }
  }

  /**
   * 存檔：先備份、再寫入、讀回驗證。
   * 備份的是「寫入前」磁碟上的資料檔：每次開頁後第一次寫入、以及距上次備份超過間隔時，
   * 先把目前的資料檔複製到「備份」子資料夾，避免改壞的內容蓋掉唯一的一份舊資料。
   * 磁碟上的內容和這個分頁上次讀寫的不同（另一個分頁或另一台電腦存過）時一定先備份，並回傳 conflict＝備份檔名供畫面提示。
   */
  async save(data) {
    const now = this.now();
    const disk = await this.readCurrent();
    let changed = !!disk && this.lastText !== undefined && disk !== this.lastText;
    const due = this.lastBackupAt === null || now - this.lastBackupAt >= this.backupIntervalMs;
    // 保留份數取「磁碟上」和「要存的」兩邊較大的：剛調小的那一次存檔不刪，下一次才照新的數字清
    let name = disk && (due || changed) ? await this.backup(disk, now, retentionOf(data)) : null;
    // 寫入前再讀一次：讀和寫之間又有人存過（另一台電腦）就連那一份也備份，不直接蓋掉
    const latest = await this.readCurrent();
    if (latest && latest !== disk) {
      name = await this.backup(latest, now, retentionOf(data));
      changed = true;
    }
    const text = serialize(data, { now, appVersion: this.appVersion });
    await writeText(this.dir, this.file, text);
    const back = await readText(this.dir, this.file);
    this.lastText = back;
    if (back !== text) throw new Error('存檔後讀回的內容不一致，請改用「下載備份」。');
    return { savedAt: now, ...(changed ? { conflict: name } : {}) };
  }

  /**
   * 把磁碟上目前的資料檔原樣複製一份到「備份」（還原備份、刪除班級前也會強制呼叫）。
   * 資料夾裡還沒有資料檔時不備份，回傳 null；否則回傳備份檔名。
   */
  async backupCurrent(now = this.now()) {
    const text = await this.readCurrent();
    if (!text) return null;   // 第一次存檔：沒有舊檔可備份，下次寫入再備份
    return this.backup(text, now);
  }

  async backup(text, now = this.now(), incoming = retentionOf(null)) {
    const bdir = await this.dir.getDirectoryHandle(BACKUP_DIR, { create: true });
    // 同一秒內備份兩次（兩個分頁輪流存）：往後找沒用過的時間，不蓋掉前一份
    const used = new Set(await this.listBackups());
    let at = now;
    while (used.has(backupName(at, this.term))) at = new Date(at.getTime() + 1000);
    const name = backupName(at, this.term);
    await writeText(bdir, name, text);
    this.lastBackupAt = now;
    const onDisk = retentionOfText(text);
    await this.pruneBackups(bdir, { keep: Math.max(onDisk.keep, incoming.keep), days: Math.max(onDisk.days, incoming.days) });
    return name;
  }

  async listBackups() {
    let bdir;
    try { bdir = await this.dir.getDirectoryHandle(BACKUP_DIR); } catch { return []; }
    const names = [];
    // 只列這個學期的備份（舊版單一檔就列不帶學期的）：清理時不會刪到別學期的備份
    for await (const [name, h] of bdir.entries()) if (h.kind === 'file' && termOfBackup(name) === this.term) names.push(name);
    return names.sort().reverse();   // 新的在前（檔名即時間）
  }

  /** 留最近幾份；更早的每天留第一份保留幾天（連續操作一兩小時就會用完最近幾份）。預設 keepBackups 份、DAILY_BACKUP_DAYS 天 */
  async pruneBackups(bdir, retention = retentionOf(null)) {
    const keep = retention.keep > DEFAULT_KEEP_BACKUPS ? Math.max(retention.keep, this.keepBackups) : this.keepBackups;
    const days = Math.max(retention.days, DAILY_BACKUP_DAYS);
    const names = await this.listBackups();
    const dayOf = (n) => n.slice(-20, -12);   // …-20261205-160233.json
    const limit = new Date(this.now());
    limit.setDate(limit.getDate() - days);
    const oldest = dayOf(backupName(limit));
    const firstOfDay = new Map(names.map((n) => [dayOf(n), n]));   // 新的在前，最後寫入的就是當天最早那份
    for (const name of names.slice(keep)) {
      if (dayOf(name) > oldest && firstOfDay.get(dayOf(name)) === name) continue;
      await bdir.removeEntry(name);
    }
  }

  async loadBackup(name) {
    if (termOfBackup(name) === undefined) throw new Error('備份檔名不正確。');
    const bdir = await this.dir.getDirectoryHandle(BACKUP_DIR);
    return unwrap(await readText(bdir, name)).data;
  }
}

// ---- 學期檔（第 21 項）----

/** 資料夾裡有哪些學期檔（新的在前），以及有沒有舊版單一檔 */
export async function listTermFiles(dir) {
  const keys = [];
  let legacy = false;
  for await (const [name, h] of dir.entries()) {
    if (h.kind !== 'file') continue;
    if (name === DATA_FILE) legacy = true;
    const k = termOfFile(name);
    if (k) keys.push(k);
  }
  return { keys: sortTermKeys(keys), legacy };
}

/**
 * 舊版單一檔轉成學期檔：原檔先複製到「備份／0學分資料-轉換前-….json」，寫入學期檔並讀回確認，最後才刪掉原檔。
 * 那個學期的檔已經存在就不覆蓋，只把舊檔移到備份（避免兩份打架）。任何一步失敗就丟錯，原檔不動。
 */
export async function migrateLegacyFile(dir, key, { now = new Date() } = {}) {
  const text = await readText(dir, DATA_FILE);
  unwrap(text);   // 壞掉的檔不轉
  const bdir = await dir.getDirectoryHandle(BACKUP_DIR, { create: true });
  await writeText(bdir, legacyBackupName(now), text);
  if ((await readText(bdir, legacyBackupName(now))) !== text) throw new Error('舊存檔備份後讀回不一致');
  const file = termFileName(key);
  let exists = true;
  try { await dir.getFileHandle(file); } catch { exists = false; }
  if (!exists) {
    await writeText(dir, file, text);
    if ((await readText(dir, file)) !== text) throw new Error('轉成學期檔後讀回不一致');
  }
  await dir.removeEntry(DATA_FILE);
  return { file, existed: exists };
}

/**
 * 自動儲存：資料一變動就排程，停止變動 delay 毫秒後寫入。
 * onStatus({ state: 'idle'|'pending'|'saving'|'saved'|'needs-permission'|'error', savedAt?, error? })
 */
export class AutoSaver {
  constructor(store, { delay = 800, onStatus = () => {}, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id) } = {}) {
    this.store = store;
    this.delay = delay;
    this.onStatus = onStatus;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.timer = null;
    this.pending = null;     // 尚未寫入的最新資料
    this.running = null;     // 進行中的寫入
    this.dirty = false;
    this.changedDuringWrite = false;
  }

  schedule(data) {
    this.pending = data;
    this.dirty = true;
    if (this.running) this.changedDuringWrite = true;
    this.onStatus({ state: 'pending' });
    if (this.timer) this.clearTimer(this.timer);
    this.timer = this.setTimer(() => { this.timer = null; this.flush(); }, this.delay);
  }

  /** 立刻寫入目前待存的資料（關閉頁面前、手動按存檔時用） */
  async flush() {
    if (this.timer) { this.clearTimer(this.timer); this.timer = null; }
    if (this.running) await this.running;          // 一次只寫一個
    if (this.pending === null) return;
    const data = this.pending;
    this.pending = null;
    this.running = (async () => {
      try {
        if (!(await this.store.ensurePermission(false))) {
          this.pending = this.pending ?? data;
          this.onStatus({ state: 'needs-permission' });
          return;
        }
        this.onStatus({ state: 'saving' });
        const { savedAt, conflict } = await this.store.save(data);
        if (this.pending === null) this.dirty = false;
        this.onStatus({ state: 'saved', savedAt, ...(conflict ? { conflict } : {}) });
      } catch (error) {
        this.pending = this.pending ?? data;           // 留著，下次再試
        this.onStatus({ state: 'error', error });
      }
    })();
    try { await this.running; } finally { this.running = null; }
    if (this.changedDuringWrite) {
      // 寫入期間又有新變動：排下一次。失敗或等待授權時不自動重試，避免一直跳錯。
      this.changedDuringWrite = false;
      if (this.timer) this.clearTimer(this.timer);
      this.timer = this.setTimer(() => { this.timer = null; this.flush(); }, this.delay);
    }
  }
}

// ---- 未存的修改 ----

/**
 * 還沒存下來的修改：手動存檔模式是還沒下載的修改數；資料夾模式是還沒寫入（含寫入失敗、等待授權）時為 1；範例模式不存檔，算 0。
 * @param {{ mode: string|null, saver?: AutoSaver|null, manualDirty?: number }} app
 */
export function unsavedCount({ mode, saver = null, manualDirty = 0 } = {}) {
  if (mode === 'manual') return manualDirty || 0;
  if (mode === 'folder') return saver?.dirty ? 1 : 0;
  return 0;
}

/**
 * 換資料來源（從空白開始、開啟存檔、試用範例）前要不要再按一次確認：
 * 有未存的修改，而且這次不是對同一個動作的第二次按下時要確認。
 */
export function needsSwitchConfirm(app, kind) {
  return unsavedCount(app) > 0 && (app.ui?.confirmSource ?? '') !== kind;
}

// ---- 手動存檔（不支援資料夾的瀏覽器）----

/** 下載存檔：產生檔案並觸發下載 */
export function downloadData(data, { filename = DATA_FILE, doc = globalThis.document, appVersion = '' } = {}) {
  const blob = new Blob([serialize(data, { appVersion })], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = doc.createElement('a');
  a.href = url; a.download = filename;
  doc.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 讀取使用者選的存檔檔案（File 物件） */
export async function readDataFile(file) {
  return unwrap(await file.text()).data;
}

// ---- 記住資料夾（只存授權代號，不存資料）----

const IDB_NAME = 'zero-credit-checker';
const IDB_STORE = 'handles';
const IDB_KEY = 'dataFolder';

function idb(g = globalThis) {
  return new Promise((resolve, reject) => {
    const req = g.indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbDo(mode, fn) {
  const db = await idb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, mode);
      const req = fn(tx.objectStore(IDB_STORE));
      tx.oncomplete = () => resolve(req && req.result);
      tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}
export const rememberFolder = (handle) => idbDo('readwrite', (s) => s.put(handle, IDB_KEY));
export const recallFolder = () => idbDo('readonly', (s) => s.get(IDB_KEY)).then((h) => h ?? null);
export const forgetFolder = () => idbDo('readwrite', (s) => s.delete(IDB_KEY));

/** 讓使用者選資料夾。只回傳代號；決定要用它了才由呼叫端 rememberFolder（按取消不能改掉下次開啟的資料夾） */
export async function pickFolder(g = globalThis) {
  return g.showDirectoryPicker({ id: 'zero-credit-data', mode: 'readwrite', startIn: 'documents' });
}
