// 一次匯入多個檔案、拖放匯入：結果要和一個一個依序匯入完全相同。只用虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { attendanceState } from '../app/model.js';
import { readAttendanceFile, importSummary, applyAttendanceImport } from '../app/attendance.js';
import { applyMovesImport } from '../app/school.js';
import { MULTI_KINDS, prepareAttendance, applyAttendanceBatch, combineMoves, applyMovesBatch, kindOfFile, planDrop } from '../app/importbatch.js';
import { importDialog } from '../app/views/importview.js';
import { importers } from '../src/index.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

const 林 = { cls: '101', clsName: '高一甲班', seat: 1, no: '915001', name: '林一帆' };
const 陳 = { cls: '101', clsName: '高一甲班', seat: 2, no: '915002', name: '陳二立' };
const 外 = { cls: '399', clsName: '高三癸班', seat: 40, no: '999999', name: '虛構生' };
const read = (name, rows, modified = 0) => ({ ...readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...rows.map(([who, date, cells]) => attendanceRow({ ...who, date, cells }))] }]), name), modified });
const planOf = (s) => s.plan.map(({ classId, ...p }) => p);   // 班級代號每份範例資料都不同
const sent = (d) => attendanceState(d, d.classes[0]).absences.map((a) => `${a.studentId}|${a.date}|${a.period}|${a.type}`).sort();

const week1 = () => read('第1週.xls', [[林, '2026-09-01', { 1: '曠' }], [林, '2026-09-04', { 2: '曠' }]]);
const week2 = () => read('第2週.xls', [[林, '2026-09-04', { 2: '事' }], [陳, '2026-09-11', { 3: '曠' }]]);
const week3 = () => read('第3週.xls', [[陳, '2026-09-14', { 1: '曠' }], [林, '2026-09-18', { 4: '曠' }]]);

test('缺曠多檔：不管選檔順序，結果與預覽數字都和依日期一份一份匯入相同', () => {
  const one = demoData();
  const plans = [];
  for (const r of [week1(), week2(), week3()]) { plans.push(planOf(importSummary(one, r.analysis, r.imp))); applyAttendanceImport(one, r.imp, r.analysis); }
  assert.ok(sent(one).includes('s1|2026-09-04|2|personal'), '重疊那天以後面的檔為準');
  for (const order of [[week1, week2, week3], [week3, week1, week2], [week2, week3, week1]]) {
    const d = demoData();
    const before = JSON.stringify(d);
    const items = prepareAttendance(d, order.map((f) => f()));
    assert.equal(JSON.stringify(d), before, '預覽不改動資料');
    assert.deepEqual(items.map((x) => x.imp.fileName), ['第1週.xls', '第2週.xls', '第3週.xls']);
    assert.deepEqual(items.map((x) => planOf(x.summary)), plans);
    assert.equal(applyAttendanceBatch(d, items).files, 3);
    assert.deepEqual(sent(d), sent(one));
  }
});

test('缺曠多檔：最後日期相同時，修改時間晚的後匯入（更正檔蓋掉原檔）', () => {
  const d = demoData();
  const old = read('b.xls', [[林, '2026-09-01', { 1: '曠' }], [林, '2026-09-04', { 2: '曠' }]], 1000);
  const fixed = read('a.xls', [[林, '2026-09-01', { 1: '曠' }], [林, '2026-09-04', { 2: '事' }]], 2000);
  applyAttendanceBatch(d, prepareAttendance(d, [fixed, old]));
  assert.deepEqual(sent(d), ['s1|2026-09-01|1|absent', 's1|2026-09-04|2|personal']);
});

test('缺曠多檔：名單對不到任何人的檔不匯入，其他檔照常；預覽寫明是哪一個檔', () => {
  const d = demoData();
  const items = prepareAttendance(d, [week1(), read('別班.xls', [[外, '2026-09-02', { 1: '曠' }]])]);
  assert.deepEqual(items.map((x) => !!x.skip), [true, false]);
  const page = String(importDialog({ data: d, ui: { imp: { att: { items, failed: [{ fileName: '壞檔.xls', message: '「壞檔.xls」是空檔案' }] } } } }));
  assert.match(page, /別班\.xls/);
  assert.match(page, /名單上找不到這個檔案裡的任何人/);
  assert.match(page, /「壞檔\.xls」是空檔案/);
  assert.match(page, /確定匯入 1 個檔/);
  assert.equal(applyAttendanceBatch(d, items).files, 1);
  assert.equal(d.attendance.imports.length, 1);
});

