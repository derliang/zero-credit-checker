// #317：.xls／.xlsx 讀取器裡真實檔案會走到、之前沒有測試的路徑。內容全部虛構，答案手寫。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readXls } from '../src/attendance/xls.js';
import { openCfb } from '../src/attendance/cfb.js';
import { readXlsx } from '../src/import/xlsx.js';
import { buildCfb } from './helpers/xls-builder.js';
import { makeZip } from './helpers/docx-builder.js';

const u16 = (v) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
const f64 = (v) => [...new Uint8Array(new Float64Array([v]).buffer)];
const rec = (id, data) => [...u16(id), ...u16(data.length), ...data];
const wide = (s) => [...s].flatMap((c) => u16(c.charCodeAt(0)));
const bof = (type) => rec(0x0809, [...u16(0x0600), ...u16(type), 0, 0, 0, 0, ...u32(0), ...u32(6)]);
const eof = rec(0x000a, []);
const at = (r, c) => [...u16(r), ...u16(c), ...u16(15)];

/** 一張工作表的 BIFF8 活頁簿；globals＝放在全域區的其他紀錄（SST） */
function book(cells, globals = []) {
  const name = [3, 1, ...wide('工作表')];
  const head = [...bof(0x0005), ...rec(0x0042, u16(1200))];
  const pos = head.length + (4 + 6 + name.length) + globals.length + eof.length;
  return new Uint8Array([...head, ...rec(0x0085, [...u32(pos), 0, 0, ...name]), ...globals, ...eof, ...bof(0x0010), ...cells, ...eof]);
}
const rows = (cells, globals) => readXls(buildCfb('Workbook', book(cells, globals))).sheets[0].rows;

/** RK：帶小數的浮點（最低位元＝要除以 100，次低位元＝整數） */
const rkFloat = (v, div = false) => {
  const hi = new DataView(new Float64Array([div ? v * 100 : v]).buffer).getUint32(4, true);
  return u32(((hi & 0xfffffffc) | (div ? 1 : 0)) >>> 0);
};
const rkInt = (v, div = false) => u32(((v << 2) | 2 | (div ? 1 : 0)) >>> 0);

test('.xls：RK 浮點與除以 100、MULRK', () => {
  const out = rows([
    ...rec(0x027e, [...at(0, 0), ...rkFloat(46000.5)]),
    ...rec(0x027e, [...at(0, 1), ...rkFloat(1.25, true)]),
    ...rec(0x027e, [...at(0, 2), ...rkInt(1234, true)]),
    ...rec(0x027e, [...at(0, 3), ...rkInt(-5)]),
    ...rec(0x00bd, [...u16(1), ...u16(1), ...u16(15), ...rkInt(7), ...u16(15), ...rkFloat(0.5), ...u16(15), ...rkInt(9), ...u16(3)]),
  ]);
  assert.deepEqual(out, [[46000.5, 1.25, 12.34, -5], [null, 7, 0.5, 9]]);
});

test('.xls：公式快取結果（數字、字串、布林、錯誤）、BOOLERR、RSTRING', () => {
  const special = (type, value = 0) => [type, 0, value, 0, 0, 0, 0xff, 0xff];
  const formula = (r, c, result) => rec(0x0006, [...at(r, c), ...result, ...u16(0), ...u32(0), ...u16(0)]);
  const out = rows([
    ...formula(0, 0, f64(46000)),
    ...formula(0, 1, special(0)), ...rec(0x0207, [...u16(2), 1, ...wide('虛構')]),
    ...formula(0, 2, special(1, 1)),
    ...formula(0, 3, special(2, 7)),
    ...rec(0x0205, [...at(0, 4), 1, 0]),
    ...rec(0x0205, [...at(0, 5), 0x2a, 1]),
    ...rec(0x00d6, [...at(0, 6), ...u16(2), 0, 0x41, 0x42, ...u16(0)]),
    ...rec(0x0207, [...u16(1), 0, 0x78]),   // 沒有對應公式的 STRING：略過
  ]);
  assert.deepEqual(out, [[46000, '虛構', true, null, true, null, 'AB']]);
});

test('.xls：工作表裡的內嵌子資料流（圖表等）整段略過', () => {
  const label = (r, text) => rec(0x0204, [...at(r, 0), ...u16(text.length), 0, ...text.split('').map((c) => c.charCodeAt(0))]);
  const out = rows([
    ...label(0, 'A'),
    ...bof(0x0020), ...label(5, 'X'), ...bof(0x0020), ...eof, ...label(6, 'Y'), ...eof,
    ...label(1, 'B'),
  ]);
  assert.deepEqual(out, [['A'], ['B']]);
});

