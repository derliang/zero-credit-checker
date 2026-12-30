// 調課單：以後發的為準、相同內容只算一次、班名以正式課表為關鍵字（使用者 2026-12-14）
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveMoves } from '../src/schedule.js';
import { matchOfficialClass } from '../src/import/moves.js';
import { applyMovesImport } from '../app/school.js';

const mv = (id, to, issuedDate, extra = {}) => ({ id, from: { date: '2026-09-07', period: '1' }, to: { date: to, period: '2' }, ...(issuedDate ? { issuedDate } : {}), ...extra });
const statuses = (list) => { const r = resolveMoves(list); return list.map((m) => r.get(m)?.status ?? 'live'); };

test('後發覆蓋先發，和匯入順序無關', () => {
  const a = mv('a', '2026-09-08', '2026-09-01');
  const b = mv('b', '2026-09-09', '2026-09-03');
  assert.deepEqual(statuses([a, b]), ['superseded', 'live']);
  assert.deepEqual(statuses([b, a]), ['live', 'superseded']);
});

test('內容相同只算一次（含沒有發單日的手動登記）', () => {
  assert.deepEqual(statuses([mv('a', '2026-09-08', '2026-09-01'), mv('b', '2026-09-08', '2026-09-03')]), ['duplicate', 'live']);
  assert.deepEqual(statuses([mv('a', '2026-09-08'), mv('b', '2026-09-08')]), ['live', 'duplicate']);
});

test('先改走、又改別處、最後改回原案：以最後一張為準', () => {
  const list = [mv('a', '2026-09-08', '2026-09-01'), mv('b', '2026-09-09', '2026-09-02'), mv('c', '2026-09-08', '2026-09-03')];
  assert.deepEqual(statuses(list), ['duplicate', 'superseded', 'live']);
});

test('沒有發單日或同一天發而內容不同：以後匯入的為準（使用者 2026-12-30）', () => {
  assert.deepEqual(statuses([mv('a', '2026-09-08'), mv('b', '2026-09-09', '2026-09-03')]), ['superseded', 'live']);
  assert.deepEqual(statuses([mv('a', '2026-09-08', '2026-09-03'), mv('b', '2026-09-09', '2026-09-03')]), ['superseded', 'live']);
});

test('後發單寫取消 → 先發的不再套用；畫面上手動取消的不影響別筆', () => {
  const a = mv('a', '2026-09-08', '2026-09-01');
  assert.deepEqual(statuses([a, mv('b', '2026-09-08', '2026-09-03', { cancelled: true, note: '取消' })]), ['superseded', 'live']);
  assert.deepEqual(statuses([a, mv('b', '2026-09-09', '2026-09-03', { cancelled: true })]), ['live', 'live']);
});

test('班名以正式課表班名開頭比對，忽略後綴', () => {
  const names = ['高一甲班', '高一101', '高一10'];
  assert.equal(matchOfficialClass('高一甲2-(1)', names), '高一甲班');
  assert.equal(matchOfficialClass('高一甲班第3版', names), '高一甲班');
  assert.equal(matchOfficialClass('高一101(2)', names), '高一101');
  assert.equal(matchOfficialClass('高一乙', names), null);
  assert.equal(matchOfficialClass('高一102', names), null);
});

test('不同檔案算出同一個單號時不蓋掉先前的調課；同檔重匯不重複', () => {
  const data = { school: { classes: { 高一甲: { moves: [] } }, sources: [] } };
  const run = (day, file) => {
    const preview = { sheets: [{ classKey: '高一甲', id: '高一甲#1', issuedDate: null, moves: [{ id: '高一甲#1-1', from: { date: '2026-09-07', period: '1' }, to: { date: day, period: '2' } }] }] };
    applyMovesImport(data, preview, { results: [{ moveId: '高一甲#1-1', accepted: true }] }, { fileName: file });
    return data.school.classes.高一甲.moves.map((m) => m.id);
  };
  run('2026-09-08', 'a.docx');
  assert.deepEqual(run('2026-09-09', 'b.docx'), ['高一甲#1-1', '高一甲#1-1~2']);
  assert.deepEqual(run('2026-09-09', 'b.docx'), ['高一甲#1-1', '高一甲#1-1~2']);
});
