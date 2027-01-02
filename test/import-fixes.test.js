// 匯入的邊界情況：更正檔順序、多張工作表、補課日與連鎖調課、同檔名的不同單、更正單少了幾列（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { attendanceState, emptyData, newSchoolClass } from '../app/model.js';
import { readAttendanceFile } from '../app/attendance.js';
import { applyMovesImport } from '../app/school.js';
import * as batch from '../app/importbatch.js';
import { importers } from '../src/index.js';
import { importDialog } from '../app/views/importview.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

const 林 = { cls: '101', clsName: '高一甲班', seat: 1, no: '915001', name: '林一帆' };
const 陳 = { cls: '101', clsName: '高一甲班', seat: 2, no: '915002', name: '陳二立' };
const rowsOf = (rows) => rows.map(([who, date, cells]) => attendanceRow({ ...who, date, cells }));
const read = (name, rows, modified) => ({ ...readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...rowsOf(rows)] }]), name), modified });
const sent = (d) => attendanceState(d, d.classes[0]).absences.map((a) => `${a.studentId}|${a.date}|${a.period}|${a.type}`).sort();

test('缺曠多檔：更正檔把最後一天銷掉（最後日期變早），仍以較晚修改的更正檔為準', () => {
  const old = read('舊.xls', [[林, '2026-09-01', { 1: '曠' }], [林, '2026-09-04', { 2: '曠' }], [林, '2026-09-07', { 1: '曠' }]], 1000);
  const fixed = read('更正.xls', [[林, '2026-09-01', { 1: '事' }], [林, '2026-09-04', { 2: '病' }]], 2000);
  for (const files of [[old, fixed], [fixed, old]]) {
    const d = demoData();
    const items = batch.prepareAttendance(d, files);
    assert.deepEqual(items.map((x) => [x.imp.fileName, !!x.byModified]), [['舊.xls', false], ['更正.xls', true]]);
    assert.match(String(importDialog({ data: d, ui: { imp: { att: { items, failed: [] } } } })), /甲班 9\/1～9\/4：以「更正\.xls」為準（檔案修改時間比較晚，當成更正版），蓋過「舊\.xls」/);
    batch.applyAttendanceBatch(d, items);
    assert.ok(sent(d).includes('s1|2026-09-01|1|personal'));
    assert.ok(!sent(d).includes('s1|2026-09-04|2|absent'));
  }
});

test('缺曠多檔：班級不同、日期重疊不提示，也不因修改時間改順序（#494）', () => {
  const 王 = { cls: '102', clsName: '高一乙班', seat: 1, no: '915101', name: '王三明' };
  const d = demoData();
  const items = batch.prepareAttendance(d, [
    read('甲班.xls', [[林, '2026-09-01', { 1: '曠' }], [林, '2026-09-10', { 1: '曠' }]], 1000),
    read('乙班.xls', [[王, '2026-09-02', { 1: '曠' }], [王, '2026-09-08', { 1: '曠' }]], 2000),
  ]);
  assert.deepEqual(items.map((x) => [x.imp.fileName, !!x.byModified]), [['乙班.xls', false], ['甲班.xls', false]]);
  assert.deepEqual(batch.attendanceOverlaps(d, items), []);
  const html = String(importDialog({ data: d, ui: { imp: { att: { items, failed: [] } } } }));
  assert.doesNotMatch(html, /日期重疊：|當成更正版/);
});

test('缺曠多檔：日期不重疊的檔不看修改時間（重新下載過也照日期排）', () => {
  const d = demoData();
  const items = batch.prepareAttendance(d, [read('9月.xls', [[林, '2026-09-01', { 1: '曠' }]], 5000), read('10月.xls', [[林, '2026-10-05', { 1: '曠' }]], 1000)]);
  assert.deepEqual(items.map((x) => [x.imp.fileName, !!x.byModified]), [['9月.xls', false], ['10月.xls', false]]);
});

