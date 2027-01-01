// 「最終定案」按鈕：先存全校快照，存成了才定案（使用者 2027-01-01）。全部虛構資料。
import { app, reset, run } from './helpers/action-ctx.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resultsClick } from '../app/actions/results.js';
import { readyData } from './helpers/ready-final.js';

/** 只夠「寫檔」用的假資料夾；fail＝寫不進去 */
function fakeDir(fail = false) {
  const files = new Map();
  const dirs = new Map();
  return {
    files, dirs,
    async getDirectoryHandle(name) { if (!dirs.has(name)) dirs.set(name, fakeDir(fail)); return dirs.get(name); },
    async getFileHandle(name) {
      return { createWritable: async () => { let buf = ''; return { write: async (s) => { if (fail) throw new Error('磁碟已滿'); buf += s; }, close: async () => { files.set(name, buf); } }; } };
    },
    async *entries() { for (const n of files.keys()) yield [n, { kind: 'file' }]; },
  };
}

const press = async () => {
  await run(resultsClick, 'final-do');   // 第一下只換成確認
  await run(resultsClick, 'final-do');
};
function setup(dir) {
  reset(readyData());
  Object.assign(app, { mode: 'folder', store: { dir, ensurePermission: async () => true }, saver: { schedule() {} }, otherTab: false });
}

test('快照寫不進資料夾：不定案，說明沒有存成', async () => {
  setup(fakeDir(true));
  await press();
  assert.deepEqual(app.data.finals, []);
  assert.match(app.ui.problem.msg, /定案快照沒有存成功/);
});

test('快照存成了才定案；定案紀錄帶定案人、檢查碼、資料雜湊', async () => {
  const dir = fakeDir();
  setup(dir);
  await press();
  const [rec] = app.data.finals;
  assert.equal(rec.by, '承辦甲');
  assert.match(rec.check, /^[0-9a-f]{64}$/);
  const names = [...dir.dirs.get('報表存證').files.keys()];
  assert.ok(names.some((n) => n === `資料-${rec.dataHash.slice(0, 16)}.json`));
  const saved = JSON.parse(dir.dirs.get('報表存證').files.get(names.find((n) => n.startsWith('存證-'))));
  assert.deepEqual([saved.kind, saved.by, saved.check, saved.at], ['final', '承辦甲', rec.check, rec.at]);
});
