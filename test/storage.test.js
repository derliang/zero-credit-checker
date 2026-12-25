// 本機儲存的測試：用記憶體模擬資料夾（虛構資料）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FolderStore, AutoSaver, unwrap, serialize, backupName, supportsFolderAccess, DATA_FILE, BACKUP_DIR, FORMAT } from '../app/storage.js';

class FakeFile {
  constructor(dir, name) { this.kind = 'file'; this.dir = dir; this.name = name; }
  async getFile() { const t = this.dir.files.get(this.name); return { text: async () => t }; }
  async createWritable() {
    let buf = ''; const dir = this.dir, name = this.name;
    return { write: async (s) => { if (dir.failWrites) throw new Error('磁碟已滿'); buf += s; }, close: async () => { dir.files.set(name, buf); dir.writes++; } };
  }
}
class FakeDir {
  constructor(name = '0學分資料') { this.kind = 'directory'; this.name = name; this.files = new Map(); this.dirs = new Map(); this.perm = 'granted'; this.writes = 0; this.failWrites = false; }
  async getFileHandle(name, { create = false } = {}) {
    if (!this.files.has(name)) { if (!create) { const e = new Error('not found'); e.name = 'NotFoundError'; throw e; } this.files.set(name, ''); }
    return new FakeFile(this, name);
  }
  async getDirectoryHandle(name, { create = false } = {}) {
    if (!this.dirs.has(name)) { if (!create) { const e = new Error('not found'); e.name = 'NotFoundError'; throw e; } this.dirs.set(name, new FakeDir(name)); }
    return this.dirs.get(name);
  }
  async *entries() { for (const n of this.files.keys()) yield [n, { kind: 'file' }]; for (const [n, d] of this.dirs) yield [n, d]; }
  async removeEntry(name) { this.files.delete(name); }
  async queryPermission() { return this.perm; }
  async requestPermission() { return this.perm; }
}

const sample = { classes: [{ id: 'c1', name: '高一甲班', students: [{ id: 's1', seat: 1, studentNo: '0001', name: '測試甲' }] }] };

test('存檔後可讀回相同資料，並有格式標記', async () => {
  const dir = new FakeDir();
  const store = new FolderStore(dir, { now: () => new Date(2026, 11, 5, 16, 2, 33) });
  assert.equal(await store.load(), null);
  await store.save(sample);
  const raw = JSON.parse(dir.files.get(DATA_FILE));
  assert.equal(raw.format, FORMAT);
  assert.equal(raw.schemaVersion, 1);
  assert.deepEqual(await store.load(), sample);
});

test('備份的是寫入前的舊檔：資料夾還沒有檔案時不備份，之後依間隔備份，保留指定份數加當天第一份', async () => {
  const dir = new FakeDir();
  let t = new Date(2026, 11, 5, 8, 0, 0).getTime();
  const store = new FolderStore(dir, { now: () => new Date(t), keepBackups: 3, backupIntervalMs: 10 * 60 * 1000 });
  await store.save(sample);                          // 第一次存檔：沒有舊檔可備份
  assert.equal((await store.listBackups()).length, 0);
  t += 60 * 1000; await store.save({ ...sample, n: 'a' });   // 先備份磁碟上的 sample 再寫
  assert.equal((await store.listBackups()).length, 1);
  t += 60 * 1000; await store.save({ ...sample, n: 'b' });   // 間隔內：不備份
  assert.equal((await store.listBackups()).length, 1);
  for (let i = 0; i < 4; i++) { t += 11 * 60 * 1000; await store.save({ ...sample, n: i }); }
  const names = await store.listBackups();
  assert.equal(names.length, 4);   // 最近 3 份＋當天第一份（2026-12-25：另留每天第一份 14 天）
  assert.equal(names[0], backupName(new Date(t)));   // 最新在前
  assert.deepEqual(await store.loadBackup(names[0]), { ...sample, n: 2 });   // 最後一次寫入前的內容
  assert.deepEqual(await store.load(), { ...sample, n: 3 });
  assert.ok(dir.dirs.has(BACKUP_DIR));
});

test('重新開頁後第一次寫入前，先備份磁碟上目前的資料（間隔內存的版本不會消失）', async () => {
  const dir = new FakeDir();
  let t = new Date(2026, 11, 15, 8, 0, 0).getTime();
  const clock = () => new Date(t);
  const s1 = new FolderStore(dir, { now: clock });
  await s1.save({ v: 1 });
  t += 5 * 60 * 1000; await s1.save({ v: 2 });      // 10 分鐘內
  t += 60 * 1000;
  const s2 = new FolderStore(dir, { now: clock });   // 重新開頁
  assert.deepEqual(await s2.load(), { v: 2 });
  await s2.save({ v: 3, students: [] });             // 第一個修改把資料清空
  const kept = await Promise.all((await s2.listBackups()).map((n) => s2.loadBackup(n)));
  assert.ok(kept.some((d) => d.v === 2), JSON.stringify(kept));
  assert.deepEqual(await s2.load(), { v: 3, students: [] });
});