test('缺曠檔有兩張工作表：全部讀進來，欄位順序不同也對得到，並說明接在一起', () => {
  const swap = (r) => { const x = [...r]; [x[2], x[3]] = [x[3], x[2]]; return x; };   // 座號、學號兩欄對調
  const buf = buildXls([
    { name: '9月', rows: [ATTENDANCE_HEADER, ...rowsOf([[林, '2026-09-01', { 1: '曠' }]])] },
    { name: '說明', rows: [['這張不是缺曠記錄']] },
    { name: '10月', rows: [ATTENDANCE_HEADER, ...rowsOf([[陳, '2026-10-05', { 3: '事' }]])].map(swap) },
  ]);
  const f = readAttendanceFile(buf, 'a.xls');
  assert.equal(f.analysis.verification.ok, true);
  assert.deepEqual(f.analysis.attendance.students.map((s) => [s.student.studentNo, s.student.seat]), [['915001', '1'], ['915002', '2']]);
  assert.equal(f.imp.sheetName, '9月、10月');
  assert.ok(f.analysis.preview.anomalies.some((a) => a.code === 'multiple_sheets'));
});

test('兩張缺曠工作表欄位對不起來：不匯入並說明，不默默漏讀', () => {
  const buf = buildXls([
    { name: '一', rows: [ATTENDANCE_HEADER, ...rowsOf([[林, '2026-09-01', { 1: '曠' }]])] },
    { name: '二', rows: [['學號', '日期', '一', '二'], ['915002', '2026/10/5', '曠', '']] },
  ]);
  assert.throws(() => readAttendanceFile(buf, 'a.xls'), /「一」和「二」.*欄位不同/);
});

// ---------------------------------------------------------------- 調課單
const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };
const cells = { 1: { 1: { subject: '數學', teacher: '' }, 2: { subject: '國語文', teacher: '' } }, 2: { 1: { subject: '英語文', teacher: '' } }, 3: { 1: { subject: '物理', teacher: '' } } };
function data() {
  const d = emptyData();
  d.semester = { ...d.semester, ...SEM };
  d.school.classes['高三甲'] = newSchoolClass('高三甲班', { grade: 3, timetableVersions: [{ id: 'v', startDate: SEM.startDate, endDate: SEM.endDate, cells }] });
  return d;
}
const at = (s) => { const [date, period] = s.split('#'); return { date, period }; };
/** list：[科目, 原訂, 改訂]，時段寫「日期#節次」 */
const slip = (fileName, issuedDate, list, no = 1) => {
  const id = `高三甲#${no}${issuedDate ? `@${issuedDate}` : ''}`;
  return { fileName, preview: { warnings: [], skipped: [], sheets: [{ id, classKey: '高三甲', className: '高三甲班', issuedDate, source: { tableIndex: 1 }, warnings: [], moves: list.map(([subject, from, to], i) => ({ id: `${id}-${i + 1}`, subject, from: at(from), to: at(to), warnings: [] })) }] } };
};
const imp = (d, f) => { const check = importers.checkMovesAgainstTimetable(f.preview, { 高三甲: d.school.classes['高三甲'].timetableVersions }, SEM, { 高三甲: { moves: d.school.classes['高三甲'].moves, dayMarks: d.school.calendar.dayMarks } }); applyMovesImport(d, f.preview, check, { fileName: f.fileName }); return check.results; };
const saved = (d) => d.school.classes['高三甲'].moves.map((m) => `${m.subject} ${m.from.date}#${m.from.period}>${m.to.date}#${m.to.period}`).sort();

test('補課日的課被調走：依補課日指定的星期幾核對', () => {
  const d = data();
  d.school.calendar.dayMarks = [{ date: '2026-09-12', type: 'makeup', followWeekday: 1, label: '補課' }];
  assert.deepEqual(imp(d, slip('a.docx', '2026-09-08', [['數', '2026-09-12#1', '2026-09-16#5']])).map((r) => [r.status, r.timetableSubject]), [['ok', '數學']]);
  assert.equal(saved(d).length, 1);
});

