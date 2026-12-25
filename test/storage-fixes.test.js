// 儲存的邊界情況：兩個分頁互蓋、備份保留、太新或損壞的存檔（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FolderStore, AutoSaver, BACKUP_DIR, DATA_FILE, unwrap, wrap } from '../app/storage.js';
import { normalizeData, emptyData, DATA_VERSION } from '../app/model.js';
import { openZip } from '../src/import/zip.js';
import { docx, p } from './helpers/docx-builder.js';

/** 模擬資料夾 */
class Dir {
  constructor(name = '資料') { this.name = name; this.files = new Map(); this.dirs = new Map(); }
  async getFileHandle(name, { create } = {}) {
    if (!this.files.has(name)) { if (!create) throw Object.assign(new Error('x'), { name: 'NotFoundError' }); this.files.set(name, ''); }
    return { kind: 'file', getFile: async () => ({ text: async () => this.files.get(name) }), createWritable: async () => { let b = ''; return { write: async (t) => { b += t; }, close: async () => { this.files.set(name, b); } }; } };
  }
  async getDirectoryHandle(name, { create } = {}) {
    if (!this.dirs.has(name)) { if (!create) throw Object.assign(new Error('x'), { name: 'NotFoundError' }); this.dirs.set(name, new Dir(name)); }
    return this.dirs.get(name);
  }
  async *entries() { for (const n of this.files.keys()) yield [n, { kind: 'file' }]; }
  async removeEntry(n) { this.files.delete(n); }
}

test('兩個分頁開同一個資料夾：後存的先把對方的內容備份再寫，並通知畫面', async () => {
  const dir = new Dir();
  let t = new Date(2026, 11, 1, 9).getTime();
  const open = () => new FolderStore(dir, { now: () => new Date(t) });
  const a = open(); await a.load(); await a.save({ v: '原本' });
  const b = open(); await b.load();
  t += 1000; assert.equal((await b.save({ v: 'B' })).conflict, undefined);
  t += 1000;
  const seen = [];
  const saver = new AutoSaver(a, { onStatus: (s) => seen.push(s), setTimer: () => 1, clearTimer: () => {} });
  a.lastBackupAt = new Date(t);   // 還在備份間隔內，平常不會備份
  saver.schedule({ v: 'A' }); await saver.flush();
  const name = seen.at(-1).conflict;
  assert.ok(name);
  assert.deepEqual((await a.loadBackup(name)), { v: 'B' });
  t += 1000; assert.equal((await a.save({ v: 'A2' })).conflict, undefined, '自己接著存不算');
});

test('備份：同一秒的兩份不互蓋；近幾份之外每天第一份留 14 天', async () => {
  const dir = new Dir();
  let t = 0;
  const s = new FolderStore(dir, { now: () => new Date(t), keepBackups: 3 });
  t = new Date(2026, 11, 1, 9).getTime();
  assert.notEqual(await s.backup('一'), await s.backup('二'));
  for (let day = 2; day <= 20; day++) for (const h of [9, 10, 11, 12]) { t = new Date(2026, 11, day, h).getTime(); await s.backup(`${day}-${h}`); }
  const names = [...dir.dirs.get(BACKUP_DIR).files.keys()].sort();
  assert.deepEqual(names.slice(-4).map((n) => n.slice(6, 17)), ['20261220-09', '20261220-10', '20261220-11', '20261220-12']);
  assert.deepEqual(names.slice(0, -3).map((n) => n.slice(6, 17)), Array.from({ length: 14 }, (_, i) => `202612${String(7 + i).padStart(2, '0')}-09`));
});

test('比程式新的資料版本：拒絕開啟，不會默默降版', () => {
  assert.throws(() => normalizeData({ ...emptyData(), dataVersion: DATA_VERSION + 1 }), /較新版的程式/);
  assert.equal(normalizeData({ ...emptyData() }).dataVersion, DATA_VERSION);
});

test('損壞的存檔：中文說明，不當成空資料', () => {
  assert.throws(() => unwrap(JSON.stringify(wrap([]))), /沒有資料/);
  for (const bad of [{ classes: {} }, { classes: [null] }, { classes: [{ name: '甲', students: {} }] }, { school: [] }, { attendance: { imports: 'x' } }, { semester: 'x' }]) {
    assert.throws(() => normalizeData({ dataVersion: DATA_VERSION, ...bad }), /存檔內容不完整/, JSON.stringify(bad));
  }
});

test('壓縮內容損毀的 Word 檔：說明檔案損毀', async () => {
  const bytes = new Uint8Array(await docx(p('虛構內容'.repeat(200))));
  const name = new TextEncoder().encode('word/document.xml');
  const at = bytes.findIndex((_, i) => name.every((c, k) => bytes[i + k] === c));
  assert.ok(at > 0);
  bytes[at + name.length] = 0x07;   // 壓縮資料的第一個位元組改成不存在的區塊種類
  await assert.rejects(() => openZip(bytes).readText('word/document.xml'), /檔案內容損毀/);
});
