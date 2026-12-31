// 重現報表（#329，虛構資料）：下載時記下的資料與數字，日後重算要一模一樣；有差異要列得出來。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { demoData } from './helpers/demo-fixture.js';
import { buildProof, replayProof, hashText, sourcesOf, findByPrint, proofLabel } from '../app/proof.js';
import { saveProof, listProofs, loadProofData, saveOriginal, checkOriginals, clearArchive, ORIGINAL_DIR, PROOF_DIR } from '../app/proofstore.js';

const TODAY = '2026-11-30';

/** 記憶體裡的資料夾（File System Access API 用到的部分） */
function fakeDir() {
  const files = new Map();
  const dirs = new Map();
  const missing = () => Object.assign(new Error('not found'), { name: 'NotFoundError' });
  return {
    files, dirs,
    async getDirectoryHandle(name, { create } = {}) {
      if (!dirs.has(name)) { if (!create) throw missing(); dirs.set(name, fakeDir()); }
      return dirs.get(name);
    },
    async getFileHandle(name, { create } = {}) {
      if (!files.has(name) && !create) throw missing();
      return {
        async createWritable() { let next; return { async write(c) { next = c; }, async close() { files.set(name, next); } }; },
        async getFile() {
          const c = files.get(name);
          const bytes = typeof c === 'string' ? new TextEncoder().encode(c) : new Uint8Array(c);
          return { async text() { return new TextDecoder().decode(bytes); }, async arrayBuffer() { return bytes.slice().buffer; } };
        },
      };
    },
    async removeEntry(name) { if (!files.delete(name) && !dirs.delete(name)) throw missing(); },
    async *entries() {
      for (const name of files.keys()) yield [name, { kind: 'file' }];
      for (const name of dirs.keys()) yield [name, { kind: 'directory' }];
    },
  };
}

const spec = (data, extra = {}) => ({ kind: 'evidence', label: '缺課明細表', mode: 'broad', variant: 'noExclusion', scopes: [{ classId: data.classes[0].id }], today: TODAY, ...extra });
const make = (data, extra) => buildProof(data, spec(data, extra), { now: new Date('2026-11-30T06:20:00Z'), version: '9.9.9', term: '115-1' });

test('同一份資料重算：欄位全部相同、指紋相同', () => {
  const data = demoData();
  const { record, dataText } = make(data);
  assert.ok(record.figures[0].rows.length > 0);
  const out = replayProof(record, JSON.parse(dataText));
  assert.deepEqual(out.diffs, []);
  assert.deepEqual(out.failed, []);
  assert.ok(out.sameFingerprint);
  assert.equal(out.fields, record.figures[0].rows.length * 4);
});

test('之後改了目前資料不影響重現（用的是當時存下的那份）', () => {
  const data = demoData();
  const { record, dataText } = make(data);
  data.classes[0].students.length = 1;
  assert.deepEqual(replayProof(record, JSON.parse(dataText)).diffs, []);
});

test('報表上的數字和重算不同：列出欄位與判定有沒有改變', () => {
  const data = demoData();
  const { record, dataText } = make(data);
  const row = record.figures[0].rows.find((r) => r[5] > 0);
  row[5] += 1;
  const out = replayProof(record, JSON.parse(dataText));
  assert.deepEqual(out.diffs.map((d) => d.field), ['缺課節數', '缺課比例']);
  assert.equal(out.verdictChanged, false);
  row[6] = row[6] === 'reached' ? 'safe' : 'reached';
  assert.equal(replayProof(record, JSON.parse(dataText)).verdictChanged, true);
});

test('只記指定的學生與科目；清單名稱寫得出是誰', () => {
  const data = demoData();
  const st = data.classes[0].students[0];
  const subject = make(data).record.figures[0].rows.find((r) => r[0] === st.id)[3];
  const scopes = [{ classId: data.classes[0].id, pairs: [[st.id, subject]] }];
  const { record } = make(data, { scopes });
  assert.equal(record.figures[0].rows.length, 1);
  assert.equal(proofLabel(data, '缺課明細表', scopes), `缺課明細表・${data.classes[0].name} ${st.seat} 號 ${st.name}・${subject}`);
  assert.equal(proofLabel(data, '全校總表', scopes, { school: true }), '全校總表');
});

test('找指紋：至少 8 碼，空白與大小寫不計', () => {
  const records = [{ prints: [{ sha256: 'abcdef0123456789' }] }];
  assert.equal(findByPrint(records, ' ABCD EF01 ').length, 1);
  assert.equal(findByPrint(records, 'abcd').length, 0);
  assert.equal(findByPrint(records, '00000000').length, 0);
});

