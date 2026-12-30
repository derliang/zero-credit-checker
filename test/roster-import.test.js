// 名單檔匯入：.xlsx、.csv、Word 表格。讀不準的列要列出來，不猜。全部使用虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeXlsx } from './helpers/xlsx-builder.js';
import { docx, p, tbl } from './helpers/docx-builder.js';
import { parseRosterFile, checkImportFile } from '../src/import/index.js';
import { rosterFileCandidates, defaultRosterChoice, addRoster, kindOfFile } from '../app/importbatch.js';
import { emptyData, newClass } from '../app/model.js';
import { importDialog } from '../app/views/importview.js';
import { freshUi } from '../app/ui.js';

const names = (roster) => roster.classes.map((c) => [c.name, c.students.map((s) => `${s.seat ?? ''}:${s.studentNo}:${s.name}`)]);
/** 各班並排：班名在學號欄上方，座號、姓名的標題格是空的 */
const blocks = () => [{
  name: '高一',
  rows: [
    ['高一甲', '', '', '類組', '帳號', '高一乙', '', '', '類組', '帳號'],
    ['900001', 1, '王小明', '', 'a@example.test', '900101', 1, '李大同', '', 'b@example.test'],
    ['900002', 2, '陳小華', '', 'c@example.test', '900102', 2, { v: '張轉出', struck: true }, '', ''],
    ['900003', 3, '林美麗', '', '', '900103', 3, '', '', ''],
  ],
}];

test('各班並排版面：座號、姓名看內容判斷；刪除線、缺姓名列出來；帳號不讀', async () => {
  const r = await parseRosterFile(makeXlsx(blocks()));
  assert.deepEqual(names(r), [
    ['高一甲', ['1:900001:王小明', '2:900002:陳小華', '3:900003:林美麗']],
    ['高一乙', ['1:900101:李大同']],
  ]);
  assert.equal(r.problems.length, 2);
  assert.match(r.problems[0].where, /第 3 列（高一乙）/);
  assert.match(r.problems[0].reason, /刪除線/);
  assert.match(r.problems[1].reason, /900103 沒有姓名/);
  assert.doesNotMatch(JSON.stringify(r), /example\.test/);
});

test('一般清單：班級欄、合併儲存格只有第一列有班名、國中部略過、隱藏列與重複學號列出來', async () => {
  const r = await parseRosterFile(makeXlsx([{
    name: '名單',
    rows: [
      ['班級', '座號', '學號', '姓名'],
      ['高二甲班', 1, '900001', '王小明'],
      ['', 2, '900002', '陳小華'],
      ['', 3, '900001', '重複人'],
      ['', 4, '900004', '藏起來'],
      ['初三甲', 1, '900201', '國中生'],
      ['301', 1, '900301', '看不懂班'],
      ['合計', '', '', ''],
    ],
    hiddenRows: [4],
  }, { name: '本學期更新歷程', rows: [['序', '日期', '異動方式', '備註'], [1, '115.06.29', '轉出', '高二甲 5號']] }]));
  assert.deepEqual(names(r), [['高二甲班', ['1:900001:王小明', '2:900002:陳小華']]]);
  assert.match(r.problems.map((x) => x.reason).join('；'), /重複.*隱藏的列.*認不出是哪一班/);
  assert.ok(r.notes.some((n) => /異動紀錄/.test(n)));
  assert.ok(r.notes.some((n) => /國中部/.test(n)));
});

test('CSV、定位字元文字檔、Big5、Word 表格', async () => {
  const enc = (s) => new TextEncoder().encode(s);
  const csv = await parseRosterFile(enc('\ufeff班級,座號,學號,姓名\r\n高一甲,1,900001,"王,小明"\r\n高一甲,x,900002,陳小華\r\n'));
  assert.deepEqual(names(csv), [['高一甲', ['1:900001:王,小明']]]);
  assert.match(csv.problems[0].reason, /座號「x」看不懂/);
  const tsv = await parseRosterFile(enc('座號\t姓名\n1\t王小明\n'));
  assert.deepEqual(names(tsv), [[null, ['1::王小明']]]);
  // Big5 的「座號,姓名\n1,王」
  const big5 = await parseRosterFile(Uint8Array.from([0xae, 0x79, 0xb8, 0xb9, 0x2c, 0xa9, 0x6d, 0xa6, 0x57, 0x0a, 0x31, 0x2c, 0xa4, 0xfd]));
  assert.deepEqual(names(big5), [[null, ['1::王']]]);
  const word = await parseRosterFile(docx(p('高三甲班學生名單') + tbl([['座號', '學號', '姓名'], ['1', '900001', '王小明']])));
  assert.deepEqual(names(word), [['高三甲班', ['1:900001:王小明']]]);
  await assert.rejects(() => parseRosterFile(Uint8Array.from([1, 0, 2, 0, 0, 0])), /看不懂這個檔案的格式/);
});

