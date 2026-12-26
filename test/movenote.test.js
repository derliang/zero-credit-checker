// 最後調課日期（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docx, movesTable } from './helpers/docx-builder.js';
import { parseMovesDocx, checkMovesAgainstTimetable } from '../src/import/index.js';
import { normalizeData, moveSummary, issuedDateOf, trackedClasses } from '../app/model.js';
import { applyMovesImport, versionsByClass } from '../app/school.js';
import { demoData } from '../app/demo.js';
import { moveNote, moveNoteText } from '../app/views/movenote.js';

let rev = 0;
const summary = (d, classes = [d.classes[0]]) => moveSummary(d, classes, ++rev);
const setMoves = (d, moves, key = '高一甲') => { d.school.classes[key].moves = moves; return d; };
const mv = (id, from, to, extra = {}) => ({ id, sheetId: '人工', from: { date: from, period: 1 }, to: { date: to, period: 8 }, ...extra });

test('反映到：調出、調入取較晚者；最新調課單取最晚發單日', () => {
  const d = setMoves(demoData(), [
    mv('a', '2026-11-20', '2026-11-03', { issuedDate: '2026-11-01' }),
    mv('b', '2026-11-04', '2026-11-10', { issuedDate: '2026-12-10' }),
  ]);
  const s = summary(d);
  assert.deepEqual(s, { count: 2, appliedThrough: '2026-11-20', latestIssued: '2026-12-10', unknown: false });
  assert.equal(moveNoteText(s), '調課已反映到 11/20（最新調課單 12/10 發出）');
});

test('取消、待確認、套不上去的調課不算「反映到」，但發單日照算', () => {
  const d = setMoves(demoData(), [
    mv('ok', '2026-09-02', '2026-09-03'),
    mv('x', '2026-12-09', '2026-12-10', { cancelled: true, issuedDate: '2026-12-01' }),
    mv('p', '2026-12-16', '2026-12-17', { pending: true }),
    mv('e', '2026-12-05', '2026-12-21'), // 12/5 是週六，原訂節次沒課
  ]);
  const s = summary(d);
  assert.equal(s.appliedThrough, '2026-09-03');
  assert.equal(s.latestIssued, '2026-12-01');
});

test('沒有調課、沒有已套用、沒有發單日、沒有學期日期', () => {
  assert.equal(moveNoteText(summary(setMoves(demoData(), []))), '目前沒有調課紀錄。');
  assert.equal(
    moveNoteText(summary(setMoves(demoData(), [mv('p', '2026-09-02', '2026-09-03', { pending: true })]))),
    '還沒有已套用的調課（沒有發單日資料）',
  );
  const d = demoData();
  d.semester = { startDate: '', endDate: '', label: '' };
  assert.equal(moveNoteText(summary(d)), '還不能判斷調課反映到哪一天，請檢查學期日期與課表（最新調課單 11/30 發出）');
});

test('舊存檔沒有 issuedDate：從單號取發單日，取不到就沒有', () => {
  assert.equal(issuedDateOf({ sheetId: '高一甲#2@2026-10-01' }), '2026-10-01');
  assert.equal(issuedDateOf({ sheetId: '高一甲#2' }), null);
  assert.equal(issuedDateOf({}), null);
  const d = normalizeData(JSON.parse(JSON.stringify(setMoves(demoData(), [
    mv('old', '2026-09-02', '2026-09-03', { sheetId: '高一甲#1@2026-08-28' }),
  ]))));
  assert.equal(summary(d).latestIssued, '2026-08-28');
});

test('匯入調課單會把發單日存進存檔', async () => {
  const d = setMoves(demoData(), []);
  const preview = await parseMovesDocx(docx(movesTable({ className: '高一甲', range: [115, 9, 2, 9, 3], issued: [8, 28], rows: [['數', [9, 2, 3, 3], [9, 3, 4, 8]]] })), { semester: d.semester });
  const check = checkMovesAgainstTimetable(preview, versionsByClass(d), d.semester);
  applyMovesImport(d, preview, check, { confirmedIds: check.results.map((r) => r.moveId) });
  assert.equal(d.school.classes['高一甲'].moves[0].issuedDate, '2026-08-28');
});

test('跨班時合併 0 學分檢核對象各班', () => {
  const d = demoData();
  setMoves(d, [mv('a', '2026-09-02', '2026-09-03', { issuedDate: '2026-09-01' })]);
  setMoves(d, [mv('b', '2026-10-07', '2026-10-08', { issuedDate: '2026-10-02' })], '高一乙');
  const s = summary(d, trackedClasses(d));
  assert.deepEqual([s.appliedThrough, s.latestIssued], ['2026-10-08', '2026-10-02']);
  const note = String(moveNote({ data: d, rev: ++rev, ui: { cross: true } }, d.classes[0]));
  assert.match(note, /0 學分檢核對象各班：調課已反映到 10\/8（最新調課單 10\/2 發出）/);
  assert.match(String(moveNote({ data: d, rev, ui: { cross: false } }, d.classes[0])), />● 調課已反映到 9\/3/);
});