test('資料夾：相同資料只存一份；清單新的在前；資料被改過會擋下', async () => {
  const dir = fakeDir();
  const data = demoData();
  for (const at of ['2026-11-30T06:20:00Z', '2026-12-01T06:20:00Z']) {
    const { record, dataText } = buildProof(data, spec(data), { now: new Date(at), version: '9.9.9' });
    record.dataHash = await hashText(dataText);
    await saveProof(dir, record, dataText);
  }
  const sub = dir.dirs.get(PROOF_DIR);
  assert.equal([...sub.files.keys()].filter((n) => n.startsWith('資料-')).length, 1);
  const list = await listProofs(dir);
  assert.equal(list.length, 2);
  assert.ok(list[0].at > list[1].at);
  assert.deepEqual(replayProof(list[0], await loadProofData(dir, list[0])).diffs, []);
  const dataFile = [...sub.files.keys()].find((n) => n.startsWith('資料-'));
  sub.files.set(dataFile, `${sub.files.get(dataFile)} `);
  await assert.rejects(loadProofData(dir, list[0]), /被改過/);
  sub.files.delete(dataFile);
  await assert.rejects(loadProofData(dir, list[0]), /不見了/);
});

test('原始檔封存：內容相同只留一份，缺的與被改過的分開列', async () => {
  const dir = fakeDir();
  const bytes = new TextEncoder().encode('虛構的缺曠檔');
  const sha256 = await saveOriginal(dir, { kind: 'att', name: '缺曠/明細.csv', bytes });
  await saveOriginal(dir, { kind: 'att', name: '另一個名字.csv', bytes });
  const sub = dir.dirs.get(ORIGINAL_DIR);
  assert.equal(sub.files.size, 1);
  const sources = sourcesOf({ attendance: { imports: [{ fileName: '缺曠明細.csv', parser: { sha256 } }, { fileName: '沒有的.csv', parser: { sha256: 'f'.repeat(64) } }] } });
  let got = await checkOriginals(dir, sources);
  assert.deepEqual([got.ok.length, got.missing.length, got.changed.length], [1, 1, 0]);
  sub.files.set([...sub.files.keys()][0], new TextEncoder().encode('改過了'));
  got = await checkOriginals(dir, sources);
  assert.deepEqual([got.ok.length, got.missing.length, got.changed.length], [0, 1, 1]);
});

test('換時區、隔幾個月重算結果相同（含預排請假）', () => {
  const data = demoData();
  const cls = data.classes[0];
  const { record } = make(data);
  const row = record.figures[0].rows[0];
  cls.absences.push({ id: 'proof-future', studentId: row[0], date: '2026-12-15', period: 1, type: 'absent' });
  const made = make(data);
  const script = `
    import { replayProof } from ${JSON.stringify(new URL('../app/proof.js', import.meta.url).href)};
    let text = ''; process.stdin.on('data', (c) => { text += c; });
    process.stdin.on('end', () => { const { record, dataText } = JSON.parse(text); const out = replayProof(record, JSON.parse(dataText)); process.stdout.write(JSON.stringify({ diffs: out.diffs, same: out.sameFingerprint })); });`;
  for (const TZ of ['Asia/Taipei', 'America/Los_Angeles', 'Pacific/Kiritimati']) {
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], { input: JSON.stringify(made), env: { ...process.env, TZ }, cwd: fileURLToPath(new URL('..', import.meta.url)) });
    assert.deepEqual(JSON.parse(out), { diffs: [], same: true }, TZ);
  }
});

test('舊學期唯讀時仍能重現報表、看規則紀錄與匯出規則清單（只讀不改資料）', async () => {
  const { readOnlySafe } = await import('../app/terms.js');
  for (const a of ['proof-run', 'proof-find', 'proof-find-clear', 'proof-close', 'proof-backdrop', 'proof-file', 'proof-originals', 'rules-export', 'rule-log', 'rule-dlg-close']) assert.ok(readOnlySafe(a), a);
  for (const a of ['rule-ask', 'rule-apply', 'rules-file']) assert.ok(!readOnlySafe(a), a);
});

test('整批刪除勾了才清：只刪本程式寫的檔，別的檔與資料檔留著', async () => {
  const dir = fakeDir();
  const { record, dataText } = make(demoData());
  record.dataHash = await hashText(dataText);
  await saveProof(dir, record, dataText);
  await saveOriginal(dir, { kind: 'attendance', name: '虛構缺曠.xls', bytes: new Uint8Array([1, 2, 3]) });
  dir.files.set('0學分資料-115-1.json', '{}');
  dir.dirs.get(ORIGINAL_DIR).files.set('我自己的筆記.txt', 'x');
  assert.equal(await clearArchive(dir), 3);
  assert.equal(dir.dirs.has(PROOF_DIR), false);
  assert.deepEqual([...dir.dirs.get(ORIGINAL_DIR).files.keys()], ['我自己的筆記.txt']);
  assert.ok(dir.files.has('0學分資料-115-1.json'));
  assert.equal(await clearArchive(dir), 0);
});