test('加入名單：已在名單的人不重複；沒寫班名的加到目前班級；預設全部班級都勾', async () => {
  const data = emptyData();
  const a = newClass('高一甲班');
  a.students = [{ id: 's1', seat: 1, studentNo: '900001', name: '王小明' }];
  data.classes = [a];
  data.currentClassId = a.id;
  const roster = await parseRosterFile(makeXlsx(blocks()));
  const { groups, skipped } = rosterFileCandidates(data, roster);
  assert.deepEqual(groups.map((g) => [g.name, g.students.length]), [['高一甲班', 2], ['高一乙', 1]]);
  assert.deepEqual(skipped.map((s) => s.reason), ['same_no']);
  // 有多少資料就檢核多少：名冊上的班全勾
  assert.deepEqual(defaultRosterChoice(data, groups), groups.map((g) => g.key));
  assert.deepEqual(defaultRosterChoice(emptyData(), groups), groups.map((g) => g.key));
  assert.equal(addRoster(data, groups, ['高一甲']), 2);
  assert.equal(data.classes[0].students.length, 3);
  assert.equal(data.classes.length, 1);

  const plain = await parseRosterFile(new TextEncoder().encode('座號,姓名\n9,新同學\n'));
  assert.deepEqual(rosterFileCandidates(data, plain).groups.map((g) => [g.name, g.unnamed]), [['高一甲班', true]]);
  assert.deepEqual(rosterFileCandidates(emptyData(), plain).skipped.map((s) => s.reason), ['no_class']);
});

test('預覽對話框：列出讀不準的列與重複的人，有全選', async () => {
  const app = { data: emptyData(), ui: { ...freshUi(), imp: { roster: { ...await parseRosterFile(makeXlsx(blocks())), fileName: '名冊.xlsx' } } } };
  const html = String(importDialog(app));
  // 全校版：還沒有任何班時，名冊的班預設全勾（清單第 1 項「預設全校」）
  assert.match(html, /data-action="roster-apply" >|data-action="roster-apply"(?! disabled)/);
  assert.match(html, /data-action="roster-all" data-value=""/);
  // 讀不準只算勾選的班（設計稿第二份第 26 項）：一班都不勾時不列
  app.ui.impRoster = [];
  assert.doesNotMatch(String(importDialog(app)), /無法辨識、沒有匯入的列/);
  assert.match(String(importDialog(app)), /data-action="roster-apply" disabled/);
  app.ui.impRoster = ['高一甲'];
  assert.match(String(importDialog(app)), /加入 3 位學生/);
  app.ui.impRoster = ['高一乙'];
  assert.match(String(importDialog(app)), /無法辨識、沒有匯入的列/);
});

test('檔案檢查與分類：名單收 Excel、文字檔；圖片說明不做 OCR；認不出的 .xlsx 不當成缺曠檔', async () => {
  assert.equal(checkImportFile('roster', { name: 'a.xlsx', size: 10, head: makeXlsx(blocks()).slice(0, 8) }), null);
  assert.match(checkImportFile('roster', { name: 'a.jpg', size: 10, head: new Uint8Array(8) }), /OCR/);
  const file = (name, bytes) => ({ name, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
  assert.equal(await kindOfFile(file('名冊.xlsx', makeXlsx(blocks()))), 'roster');
  assert.equal(await kindOfFile(file('別的.xlsx', makeXlsx([{ name: 'A', rows: [['標題'], ['內容']] }]))), null);
  assert.equal(await kindOfFile(file('名單.csv', new TextEncoder().encode('座號,姓名\n1,王小明\n'))), 'roster');
});
