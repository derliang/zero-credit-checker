// 兩個分頁開同一個資料夾（Issue #323）：一次只讓一個分頁編輯（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FolderStore, AutoSaver, BACKUP_DIR } from '../app/storage.js';
import { EditLock, editKey } from '../app/tablock.js';
import { readOnlySafe } from '../app/terms.js';
import { readOnlyBar } from '../app/views/termview.js';

/** 模擬資料夾；onBackup 用來在「讀完到寫入之間」插進另一次寫入 */
class Dir {
  constructor(name = '資料') { this.name = name; this.files = new Map(); this.dirs = new Map(); this.onWrite = null; }
  async getFileHandle(name, { create } = {}) {
    if (!this.files.has(name)) { if (!create) throw Object.assign(new Error('x'), { name: 'NotFoundError' }); this.files.set(name, ''); }
    return { kind: 'file', getFile: async () => ({ text: async () => this.files.get(name) }), createWritable: async () => { let b = ''; return { write: async (t) => { b += t; }, close: async () => { this.files.set(name, b); this.onWrite?.(name); } }; } };
  }
  async getDirectoryHandle(name, { create } = {}) {
    if (!this.dirs.has(name)) { if (!create) throw Object.assign(new Error('x'), { name: 'NotFoundError' }); this.dirs.set(name, new Dir(name)); }
    return this.dirs.get(name);
  }
  async *entries() { for (const n of this.files.keys()) yield [n, { kind: 'file' }]; }
  async removeEntry(n) { this.files.delete(n); }
}

/** 模擬 Web Locks（ifAvailable、排隊、放棄排隊） */
function fakeLocks() {
  const held = new Set();
  const queue = new Map();
  const run = (key, cb) => {
    held.add(key);
    return Promise.resolve(cb({ name: key })).finally(() => { held.delete(key); queue.get(key)?.shift()?.(); });
  };
  return {
    request(key, opts, cb) {
      if (!held.has(key)) return run(key, cb);
      if (opts.ifAvailable) return Promise.resolve(cb(null));
      return new Promise((resolve, reject) => {
        const list = queue.get(key) ?? queue.set(key, []).get(key);
        const go = () => resolve(run(key, cb));
        list.push(go);
        opts.signal?.addEventListener('abort', () => { list.splice(list.indexOf(go), 1); reject(new Error('abort')); });
      });
    },
  };
}
/** 模擬 BroadcastChannel：自己送的自己收不到 */
function fakeBus() {
  const all = [];
  return () => {
    const ch = { onmessage: null, postMessage: (data) => { for (const o of all) if (o !== ch) queueMicrotask(() => o.onmessage?.({ data })); } };
    all.push(ch);
    return ch;
  };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
function tabs(options = {}) {
  const locks = fakeLocks(), join = fakeBus(), seen = [];
  const a = new EditLock({ locks, channel: join(), ...options });
  const b = new EditLock({ locks, channel: join(), onSaved: (k) => seen.push(k) });
  return { a, b, seen };
}

test('第二個分頁拿不到編輯權；第一個分頁存檔後它收到通知、讀得到新內容', async () => {
  const dir = new Dir();
  const storeA = new FolderStore(dir), storeB = new FolderStore(dir);
  const key = editKey(storeA);
  assert.equal(key, editKey(storeB));
  const { a, b, seen } = tabs();
  assert.equal(await a.claim(key), true);
  assert.equal(await b.claim(key), false);
  await storeA.save({ v: 1 });
  b.saved(key);            // 沒有編輯權的分頁發不出通知
  a.saved(key);
  await tick();
  assert.deepEqual(seen, [key]);
  assert.deepEqual(await storeB.load(), { v: 1 });
});

test('不同學期檔各自編輯，不互相擋；換檔後放掉原來的', async () => {
  const dir = new Dir();
  const k1 = editKey(new FolderStore(dir, { file: '0學分資料-115-1.json' }));
  const k2 = editKey(new FolderStore(dir, { file: '0學分資料-115-2.json' }));
  const { a, b } = tabs();
  assert.equal(await a.claim(k1), true);
  assert.equal(await b.claim(k2), true);
  b.release(k2); await tick();
  await a.claim(k2); a.keepOnly(k2); await tick();
  assert.equal(await b.claim(k1), true);
});

test('交出編輯權：持有者先把還沒寫入的寫完才放手，接手的讀到最新內容', async () => {
  const dir = new Dir();
  const storeA = new FolderStore(dir), storeB = new FolderStore(dir);
  const key = editKey(storeA);
  const saver = new AutoSaver(storeA, { setTimer: () => 1, clearTimer: () => {} });
  const { a, b } = tabs({ onYield: async () => { await saver.flush(); return !saver.dirty; } });
  await a.claim(key);
  saver.schedule({ v: '還沒寫入' });
  assert.equal(await b.takeOver(key), true);
  assert.deepEqual(await storeB.load(), { v: '還沒寫入' });
  await tick();
  assert.equal(await a.claim(key), false, '原來的分頁不能再拿回');
});

test('交不出來或沒回應：接手失敗，編輯權留在原分頁', async () => {
  const key = 'zcc:x/y';
  const busy = tabs({ onYield: async () => false, timeout: 5000 });
  await busy.a.claim(key);
  assert.equal(await busy.b.takeOver(key), false);
  assert.ok(busy.a.held.has(key));

  const locks = fakeLocks();
  const silent = new EditLock({ locks, channel: null });
  const asker = new EditLock({ locks, channel: null, timeout: 10 });
  await silent.claim(key);
  assert.equal(await asker.takeOver(key), false);
  silent.release(key); await tick();
  assert.equal(await asker.takeOver(key), true, '對方關掉後就能接手');
});

test('沒有 Web Locks 的瀏覽器：照舊可以編輯', async () => {
  const lock = new EditLock({ locks: null, channel: null });
  assert.equal(await lock.claim('k'), true);
  assert.equal(await lock.takeOver('k'), true);
});

test('讀和寫之間另一邊又存了一次：那一份也備份，不直接蓋掉', async () => {
  const dir = new Dir();
  let t = new Date(2026, 11, 1, 9).getTime();
  const open = () => new FolderStore(dir, { now: () => new Date(t) });
  const a = open(); await a.load(); await a.save({ v: '原本' });
  const b = open(); await b.load();
  const bdir = await dir.getDirectoryHandle(BACKUP_DIR, { create: true });
  t += 1000;
  bdir.onWrite = () => { bdir.onWrite = null; dir.files.set(a.file, JSON.stringify({ format: 'zero-credit-checker', schemaVersion: 1, data: { v: '同時存的' } })); };
  const out = await b.save({ v: 'B' });
  assert.ok(out.conflict);
  assert.deepEqual(await b.loadBackup(out.conflict), { v: '同時存的' });
});

test('唯讀分頁的提示列有「改由這裡編輯」，而且那顆按鈕不會被停用', () => {
  const bar = String(readOnlyBar({ cur: '115-1', newest: '115-1', readOnly: true, unlocked: false, otherTab: true }));
  assert.match(bar, /另一個分頁正在編輯，這裡只能看/);
  assert.match(bar, /data-action="tab-takeover">改由這裡編輯/);
  assert.ok(readOnlySafe('tab-takeover'));
});