test('.xls：共用字串帶格式區段與延伸資料', () => {
  const sst = rec(0x00fc, [
    ...u32(3), ...u32(3),
    ...u16(2), 0x09, ...u16(2), ...wide('甲班'), ...new Array(8).fill(0),
    ...u16(2), 0x04, ...u32(5), 0x41, 0x42, ...new Array(5).fill(0),
    ...u16(1), 0x01, ...wide('乙'),
  ]);
  const cell = (c, i) => rec(0x00fd, [...at(0, c), ...u32(i)]);
  assert.deepEqual(rows([...cell(0, 0), ...cell(1, 1), ...cell(2, 2)], sst), [['甲班', 'AB', '乙']]);
});

test('.xls：超過約 7 MB 的檔走 DIFAT，內容完整', () => {
  const data = new Uint8Array(7_500_000);
  for (let i = 0; i < data.length; i += 4093) data[i] = i % 251;
  data[data.length - 1] = 7;
  const file = buildCfb('Workbook', data);
  assert.ok(new DataView(file.buffer).getUint32(0x2c, true) > 109, '要真的用到 DIFAT');
  const read = openCfb(file).read('Workbook');
  assert.equal(Buffer.compare(Buffer.from(read.subarray(0, data.length)), Buffer.from(data)), 0);
});

test('.xls：小於 4 KB 的資料流放在 mini stream', () => {
  const data = Uint8Array.from({ length: 200 }, (_, i) => i);
  // 磁區 0＝FAT、1＝目錄、2＝mini FAT、3＝mini stream；200 位元組佔 4 個 64 位元組小磁區
  const file = new Uint8Array(512 * 5);
  const put = (o, bytes) => file.set(bytes, o);
  const END = 0xfffffffe;
  put(0, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  put(0x1e, u16(9)); put(0x20, u16(6)); put(0x2c, u32(1)); put(0x30, u32(1)); put(0x38, u32(4096)); put(0x3c, u32(2)); put(0x44, u32(END));
  for (let i = 0; i < 109; i++) put(0x4c + i * 4, u32(i ? 0xffffffff : 0));
  const sectorOf = (n) => 512 * (n + 1);
  put(sectorOf(0), [0xfffffffd, END, END, END, ...new Array(124).fill(0xffffffff)].flatMap(u32));
  const entry = (i, name, type, start, size) => {
    const o = sectorOf(1) + i * 128;
    put(o, wide(name)); put(o + 64, u16((name.length + 1) * 2)); file[o + 66] = type; put(o + 116, u32(start)); put(o + 120, u32(size));
  };
  entry(0, 'Root Entry', 5, 3, 256);
  entry(1, 'Workbook', 2, 0, data.length);
  put(sectorOf(2), [1, 2, 3, END, ...new Array(124).fill(0xffffffff)].flatMap(u32));
  put(sectorOf(3), data);
  assert.deepEqual([...openCfb(file).read('Workbook')], [...data]);
});

test('.xlsx：分段文字接起來，任一段有刪除線就記下那一格', async () => {
  const run = (t, strike) => `<r>${strike ? '<rPr><strike/></rPr>' : '<rPr><b/></rPr>'}<t xml:space="preserve">${t}</t></r>`;
  const off = '<r><rPr><strike val="0"/></rPr><t>丁</t></r>';
  const zip = makeZip({
    'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="虛構" sheetId="1" r:id="r1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="worksheets/s1.xml"/></Relationships>',
    'xl/sharedStrings.xml': `<sst><si>${run('甲', false)}${run('乙', true)}<rPh><t>注音</t></rPh></si><si>${run('丙', false)}${off}</si></sst>`,
    'xl/worksheets/s1.xml': `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is>${run('戊', true)}</is></c><c r="D1" t="inlineStr"><is>${run(' ', true)}${run('己', false)}</is></c></row></sheetData></worksheet>`,
  });
  const [sheet] = (await readXlsx(zip)).sheets;
  assert.deepEqual(sheet.rows, [['甲乙', '丙丁', '戊', ' 己']]);
  assert.deepEqual([...sheet.struck], ['0,0', '0,2']);
});
