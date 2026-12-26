// 匯入防呆：選錯檔、空檔、太大、壞的 XML 實體、異常 zip
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importers } from '../src/index.js';
import { checkImportFile, MAX_IMPORT_BYTES } from '../src/import/filecheck.js';
import { openZip } from '../src/import/zip.js';
import { decodeEntities } from '../src/import/xml.js';

const bytes = (...a) => Uint8Array.from(a);
const ZIP = bytes(0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0);
const OLE = bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
const text = (s) => new TextEncoder().encode(s);
const chk = (kind, name, head, size = 1000) => checkImportFile(kind, { name, size, head });

test('課表／調課單：舊版 .doc 提示另存 .docx；非 Word 檔說明要選什麼', () => {
  assert.match(chk('tt', '課表.doc', OLE), /另存新檔.*\.docx/);
  assert.equal(chk('mv', '調課單.pdf', text('%PDF-1.7')), null, '文字型 PDF 可匯入');
  assert.match(chk('mv', '調課單.txt', text('hello')), /不是 Word 文件/);
  assert.equal(chk('tt', '課表.docx', ZIP), null);
});

test('缺曠檔：.xlsx（zip）要說明只支援 .xls；非 .xls 提示', () => {
  assert.match(chk('att', '缺曠.xlsx', ZIP), /只支援.*\.xls/);
  assert.match(chk('att', '缺曠.csv', text('a,b,c')), /不是 \.xls/);
  assert.equal(chk('att', '缺曠.xls', OLE), null);
});

test('行事曆：開頭必須是 BEGIN:VCALENDAR（容許 BOM）', () => {
  assert.equal(chk('ics', 'a.ics', text('BEGIN:VCALENDAR\r\nVERSION:2.0')), null);
  assert.equal(chk('ics', 'a.ics', text('\ufeffBEGIN:VCALENDAR')), null);
  assert.match(chk('ics', 'a.ics', text('hello')), /BEGIN:VCALENDAR/);
  assert.match(chk('ics', 'a.docx', ZIP), /不是行事曆/);
});

test('空檔與過大檔案', () => {
  assert.match(chk('tt', 'x.docx', ZIP, 0), /空檔案/);
  assert.match(chk('tt', 'x.docx', ZIP, MAX_IMPORT_BYTES + 1), /太大/);
});

test('decodeEntities：超出範圍的數字實體照原樣保留，不丟錯', () => {
  assert.equal(decodeEntities('a&#99999999;b'), 'a&#99999999;b');
  assert.equal(decodeEntities('&#xD800;'), '&#xD800;');
  assert.equal(decodeEntities('&#65;&#x42;&amp;'), 'AB&');
});

test('zip：項目數過多或宣告解壓後過大時直接拒絕', () => {
  // 手工組一個只有中央目錄的 zip：1 個項目、宣告 usize = 500 MB
  const name = text('word/document.xml');
  const cd = new Uint8Array(46 + name.length);
  const dv = new DataView(cd.buffer);
  dv.setUint32(0, 0x02014b50, true);
  dv.setUint16(10, 8, true);
  dv.setUint32(24, 500 * 1024 * 1024, true);
  dv.setUint16(28, name.length, true);
  cd.set(name, 46);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(10, 1, true);
  ev.setUint32(12, cd.length, true);
  ev.setUint32(16, 0, true);
  const zip = new Uint8Array(cd.length + eocd.length);
  zip.set(cd); zip.set(eocd, cd.length);
  assert.throws(() => openZip(zip), /解壓後超過/);
});

test('importers 匯出 checkImportFile', () => {
  assert.equal(typeof importers.checkImportFile, 'function');
});
