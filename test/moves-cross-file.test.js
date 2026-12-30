// 調課單跨檔去重：班級通知單、分科教師聯、逐師 PDF 分在不同檔時，整批一起比對。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { docx, movesTable } from './helpers/docx-builder.js';
import { parseMovesDocx, dropTeacherDuplicatesAcrossFiles, checkMoveFiles } from '../src/import/moves.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };
const OPT = { semester: SEM, classNames: ['高一甲班', '高一乙班'] };
const range = [115, 9, 7, 9, 11];
const issued = [9, 3];
const only = (ps) => ps.flatMap((p) => p.warnings.filter((w) => w.code === 'move_teacher_only'));
const moves = (ps) => ps.reduce((n, p) => n + p.sheets.reduce((k, s) => k + s.moves.length, 0), 0);

const notice = () => parseMovesDocx(docx(movesTable({ className: '高一甲', rows: [['音', [9, 7, 1, 1], [9, 8, 2, 2]], ['數', [9, 8, 2, 2], [9, 7, 1, 1]]], range, issued })), OPT);
const copy = (rows, teacher = '王小明') => parseMovesDocx(docx(movesTable({ teacher, rows, range, issued })), OPT);

test('教師聯和班級通知單在不同檔：教師聯的列拿掉，不報「只出現在任課教師聯」', async () => {
  const a = await notice();
  const b = await copy([['音', [9, 7, 1, 1], [9, 8, 2, 2], '', '高一甲']]);
  const c = await copy([['數', [9, 8, 2, 2], [9, 7, 1, 1], '', '高一甲']], '李小華');
  assert.equal(only([b, c]).length, 2, '逐檔看時每一筆都會報');
  const { previews, dropped } = dropTeacherDuplicatesAcrossFiles([a, b, c]);
  assert.equal(dropped, 2);
  assert.equal(only(previews).length, 0);
  assert.equal(moves(previews), 2);
  assert.deepEqual(previews.map((p) => p.sheets.length), [1, 0, 0], '空的教師聯整張拿掉');
  assert.equal(previews[1].stats.moves, 0);
  assert.equal(only([b]).length, 1, '不改動傳入的預覽');
});

test('科目寫法不同（近形字）仍視為同一筆：同班、同一節調到同一節', async () => {
  const a = await notice();
  const b = await copy([['樂', [9, 7, 1, 1], [9, 8, 2, 2], '', '高一甲']]);
  const { previews } = dropTeacherDuplicatesAcrossFiles([a, b]);
  assert.equal(only(previews).length, 0);
  assert.equal(moves(previews), 2);
});

test('只在教師聯出現、分科檔與逐師檔重複：只留一筆、只提醒一次', async () => {
  const a = await notice();
  const b = await copy([['美', [9, 9, 3, 3], [9, 10, 4, 4], '', '高一乙']]);
  const c = await copy([['美', [9, 9, 3, 3], [9, 10, 4, 4], '', '高一乙']]);
  const { previews } = dropTeacherDuplicatesAcrossFiles([a, b, c]);
  assert.equal(only(previews).length, 1);
  assert.equal(moves(previews), 3);
});

test('兩聯改訂時段不同：兩筆都留，以班級通知單為準，提醒寫出各自的節次', async () => {
  const a = await notice();
  const b = await copy([['音', [9, 7, 1, 1], [9, 8, 2, 3], '', '高一甲']]);
  const { previews } = dropTeacherDuplicatesAcrossFiles([a, b]);
  assert.equal(moves(previews), 3);
  const w = previews.flatMap((p) => p.warnings).filter((x) => x.code === 'move_copies_differ');
  assert.equal(w.length, 1);
  assert.ok(previews[0].sheets[0].moves[0].copiesDiffer, '班級通知單那筆標提醒');
  assert.ok(previews[1].sheets[0].moves[0].noticeWins, '教師聯那筆不套用');
  assert.match(w[0].message, /教師聯寫調到 09\/08 第 3 節，班級通知單寫調到 09\/08 第 2 節/);
  assert.equal(only(previews).length, 0);
});

test('取消調課通知單的列只用來指認原單：不報「只出現在任課教師聯」', async () => {
  const doc = docx(movesTable({ teacher: '王小明', rows: [['美', [9, 9, 3, 3], [9, 10, 4, 4], '', '高一乙']], range, issued }).replace('調　課　通　知　單', '取消調課通知單'));
  const r = await parseMovesDocx(doc, OPT);
  assert.equal(r.sheets[0].slip, 'cancel');
  const { previews } = dropTeacherDuplicatesAcrossFiles([r]);
  assert.equal(only(previews).length, 0);
  assert.equal(moves(previews), 1);
});

test('再跑一次結果相同', async () => {
  const once = dropTeacherDuplicatesAcrossFiles([await notice(), await copy([['音', [9, 7, 1, 1], [9, 8, 2, 2], '', '高一甲']])]).previews;
  const twice = dropTeacherDuplicatesAcrossFiles(once);
  assert.equal(twice.dropped, 0);
  assert.deepEqual(twice.previews, once);
});

test('同一天發的兩聯：一聯標題寫已取消、一聯沒寫 → 不當重複，以班級通知單為準', async () => {
  const a = await notice();
  const b = await parseMovesDocx(docx(movesTable({ teacher: '王小明', rows: [['音', [9, 7, 1, 1], [9, 8, 2, 2], '', '高一甲']], range, issued }).replace('調　課　通　知　單', '調　課　通　知　單　　已取消')), OPT);
  const { previews } = dropTeacherDuplicatesAcrossFiles([a, b]);
  assert.equal(moves(previews), 3);
  assert.ok(previews[0].sheets[0].moves[0].copiesDiffer, '班級通知單那筆標上');
  assert.ok(previews[1].sheets[0].moves[0].noticeWins, '教師聯那筆不套用');
  assert.match(previews[0].warnings.find((w) => w.code === 'move_copies_differ').message, /標題寫取消/);
  const v = { id: 'v', startDate: SEM.startDate, endDate: SEM.endDate, cells: { 1: { 1: { subject: '音樂' } }, 2: { 2: { subject: '數學' } } } };
  const [ca, cb] = checkMoveFiles(previews, { 高一甲: [v] }, SEM);
  assert.ok(ca.results.every((r) => r.accepted && !r.sheetHeld && !r.superseded), '班級通知單照常套用');
  assert.ok(cb.results.every((r) => r.superseded), '教師聯不套用');
});

test('後來另一天發的取消單：用來取消原單，不算兩聯不一致', async () => {
  const a = await notice();
  const later = await parseMovesDocx(docx(movesTable({ teacher: '王小明', rows: [['音', [9, 7, 1, 1], [9, 8, 2, 2], '', '高一甲']], range, issued: [9, 5] }).replace('調　課　通　知　單', '取消調課通知單')), OPT);
  const { previews } = dropTeacherDuplicatesAcrossFiles([a, later]);
  assert.equal(previews.flatMap((p) => p.warnings).filter((w) => /move_teacher_only|move_copies_differ/.test(w.code)).length, 0);
  assert.equal(moves(previews), 3);
});
