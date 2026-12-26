// 換資料夾（Issue #146）：決定之前不寫任何東西、覆蓋前先備份、空資料夾才建立（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FolderStore, serialize, DATA_FILE, BACKUP_DIR } from '../app/storage.js';
import { dataSummary, readFolder, applyFolderChoice } from '../app/folder.js';
import { folderDialog, folderPopover, savedText } from '../app/views/folderview.js';
import { setupView } from '../app/views/setup.js';
import { emptyData, normalizeData } from '../app/model.js';
import { demoData } from '../app/demo.js';

class Dir {
  constructor(name) { this.name = name; this.files = new Map(); this.dirs = new Map(); this.failWrites = false; }
  async getFileHandle(name, { create = false } = {}) {
    if (!this.files.has(name)) { if (!create) throw Object.assign(new Error('not found'), { name: 'NotFoundError' }); this.files.set(name, ''); }
    const dir = this;
    return {
      getFile: async () => ({ text: async () => dir.files.get(name) }),
      createWritable: async () => { let buf = ''; return { write: async (s) => { if (dir.failWrites) throw new Error('磁碟已滿'); buf += s; }, close: async () => { dir.files.set(name, buf); } }; },
    };
  }
  async getDirectoryHandle(name, { create = false } = {}) {
    if (!this.dirs.has(name)) { if (!create) throw Object.assign(new Error('not found'), { name: 'NotFoundError' }); this.dirs.set(name, new Dir(name)); }
    return this.dirs.get(name);
  }
  async *entries() { for (const n of this.files.keys()) yield [n, { kind: 'file' }]; }
  async removeEntry(name) { this.files.delete(name); }
}

const named = (schoolName) => normalizeData({ ...emptyData(), settings: { ...emptyData().settings, schoolName } });
const withFile = (name, data, at = new Date(2026, 2, 20, 16, 40)) => {
  const dir = new Dir(name);
  dir.files.set(DATA_FILE, serialize(data, { now: at }));
  return dir;
};
const backups = (dir) => [...(dir.dirs.get(BACKUP_DIR)?.files.keys() ?? [])];
const blank = () => named('空白');

test('讀另一個資料夾：只讀不寫；沒有資料檔回傳 null；壞掉的檔案丟出訊息', async () => {
  const dir = withFile('雲端', named('那邊'));
  const before = dir.files.get(DATA_FILE);
  const there = await readFolder(new FolderStore(dir));
  assert.equal(there.data.settings.schoolName, '那邊');
  assert.ok(there.savedAt);
  assert.equal(dir.files.get(DATA_FILE), before);
  assert.equal(backups(dir).length, 0);
  assert.equal(await readFolder(new FolderStore(new Dir('空的'))), null);
  const bad = new Dir('壞的'); bad.files.set(DATA_FILE, '{ 不是 JSON');
  await assert.rejects(readFolder(new FolderStore(bad)), /JSON/);
});

test('載入那裡的資料：回傳那邊的內容，不改動那邊的檔案', async () => {
  const dir = withFile('雲端', named('那邊'));
  const before = dir.files.get(DATA_FILE);
  const out = await applyFolderChoice(new FolderStore(dir), 'load', { current: named('這邊'), blank });
  assert.equal(out.data.settings.schoolName, '那邊');
  assert.equal(dir.files.get(DATA_FILE), before);
});

test('用目前的覆蓋那裡：原檔先進備份，再寫入目前資料', async () => {
  const dir = withFile('雲端', named('那邊'));
  const before = dir.files.get(DATA_FILE);
  await applyFolderChoice(new FolderStore(dir), 'overwrite', { current: named('這邊'), blank });
  assert.equal(JSON.parse(dir.files.get(DATA_FILE)).data.settings.schoolName, '這邊');
  assert.equal(backups(dir).length, 1);
  assert.equal(dir.dirs.get(BACKUP_DIR).files.get(backups(dir)[0]), before);
});