test('缺曠多檔：任一檔有衝突的格，沒勾處理方式前不能匯入', () => {
  const d = demoData();
  const items = prepareAttendance(d, [week1(), read('衝突.xls', [[林, '2026-09-08', { 1: '曠' }], [林, '2026-09-08', { 1: '事' }]])]);
  const page = (accept) => String(importDialog({ data: d, ui: { impAttConflict: accept, imp: { att: { items, failed: [] } } } }));
  assert.match(page(false), /data-action="att-apply" disabled/);
  assert.equal(page(false).match(/data-key="impAttConflict"/g).length, 1, '處理方式只勾一次');
  assert.doesNotMatch(page(true), /data-action="att-apply" disabled/);
});

// ---------------------------------------------------------------- 調課單

const slip = (fileName, moves) => {
  const list = moves.map(([id, subject, from, to]) => ({ id, subject, from: { date: from, period: '1' }, to: { date: to, period: '2' } }));
  return {
    fileName, unmatched: [],
    preview: { warnings: [{ severity: 'warning', message: '提醒' }], skipped: [], sheets: [{ classKey: '甲', className: '甲', id: fileName, issuedDate: '2026-09-01', moves: list }] },
    check: { results: moves.map(([id, , , , ok]) => ({ moveId: id, status: ok ? 'ok' : 'mismatch', accepted: ok, message: ok ? '' : '不符' })) },
    rows: moves.map(([id, subject, , , ok]) => ({ moveId: id, className: '甲', tracked: true, subject, status: ok ? 'ok' : 'mismatch', message: ok ? '' : '不符' })),
  };
};
const F1 = () => slip('9月第1週.docx', [['甲#1-1', '國', '2026-09-07', '2026-09-08', true], ['甲#1-2', '英', '2026-09-09', '2026-09-10', false]]);
const F2 = () => slip('9月第2週.docx', [['甲#1-1', '數', '2026-09-14', '2026-09-15', true], ['甲#1-2', '物', '2026-09-16', '2026-09-17', false]]);
const school = () => ({ classes: [], school: { sources: [], classes: { 甲: { className: '甲', moves: [] } } } });
const plain = (d) => d.school.classes['甲'].moves.map((m) => [m.id, m.source, m.subject, !!m.pending, !!m.confirmed]);

test('調課單多檔：不同檔案單號相同也不會混在一起；勾選只影響那一個檔的那一筆', () => {
  const mv = combineMoves([F1(), F2()]);
  assert.equal(new Set(mv.rows.map((r) => r.key)).size, 4);
  const key = mv.rows.find((r) => r.fileName === '9月第2週.docx' && r.status === 'mismatch').key;
  const d = school();
  assert.deepEqual(applyMovesBatch(d, mv, [key]), { applied: 3, pending: 1, cancelled: 0, cleaned: 0 });
  const one = school();
  applyMovesImport(one, F1().preview, F1().check, { fileName: '9月第1週.docx' });
  applyMovesImport(one, F2().preview, F2().check, { fileName: '9月第2週.docx', confirmedIds: ['甲#1-2'] });
  assert.deepEqual(plain(d), plain(one));
  assert.deepEqual(plain(d).map((m) => m.slice(1)), [
    ['9月第1週.docx', '國', false, false], ['9月第1週.docx', '英', true, false],
    ['9月第2週.docx', '數', false, false], ['9月第2週.docx', '物', false, true],
  ]);
});

test('調課單多檔預覽：列出每筆來自哪個檔，讀不了的檔寫原因；只有一個檔時不多出檔案欄', () => {
  const page = (mv) => String(importDialog({ data: school(), ui: { imp: { mv } } }));
  const many = page(combineMoves([F1(), F2()], [{ fileName: '壞.docx', message: '「壞.docx」不是 Word 文件' }]));
  assert.match(many, /<th>檔案<\/th>/);
  // 兩個檔都有同一則整份檔的說明：合成一行，檔名收在「看是哪 2 個檔」（審稿分支）
  assert.match(many, /2 個檔都有這則說明：提醒<details class="small"><summary>看是哪 2 個檔<\/summary>9月第1週\.docx、9月第2週\.docx<\/details>/);
  assert.match(many, /「壞\.docx」不是 Word 文件/);
  assert.match(many, /匯入：調課 2 筆、待確認 2 筆/);
  assert.doesNotMatch(page(combineMoves([F1()])), /<th>檔案<\/th>/);
});

