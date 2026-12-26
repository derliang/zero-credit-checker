// 沒整理過的原始檔：讀不準的地方要指出哪一列、為什麼，不可以默默讀錯。全部使用虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docx, p, tbl, timetableTable, movesTable } from './helpers/docx-builder.js';
import { parseTimetableDocx, parseMovesDocx, checkMovesAgainstTimetable } from '../src/import/index.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };
const TITLE = (cls, teacher = '王小明') => p(`一一五學年度第一學期領域課程表　${cls}　導師：${teacher}`);
const grid = () => ({ 1: { 1: '數學|林一中', 2: '國語文|陳二華' }, 2: { 1: '物理|黃五德' } });
const read = (body) => parseTimetableDocx(docx(body), { semester: SEM });
const codes = (r) => r.warnings.filter((w) => w.severity !== 'info').map((w) => w.code);

test('教師個人課表（格子寫班級）不會被當成那一班的課表', async () => {
  const teacher = { 1: { 1: '數學|高一甲', 2: '數學|高一乙' }, 2: { 3: '數學(輔)|高二甲' }, 4: { 5: '自治活動' } };
  const r = await read(TITLE('高一甲班', '林一中(18)') + timetableTable(teacher) + TITLE('高一甲班') + timetableTable(grid()));
  assert.deepEqual(r.classes.map((c) => c.className), ['高一甲班']);
  assert.equal(r.classes[0].version.cells[1][1].teacher, '林一中');
  assert.equal(r.skipped.filter((s) => s.teacher).length, 1);
  assert.ok(codes(r).includes('timetable_teacher_table'));
});

test('有課卻看不出第幾節的列：列出來；午餐列不算', async () => {
  const extra = tbl([['時間', '週一', '週二', '週三'], ['第1節', '數學|林一中', '', ''], ['早上那節', '國語文|陳二華', '', ''], ['午餐', '午餐指導|王小明', '', '']]);
  const r = await read(TITLE('高一甲班') + extra);
  const w = r.warnings.filter((x) => x.code === 'timetable_row_unread');
  assert.equal(w.length, 1);
  assert.match(w[0].message, /第 3 列.*國語文.*看不出是第幾節/);
});

test('同一節出現兩列、內容不同：保留先讀到的並列為錯誤', async () => {
  const r = await read(TITLE('高一甲班') + tbl([['時間', '週一', '週二', '週三'], ['第1節', '數學|林一中', '', ''], ['第1節', '國語文|陳二華', '', '']]));
  assert.equal(r.classes[0].version.cells[1][1].subject, '數學');
  assert.ok(codes(r).includes('timetable_period_twice'));
});

test('同一班兩張內容不同的表：列為錯誤', async () => {
  const other = grid();
  other[1][1] = '英語文|張三明';
  const r = await read(TITLE('高一甲班') + timetableTable(grid()) + TITLE('高一甲班') + timetableTable(other));
  assert.ok(codes(r).includes('timetable_duplicate_class'));
});

test('課表格子的刪除線：不讀刪掉的字，並列出來請確認', async () => {
  const g = grid();
  g[1][1] = { text: '數學|林一中', struck: '陳舊人' };
  const r = await read(TITLE('高一甲班') + timetableTable(g));
  assert.deepEqual(r.classes[0].version.cells[1][1], { subject: '數學', teacher: '林一中' });
  const note = r.classes[0].cellNotes.find((n) => n.interpretation === 'struck');
  assert.match(note.message, /陳舊人/);
  assert.equal(note.severity, 'warning');
});

test('調課單有刪除線的列：就算對得上也要使用者確認，訊息指出哪一列', async () => {
  const tt = await read(TITLE('高一甲班') + timetableTable(grid()));
  const slip = (note) => movesTable({ className: '高一甲', range: [115, 9, 7, 9, 11], rows: [['數', [9, 7, 1, 1], [9, 8, 2, 2], note]] });
  const run = async (note) => {
    const mv = await parseMovesDocx(docx(slip(note)), { semester: SEM, classNames: ['高一甲班'] });
    const check = checkMovesAgainstTimetable(mv, { 高一甲: [tt.classes[0].version] }, SEM);
    return { mv, row: check.results[0] };
  };
  const clean = await run('');
  assert.equal(clean.row.status, 'ok', clean.row.message);
  const struck = await run({ text: '', struck: '舊單' });
  assert.equal(struck.row.status, 'mismatch');
  assert.equal(struck.row.accepted, false);
  assert.match(struck.row.message, /刪除線/);
  const w = struck.mv.warnings.find((x) => x.code === 'move_struck');
  assert.match(w.message, /原始檔第 1 張表第 2 列/);
});

test('調課單讀不懂的日期：錯誤訊息指出原始檔哪一列', async () => {
  const mv = await parseMovesDocx(docx(movesTable({ className: '高一甲', range: [115, 9, 7, 9, 11], rows: [['數', [9, 7, 1, 1], ['', '', '', '']]] })), { semester: SEM, classNames: ['高一甲班'] });
  const errors = mv.warnings.filter((w) => w.severity === 'error');
  assert.ok(errors.length);
  assert.ok(errors.every((w) => /原始檔第 1 張表第 \d+ 列/.test(w.message)), errors.map((w) => w.message).join());
});