test('空資料夾：搬過去寫目前資料、建立新資料寫空白；選完才出現的檔案不覆蓋', async () => {
  const moved = new Dir('新的');
  await applyFolderChoice(new FolderStore(moved), 'move', { current: named('這邊'), blank });
  assert.equal(JSON.parse(moved.files.get(DATA_FILE)).data.settings.schoolName, '這邊');
  const fresh = new Dir('新的');
  const out = await applyFolderChoice(new FolderStore(fresh), 'blank', { current: named('這邊'), blank });
  assert.equal(out.data.settings.schoolName, '空白');
  // 雲端硬碟在按下之前同步進來一份
  for (const how of ['move', 'blank']) {
    const dir = withFile('雲端', named('剛同步'));
    const before = dir.files.get(DATA_FILE);
    await assert.rejects(applyFolderChoice(new FolderStore(dir), how, { current: named('這邊'), blank }), /剛剛出現了資料檔/);
    assert.equal(dir.files.get(DATA_FILE), before);
  }
});

test('寫不進去時丟出錯誤，呼叫端留在原資料夾', async () => {
  const dir = new Dir('唯讀'); dir.failWrites = true;
  await assert.rejects(applyFolderChoice(new FolderStore(dir), 'move', { current: named('這邊'), blank }), /磁碟已滿/);
});

test('摘要：只算 0 學分檢核對象；沒有缺曠紀錄時 through 為空字串', () => {
  assert.deepEqual(dataSummary(emptyData()), { classes: 0, students: 0, through: '' });
  const s = dataSummary(demoData());
  assert.ok(s.classes >= 1 && s.students >= s.classes);
});

test('對話框：有資料時比較兩邊、標出較新者、三個按鈕；空資料夾兩張卡片；沒有要問就不畫', () => {
  const side = { classes: 1, students: 30, through: '2026-03-13' };
  const out = String(folderDialog({ kind: 'has', name: '雲端', from: '原本', here: { ...side, savedAt: '2026-03-13T01:05:00Z' }, there: { ...side, savedAt: '2026-03-20T08:40:00Z' } }));
  assert.match(out, /「雲端」裡已經有資料/);
  assert.equal(out.match(/比較新/g).length, 1);
  for (const how of ['load', 'overwrite']) assert.match(out, new RegExp(`data-how="${how}"`));
  assert.match(out, /data-action="folder-cancel"/);
  const empty = String(folderDialog({ kind: 'empty', name: '新的', from: '原本' }));
  for (const how of ['move', 'blank']) assert.match(empty, new RegExp(`data-how="${how}"`));
  assert.doesNotMatch(empty, /data-how="load"/);
  assert.equal(String(folderDialog(null)), '');
});

test('資料位置浮層：資料夾名稱、上次儲存、三個動作', () => {
  const out = String(folderPopover({ data: demoData(), store: { name: '0學分資料' } }, ''));
  assert.match(out, /資料夾「0學分資料」/);
  assert.match(out, /data-action="folder-change"/);
  assert.match(out, /data-kind="backup"/);
  assert.match(out, /data-action="export-backup"/);
  assert.equal(savedText(''), '—');
  assert.match(savedText(new Date(2026, 2, 13, 9, 5).toISOString(), '2026-03-13'), /^今天 09:05$/);
  assert.match(savedText(new Date(2026, 2, 13, 9, 5).toISOString(), '2026-03-14'), /3\/13.* 09:05/);
});

test('開始頁：沒記住資料夾時「建立新資料」是主按鈕；記住時「繼續使用」是主按鈕、引導收合', () => {
  const none = String(setupView({ data: null, mode: null, ui: {} }, { folderAccess: true }));
  assert.match(none, /btn primary" data-action="pick-folder" data-intent="new"/);
  assert.match(none, /data-intent="open"/);
  assert.doesNotMatch(none, /<details/);
  for (const ext of ['.docx', '.ics', '.xls', '學號、座號、姓名']) assert.ok(none.includes(ext), `要準備的檔案缺 ${ext}（#145）`);
  assert.doesNotMatch(none, /use-recalled/);
  const has = String(setupView({ data: null, mode: null, ui: {}, recalled: { name: '0學分資料' } }, { folderAccess: true }));
  assert.match(has, /繼續使用資料夾「0學分資料」/);
  assert.match(has, /開啟其他資料夾/);
  assert.doesNotMatch(has, /btn primary" data-action="pick-folder"/);
  assert.match(has, /<details class="card start-guide">/);
});
