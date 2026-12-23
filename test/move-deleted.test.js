// 使用者在「調課單」刪掉的列，同一張單重新匯入時不可自動加回（Issue #91 第 4 項）。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMovesImport, deleteMove, previouslyDeleted } from '../app/school.js';
import { combineMoves, applyMovesBatch } from '../app/importbatch.js';
import { normalizeData } from '../app/model.js';

const [MON, TUE, WED] = ['2026-09-07', '2026-09-08', '2026-09-09'];
const row = (id, subject, from, to) => ({ id, subject, from: { date: from, period: '1' }, to: { date: to, period: '1' } });
const sheet = (moves, issuedDate = '2026-09-01') => ({ classKey: '甲', className: '甲', id: '甲#1', issuedDate, moves });
const ok = (moves) => ({ results: moves.map((m) => ({ moveId: m.id, status: 'ok', accepted: true })) });
const ROWS = [row('甲#1-1', '國', MON, TUE), row('甲#1-2', '數', TUE, MON)];
const fresh = () => ({ school: { sources: [], classes: { 甲: { className: '甲', moves: [] } } } });
const load = (d, rows = ROWS, extra = {}, issued) => applyMovesImport(d, { sheets: [sheet(rows, issued)] }, ok(rows), { fileName: 'a.docx', ...extra });
const ids = (d) => d.school.classes.甲.moves.map((m) => m.id).sort();

test('刪除後重匯同一張單：不加回、不列為未套用，筆數另外回報', () => {
  const d = fresh();
  load(d);
  assert.equal(deleteMove(d, '甲', '甲#1-2'), true);
  assert.equal(previouslyDeleted(d, '甲', ROWS[1], '2026-09-01', 'a.docx'), true);
  assert.equal(previouslyDeleted(d, '甲', ROWS[0], '2026-09-01', 'a.docx'), false);
  const n = load(d);
  assert.deepEqual(ids(d), ['甲#1-1']);
  assert.deepEqual([n.applied, n.skippedDeleted], [1, 1]);
  assert.deepEqual(d.school.sources.at(-1).unapplied, []);
  // 存檔再讀回來，紀錄還在
  assert.equal(normalizeData({ dataVersion: 3, ...d }).school.classes.甲.deletedMoves.length, 1);
  // 檔名改了、解析後單號變了，仍認得出是同一張單的同一列
  load(d, [ROWS[0], { ...ROWS[1], id: '甲#2-9' }], { fileName: '改名.docx' });
  assert.ok(!ids(d).includes('甲#2-9'));
});

test('勾「仍要加回」：存回來並忘掉刪除紀錄', () => {
  const d = fresh();
  load(d);
  deleteMove(d, '甲', '甲#1-2');
  const n = load(d, ROWS, { restoreIds: ['甲#1-2'] });
  assert.deepEqual(ids(d), ['甲#1-1', '甲#1-2']);
  assert.equal(n.skippedDeleted, undefined);
  assert.deepEqual(d.school.classes.甲.deletedMoves, []);
});

test('刪的是重複列：留著的那筆照常更新，刪掉的那列一直不回來', () => {
  const dup = [ROWS[0], row('甲#1-3', '國', MON, TUE)];
  const d = fresh();
  load(d, dup);
  deleteMove(d, '甲', '甲#1-3');
  load(d, dup);
  load(d, dup);
  assert.deepEqual(ids(d), ['甲#1-1']);
  assert.equal(d.school.classes.甲.deletedMoves.length, 1);
});

test('另一天發的單（學校重發）照常匯入；手動登記的刪除不記', () => {
  const d = fresh();
  load(d);
  deleteMove(d, '甲', '甲#1-2');
  load(d, [row('甲#3-1', '數', TUE, MON)], {}, '2026-09-04');
  assert.ok(ids(d).includes('甲#3-1'));
  d.school.classes.甲.moves.push({ ...row('m1', '英', WED, MON), sheetId: '人工', source: '人工登記' });
  deleteMove(d, '甲', 'm1');
  assert.equal(d.school.classes.甲.deletedMoves.length, 1);
});

test('一次多個檔：勾選的 key 只作用在那一個檔', () => {
  const d = fresh();
  load(d);
  deleteMove(d, '甲', '甲#1-2');
  const file = (fileName) => ({ fileName, preview: { sheets: [sheet(ROWS)], warnings: [] }, check: ok(ROWS), rows: ROWS.map((m) => ({ moveId: m.id, classKey: '甲', status: 'ok', from: m.from, to: m.to })), unmatched: [] });
  const mv = combineMoves([file('a.docx'), file('b.docx')]);
  assert.equal(applyMovesBatch(structuredClone(d), mv).skippedDeleted, 2);
  applyMovesBatch(d, mv, [], ['1|甲#1-2']);
  assert.deepEqual(ids(d), ['甲#1-1', '甲#1-2']);
});
