// PDF 匯入：文字型 PDF 讀成和 Word 檔相同的 blocks，讀不準就拒絕。全部使用程式合成的虛構樣本。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePdf } from './helpers/pdf-builder.js';
import { readDocx, parseTimetableDocx, parseMovesDocx, docxKindOf, checkImportFile } from '../src/import/index.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };
const TITLE = { type: 'p', text: '一一五學年度第一學期領域課程表 高一甲班 導師：王小明' };
const label = (n, from, to) => `第${n}節|${from}|${to}`;

/** 一班的課表：時間欄＋週一～五；週二第 1、2 節是合併的同一格 */
function timetablePage({ wrapped = false } = {}) {
  return [TITLE, {
    type: 'table',
    widths: [60, 60, 100, 100, 100, 100],
    rows: [
      ['時間', '週一', '週二', '週三', '週四', '週五'],
      [label(1, '08:00', '08:50'), wrapped ? '彈性學習時間^專題|林一中' : '數學|林一中', { text: '化學|何十全', rowspan: 2 }, '英語文|張三明', '物理|黃五德', '體育|錢萬里'],
      [label(2, '09:00', '09:50'), '國語文|陳二華', '數學|林一中', { text: '地理|孫百川|公民|周六安', diagonal: true }, ''],
    ],
  }];
}

test('PDF 課表：表格、合併格、段落都和 Word 檔一樣讀得出來', async () => {
  for (const opts of [{}, { compress: false }, { objStm: true }]) {
    const tt = await parseTimetableDocx(makePdf([timetablePage()], opts), { semester: SEM });
    assert.equal(tt.classes.length, 1);
    const c = tt.classes[0];
    assert.equal(c.className, '高一甲班');
    assert.equal(c.homeroomTeacher, '王小明');
    assert.deepEqual(c.version.cells[1][1], { subject: '數學', teacher: '林一中' });
    assert.deepEqual(c.version.cells[2][1], { subject: '化學', teacher: '何十全' });
    assert.deepEqual(c.version.cells[2][2], { subject: '化學', teacher: '何十全' });
    assert.deepEqual(c.version.cells[5][1], { subject: '體育', teacher: '錢萬里' });
    assert.deepEqual(c.periodTimes[2], { start: '09:00', end: '09:50' });
    assert.deepEqual([c.version.cells[4][2].even.subject, c.version.cells[4][2].odd.subject], ['地理', '公民'], '斜線格要讀成單雙週');
    assert.ok(tt.warnings.some((w) => w.code === 'pdf_source'));
    assert.ok(!tt.warnings.some((w) => w.code === 'pdf_untagged'));
  }
});

test('PDF 課表：自動換行的長科目名接回一段；沒有段落標記時提醒核對', async () => {
  const tagged = await parseTimetableDocx(makePdf([timetablePage({ wrapped: true })]), { semester: SEM });
  assert.deepEqual(tagged.classes[0].version.cells[1][1], { subject: '彈性學習時間專題', teacher: '林一中' });
  const plain = await parseTimetableDocx(makePdf([timetablePage()], { tagged: false }), { semester: SEM });
  assert.equal(plain.classes.length, 1);
  assert.ok(plain.warnings.some((w) => w.code === 'pdf_untagged' && w.severity === 'warning'));
});

test('PDF 課表：多頁多班', async () => {
  const second = timetablePage();
  second[0] = { type: 'p', text: '一一五學年度第一學期領域課程表 高二乙班 導師：李小美' };
  const tt = await parseTimetableDocx(makePdf([timetablePage(), second]), { semester: SEM });
  assert.deepEqual(tt.classes.map((c) => c.className), ['高一甲班', '高二乙班']);
});

test('PDF 調課單：表尾在表格框線外也讀得到班級與調動期間', async () => {
  const slip = [
    { type: 'p', text: '調 課 通 知 單' },
    {
      type: 'table',
      widths: [40, 60, 24, 16, 24, 16, 30, 24, 16, 24, 16, 24, 16, 30, 24, 16, 24, 16, 60],
      rows: [
        ['班級', '科目', { text: '原訂時間', span: 8 }, { text: '改訂時間', span: 8 }, '備註'],
        ['', '數', '9', '月', '2', '日', '星期', '三', '第', '2節', '9', '月', '3', '日', '星期', '四', '第', '3節', ''],
        [{ text: '此 致', span: 19 }],
      ],
    },
    { type: 'p', text: '高一甲 教務處 9月1日' },
    { type: 'p', text: '※調動日期自115年9月2日至9月4日止。' },
  ];
  const mv = await parseMovesDocx(makePdf([slip]), { semester: SEM, classNames: ['高一甲班'] });
  assert.equal(mv.stats.moves, 1, JSON.stringify(mv.warnings));
  const [sheet] = mv.sheets;
  assert.equal(sheet.className, '高一甲班');
  assert.deepEqual([sheet.moves[0].from.date, String(sheet.moves[0].from.period), sheet.moves[0].to.date, String(sheet.moves[0].to.period)], ['2026-09-02', '2', '2026-09-03', '3']);
  assert.ok(mv.warnings.some((w) => w.code === 'pdf_source'));
});

test('PDF：分得出課表與調課單', async () => {
  assert.equal(docxKindOf(await readDocx(makePdf([timetablePage()]))), 'tt');
});

test('PDF：掃描影像、加密、字型沒有文字對照表、壞檔都拒絕，並說明原因', async () => {
  await assert.rejects(() => readDocx(makePdf([timetablePage()], { scanned: true })), /掃描影像.*OCR/);
  await assert.rejects(() => readDocx(makePdf([timetablePage(), timetablePage()], { encrypt: true })), /密碼保護或加密/);
  await assert.rejects(() => readDocx(makePdf([timetablePage()], { unicode: false })), /讀不出來/);
  await assert.rejects(() => readDocx(new TextEncoder().encode('%PDF-1.7\n壞掉了')), /PDF 結構讀不出來/);
});

test('檔案檢查：課表、調課單收 PDF', () => {
  const head = new TextEncoder().encode('%PDF-1.7');
  assert.equal(checkImportFile('tt', { name: '課表.pdf', size: 100, head }), null);
  assert.equal(checkImportFile('mv', { name: '調課單.pdf', size: 100, head }), null);
});