test('強制備份：把目前的資料檔原樣複製到備份，之後的存檔在間隔內不重複備份', async () => {
  const dir = new FakeDir();
  let t = new Date(2026, 11, 15, 9, 0, 0).getTime();
  const store = new FolderStore(dir, { now: () => new Date(t) });
  assert.equal(await store.backupCurrent(), null);   // 還沒有資料檔
  await store.save({ v: 'old' });
  const before = dir.files.get(DATA_FILE);
  t += 60 * 1000;
  const name = await store.backupCurrent();
  assert.equal(dir.dirs.get(BACKUP_DIR).files.get(name), before);
  t += 1000; await store.save({ v: 'new' });
  assert.deepEqual(await store.listBackups(), [name]);
});

test('備份檔名用本地時間、可排序', () => {
  assert.equal(backupName(new Date(2026, 0, 9, 7, 5, 3)), '0學分資料-20260109-070503.json');
});

test('格式錯誤的檔案會給中文錯誤訊息', () => {
  assert.throws(() => unwrap('{壞掉'), /不是有效的 JSON/);
  assert.throws(() => unwrap('{"a":1}'), /不是 0 學分檢核小幫手的存檔/);
  assert.throws(() => unwrap(JSON.stringify({ format: FORMAT, schemaVersion: 99, data: {} })), /比程式新/);
  assert.deepEqual(unwrap(serialize(sample)).data, sample);
});

test('自動儲存：連續修改只寫一次最後的版本', async () => {
  const dir = new FakeDir();
  const states = [];
  const timers = [];
  const saver = new AutoSaver(new FolderStore(dir), {
    onStatus: (s) => states.push(s.state),
    setTimer: (fn) => { timers.push(fn); return timers.length; }, clearTimer: () => {},
  });
  saver.schedule({ v: 1 }); saver.schedule({ v: 2 }); saver.schedule({ v: 3 });
  await saver.flush();
  assert.equal(JSON.parse(dir.files.get(DATA_FILE)).data.v, 3);
  assert.equal(dir.files.size, 1);
  assert.equal(saver.dirty, false);
  assert.deepEqual(states.slice(-2), ['saving', 'saved']);
});

test('沒有資料夾權限時不寫入，狀態為需要重新允許，資料保留', async () => {
  const dir = new FakeDir(); dir.perm = 'prompt';
  const states = [];
  const saver = new AutoSaver(new FolderStore(dir), { onStatus: (s) => states.push(s.state), setTimer: () => 0, clearTimer: () => {} });
  saver.schedule({ v: 1 });
  await saver.flush();
  assert.equal(states.at(-1), 'needs-permission');
  assert.equal(dir.files.has(DATA_FILE), false);
  assert.equal(saver.dirty, true);
  dir.perm = 'granted';
  await saver.flush();
  assert.equal(states.at(-1), 'saved');
  assert.equal(JSON.parse(dir.files.get(DATA_FILE)).data.v, 1);
});

test('寫入失敗時回報錯誤，舊檔不被破壞，資料留待重試', async () => {
  const dir = new FakeDir();
  const store = new FolderStore(dir);
  await store.save({ v: 'old' });
  dir.failWrites = true;
  const states = [];
  const saver = new AutoSaver(store, { onStatus: (s) => states.push(s), setTimer: () => 0, clearTimer: () => {} });
  saver.schedule({ v: 'new' });
  await saver.flush();
  assert.equal(states.at(-1).state, 'error');
  assert.equal(JSON.parse(dir.files.get(DATA_FILE)).data.v, 'old');
  dir.failWrites = false;
  await saver.flush();
  assert.equal(JSON.parse(dir.files.get(DATA_FILE)).data.v, 'new');
});

test('偵測瀏覽器是否支援資料夾存取', () => {
  assert.equal(supportsFolderAccess({}), false);
  assert.equal(supportsFolderAccess({ showDirectoryPicker() {} }), true);
});

test('存檔與備份是不縮排的 JSON；舊的縮排存檔照樣能讀，讀回比對照樣通過', async () => {
  const dir = new FakeDir();
  let t = new Date(2026, 11, 15, 10, 0, 0).getTime();
  const store = new FolderStore(dir, { now: () => new Date(t) });
  dir.files.set(DATA_FILE, JSON.stringify({ format: FORMAT, schemaVersion: 1, savedAt: '', data: sample }, null, 2));   // 舊版縮排檔
  assert.deepEqual(await store.load(), sample);
  await store.save(sample);
  const text = dir.files.get(DATA_FILE);
  assert.ok(!text.includes('\n'), '資料檔不應縮排換行');
  assert.equal(text, serialize(sample, { now: new Date(t) }));
  t += 11 * 60 * 1000; await store.save({ ...sample, n: 1 });
  const [name] = await store.listBackups();
  assert.ok(!dir.dirs.get(BACKUP_DIR).files.get(name).includes('\n'));
  assert.deepEqual(await store.loadBackup(name), sample);
});