test('連鎖調課：調進空堂的課再調走一次，核對得到；科目不符的仍不放行', () => {
  const d = data();
  imp(d, slip('a.docx', '2026-09-01', [['數', '2026-09-07#1', '2026-09-08#5']]));
  const r = imp(d, slip('b.docx', '2026-09-04', [['數', '2026-09-08#5', '2026-09-10#6'], ['化', '2026-09-08#5', '2026-09-10#7']]));
  // 一張單是一個整體：第二列沒課，第一列也一起暫緩
  assert.deepEqual(r.map((x) => [x.status, x.timetableSubject, !!x.sheetHeld]), [['mismatch', '數學', true], ['from_empty', null, true]]);
  assert.match(r[0].message, /整張待確認/);
  assert.deepEqual(saved(d), ['化 2026-09-08#5>2026-09-10#7', '數 2026-09-07#1>2026-09-08#5', '數 2026-09-08#5>2026-09-10#6']);
  assert.equal(d.school.classes['高三甲'].moves.filter((m) => m.pending).length, 2, '整張待確認，原訂節次沒課的那列也存著');
});

test('連鎖調課：一次選兩個檔和一個一個匯入結果相同', () => {
  const files = () => [slip('a.docx', '2026-09-01', [['數', '2026-09-07#1', '2026-09-08#5']]), slip('b.docx', '2026-09-04', [['數', '2026-09-08#5', '2026-09-10#6']])];
  const one = data();
  for (const f of files()) imp(one, f);
  const d = data();
  const before = JSON.stringify(d);
  const mv = batch.previewMoves(d, files(), [], SEM);
  assert.equal(JSON.stringify(d), before, '預覽不改動資料');
  assert.deepEqual(mv.rows.map((r) => r.status), ['ok', 'ok']);
  batch.applyMovesBatch(d, mv);
  assert.deepEqual(d.school.classes['高三甲'].moves, one.school.classes['高三甲'].moves);
});

test('沒有發單日、每週同檔名：上週的調課不會被蓋掉；同一節改了時段才算更正；重複匯入不增加', () => {
  const d = data();
  const w1 = slip('調課單.docx', null, [['數', '2026-09-07#1', '2026-09-08#5']]);
  const w2 = slip('調課單.docx', null, [['英', '2026-09-15#1', '2026-09-16#5']]);
  for (const f of [w1, w2, w2, w1]) imp(d, f);
  assert.deepEqual(saved(d), ['數 2026-09-07#1>2026-09-08#5', '英 2026-09-15#1>2026-09-16#5']);
  imp(d, slip('調課單.docx', null, [['數', '2026-09-07#1', '2026-09-08#6']]));
  assert.deepEqual(saved(d), ['數 2026-09-07#1>2026-09-08#6', '英 2026-09-15#1>2026-09-16#5']);
});

test('更正單少了最後一列：預覽列出來，不勾就保留、勾了才刪', () => {
  const full = slip('a.docx', '2026-09-01', [['數', '2026-09-07#1', '2026-09-08#5'], ['物', '2026-09-09#1', '2026-09-10#5']]);
  const fixed = () => slip('a.docx', '2026-09-01', [['數', '2026-09-07#1', '2026-09-08#5']]);
  for (const dropMissing of [false, true]) {
    const d = data();
    batch.applyMovesBatch(d, batch.previewMoves(d, [full], [], SEM));
    assert.equal(saved(d).length, 2);
    assert.deepEqual(batch.previewMoves(d, [full], [], SEM).missing, [], '同一份再匯入不提醒');
    const mv = batch.previewMoves(d, [fixed()], [], SEM);
    assert.deepEqual(mv.missing.map((m) => [m.classKey, m.subject]), [['高三甲', '物']]);
    assert.match(String(importDialog({ data: d, ui: { imp: { mv } } })), /這次的檔案裡沒有/);
    batch.applyMovesBatch(d, mv, [], [], { dropMissing });
    assert.equal(saved(d).length, dropMissing ? 1 : 2);
  }
});
