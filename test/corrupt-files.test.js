// 損壞的匯入檔（#316）：ZIP 驗 CRC-32 與長度、.xls 共用字串表越界給中文訊息、非預期錯誤包成中文。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importers } from '../src/index.js';
import { openZip } from '../src/import/zip.js';
import { importError } from '../src/import/common.js';
import { readXls } from '../src/attendance/xls.js';
import { parseAttendanceFile } from '../src/attendance/import.js';
import { importDialog } from '../app/views/importview.js';
import { makeZip, docx, p, timetableTable } from './helpers/docx-builder.js';
import { makeXlsx } from './helpers/xlsx-builder.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow, isoToSerial } from './helpers/xls-builder.js';

const CJK = /[\u4e00-\u9fff]/;
const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };
const rows = [ATTENDANCE_HEADER];
for (let i = 1; i <= 8; i++) rows.push(attendanceRow({ seat: i, no: `91500${i}`, name: `虛構生${i}`, date: `2026-09-0${i}`, cells: { 1: '曠', 3: '事', 5: '病' } }));

/** 固定種子的亂數（mulberry32） */
function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 隨機翻一個位元，重複 n 次：回傳「讀出不同、但沒有報錯」的次數與非中文的錯誤 */
async function flip(bytes, read, { n = 600, seed = 316 } = {}) {
  const rnd = random(seed);
  const good = JSON.stringify(await read(bytes));
  let silent = 0;
  const foreign = [];
  for (let k = 0; k < n; k++) {
    const bad = Uint8Array.from(bytes);
    const at = Math.floor(rnd() * bad.length);
    bad[at] ^= 1 << Math.floor(rnd() * 8);
    try {
      if (JSON.stringify(await read(bad)) !== good) silent++;
    } catch (err) {
      const { message } = importError(err);
      if (!CJK.test(message)) foreign.push(`${at}: ${err.name} ${message}`);
    }
  }
  return { silent, foreign };
}

const quiet = async (fn) => {
  const { error } = console;
  console.error = () => {};
  try { return await fn(); } finally { console.error = error; }
};

test('缺曠 .xlsx 位元翻轉：沒有「讀出不同、但沒有報錯」', async () => {
  const bytes = makeXlsx([{ name: '缺曠', rows: rows.map((r) => r.map((v) => v ?? '')) }]);
  const read = async (b) => { const a = await parseAttendanceFile(b, { fileName: 'a.xlsx' }); return a.preview.records; };
  const { silent, foreign } = await quiet(() => flip(bytes, read));
  assert.equal(silent, 0);
  assert.deepEqual(foreign, []);
});

test('課表 .docx 位元翻轉：沒有「讀出不同、但沒有報錯」', async () => {
  const bytes = docx(p('一一五學年度第一學期領域課程表　高一甲班　導師：王測試') + timetableTable({ 1: { 1: '國語文|甲老師', 2: '英語文|乙老師' }, 2: { 1: '數學|丙老師' } }));
  const read = async (b) => (await importers.parseTimetableDocx(b, { semester: SEM })).classes;
  const { silent, foreign } = await quiet(() => flip(bytes, read));
  assert.equal(silent, 0);
  assert.deepEqual(foreign, []);
});

test('損壞的 .xls 一律是中文訊息（BIFF5、BIFF8）', async () => {
  for (const biff of [5, 8]) {
    const bytes = buildXls([{ name: '缺曠', rows }], { biff });
    const { foreign } = await quiet(() => flip(bytes, async (b) => readXls(b).sheets.map((s) => s.rows)));
    assert.deepEqual(foreign, [], `BIFF${biff}`);
  }
});

test('ZIP：內容和目錄的檢查碼或長度不符就報錯（stored 與 deflate）', async () => {
  for (const compress of [false, true]) {
    const good = makeZip({ 'a.txt': '虛構內容虛構內容' }, { compress });
    assert.equal(await openZip(good).readText('a.txt'), '虛構內容虛構內容');
    const bad = Uint8Array.from(good);
    const central = bad.length - 22 - 46 - 'a.txt'.length;
    bad[central + 16] ^= 1;   // 目錄裡的 CRC-32
    await assert.rejects(openZip(bad).read('a.txt'), /檢查碼不符/);
    const short = Uint8Array.from(good);
    short[central + 24] ^= 1;   // 目錄裡的解壓後長度
    await assert.rejects(openZip(short).read('a.txt'), /檢查碼不符/);
  }
});

test('非預期的 TypeError／RangeError 換成中文，原文留在細節；畫面可展開', () => {
  const x = importError(new TypeError("Cannot read properties of undefined (reading 'length')"));
  assert.match(x.message, /檔案可能損毀/);
  assert.match(x.detail, /TypeError: Cannot read/);
  assert.deepEqual(importError(new Error('檔案內容損毀')), { message: '檔案內容損毀', detail: '' });
  assert.deepEqual(importError(new TypeError('ZIP 資料必須是 ArrayBuffer 或 Uint8Array')).detail, '');
  const page = String(importDialog({ data: {}, ui: { imp: { error: `無法讀取「a.xls」：${x.message}`, detail: x.detail, kind: 'att' } } }));
  assert.match(page, /<details class="small"><summary>技術細節<\/summary>TypeError/);
});

test('.xls 共用字串表：分段照常讀；筆數多於實際內容時說明損毀，不丟 TypeError', () => {
  const plain = buildXls([{ name: '缺曠', rows }], { biff: 8 });
  const split = buildXls([{ name: '缺曠', rows }], { biff: 8, sstChunk: 20 });
  assert.deepEqual(readXls(split).sheets[0].rows, readXls(plain).sheets[0].rows);
  for (const bytes of [plain, split]) {
    const bad = Uint8Array.from(bytes);
    const at = bad.findIndex((v, i) => v === 0xfc && bad[i + 1] === 0 && bad[i + 2] > 8);
    bad[at + 4 + 4] += 1;   // 不重複字串數比實際多一個
    assert.throws(() => readXls(bad), /共用字串表/);
  }
});