test('調課單多檔：同一批的另一個檔已把那節調走，就不提醒「改訂節次原本有課」；否則照樣提醒', () => {
  const row = (moveId, from, to, targetWarning = null) => ({ moveId, classKey: '甲', className: '甲', tracked: true, status: 'ok', from: { date: from, period: '1' }, to: { date: to, period: '1' }, targetWarning });
  const file = (fileName, rows) => ({ ...slip(fileName, []), rows });
  const warned = (...files) => combineMoves(files).rows.filter((r) => r.targetWarning).map((r) => r.moveId);
  const a = file('a.docx', [row('a', '2026-09-07', '2026-09-08', '原本有課')]);
  assert.deepEqual(warned(a), ['a']);
  assert.deepEqual(warned(a, file('b.docx', [row('b', '2026-09-08', '2026-09-07', '原本有課')])), []);
  assert.deepEqual(warned(a, file('b.docx', [row('b', '2026-09-09', '2026-09-10')])), ['a']);
});

// ---------------------------------------------------------------- 拖放

const p = (text) => ({ type: 'p', text });
const table = (...rows) => ({ type: 'table', rows: rows.map((r) => r.map((text) => ({ text }))) });

test('Word 檔看內容分辨調課單與課表；看不出來不猜', () => {
  assert.equal(importers.docxKindOf([p('調課通知單'), table(['班級', '原 訂', '改 訂'], ['甲', '9/7', '9/8'])]), 'mv');
  assert.equal(importers.docxKindOf([p('115學年度第1學期 班級課表'), table(['節次', '星期一'], ['1', '國文'])]), 'tt');
  assert.equal(importers.docxKindOf([p('課表'), table(['節次', '一']), p('備註：9/7 改訂')]), 'tt');
  assert.equal(importers.docxKindOf([p('開會通知')]), null);
});

test('拖進來的檔：副檔名對到種類，讀不了的 Word 檔不猜', async () => {
  const file = (name) => ({ name, arrayBuffer: async () => new ArrayBuffer(8) });
  const kinds = await Promise.all(['缺曠.XLS', '缺曠.xlsx', 'a.ics', '備份.json', '舊.doc', '壞.docx', '照片.jpg', '沒有副檔名'].map((n) => kindOfFile(file(n))));
  // .xls 讀不出來仍當缺曠檔（預覽會說明原因）；.xlsx 什麼檔都有，讀不出來就不猜
  assert.deepEqual(kinds, ['att', null, 'ics', 'backup', 'mv', null, null, null]);
});

test('拖放多個檔：同一種才收（調課單＋缺曠檔例外）；課表可多個，行事曆、備份一次一個', () => {
  const f = (name, kind) => ({ name, kind });
  assert.deepEqual([...MULTI_KINDS].sort(), ['att', 'mv', 'tt']);
  assert.deepEqual(planDrop([f('1.docx', 'mv'), f('2.docx', 'mv')]), { kind: 'mv' });
  assert.deepEqual(planDrop([f('a.ics', 'ics')]), { kind: 'ics' });
  assert.deepEqual(planDrop([f('1.docx', 'tt'), f('2.docx', 'tt')]), { kind: 'tt' });
  assert.match(planDrop([f('a.ics', 'ics'), f('b.ics', 'ics')]).error, /行事曆一次只能匯入一個檔案，這次有 2 個/);
  assert.deepEqual(planDrop([f('1.docx', 'mv'), f('a.xls', 'att')]), { kind: 'mv', next: 'att' });   // 2026-12-25：兩種可以一起放
  assert.match(planDrop([f('1.docx', 'mv'), f('a.ics', 'ics')]).error, /調課單 1 個、行事曆 1 個/);
  assert.match(planDrop([f('1.docx', 'mv'), f('x.jpg', null)]).error, /「x\.jpg」/);
  assert.match(planDrop([]).error, /沒有讀到檔案/);
});
