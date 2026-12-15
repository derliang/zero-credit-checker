// 缺曠再匯入：依日期範圍合併（使用者 2026-12-14 裁示）。只用虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { compute, attendanceState, normalizeData } from '../app/model.js';
import { readAttendanceFile, importSummary, applyAttendanceImport, mergedAttendance } from '../app/attendance.js';
import { flowStatus } from '../app/flow.js';
import { verifyMerged, normalizeRules } from '../src/attendance/index.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

const A = { cls: '101', clsName: '高一甲班' };
const B = { cls: '102', clsName: '高一乙班' };
const WHO = {
  林: { ...A, seat: 1, no: '915001', name: '林一帆' },
  陳: { ...A, seat: 2, no: '915002', name: '陳二立' },
  何: { ...B, seat: 5, no: '915205', name: '何小青' },
};
/** row('林', '2026-09-07', { 1: '曠' }) */
const row = (who, date, cells = {}) => attendanceRow({ ...WHO[who], date, cells });
const read = (rows, name) => readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...rows] }]), name);

let seq = 0;
function load(d, rows, name = `檔${++seq}.xls`) {
  const { imp, analysis } = read(rows, name);
  const summary = importSummary(d, analysis, imp);
  const out = applyAttendanceImport(d, imp, analysis, { id: name });
  return { imp, analysis, summary, out };
}
/** 合併後交給計算的計入缺席：'學生|日期|節|假別' */
const sent = (d, i = 0) => attendanceState(d, d.classes[i]).absences.map((a) => `${a.studentId}|${a.date}|${a.period}|${a.type}`).sort();
const clean = (d, i = 0) => {
  const att = attendanceState(d, d.classes[i]);
  assert.equal(att.pending.size, 0, [...att.pending.values()].join());
  assert.ok(mergedAttendance(d).check.ok, JSON.stringify(mergedAttendance(d).check.mismatches));
  return att;
};

// 舊檔：9/1～9/30
const OLD = [
  row('林', '2026-09-01', { 1: '曠' }),
  row('林', '2026-09-15', { 2: '曠', 3: '事' }),
  row('陳', '2026-09-16', { 4: '曠' }),
  row('林', '2026-09-30', { 5: '曠' }),
];

test('部分重疊：範圍內改用新檔，範圍外保留；預覽列出區間與筆數', () => {
  const d = demoData();
  load(d, OLD, '舊.xls');
  const { summary, out } = load(d, [
    row('林', '2026-09-15', { 2: '事' }),                  // 第 2 節改假別、第 3 節取消
    row('陳', '2026-09-16', { 4: '曠' }),
    row('陳', '2026-10-05', { 1: '曠' }),
  ], '新.xls');
  assert.deepEqual(summary.plan.map((p) => [p.name, p.from, p.to, p.kept, p.replaced, p.removed, p.changed, p.added]),
    [['高一甲班', '2026-09-15', '2026-10-05', 1, 4, 2, 1, 1]]);
  assert.deepEqual(summary.plan[0].absent, []);
  assert.ok(summary.mergedCheck.ok);
  assert.deepEqual(out, { replaced: 0, records: { replaced: 4, removed: 2, kept: 1 } });
  clean(d);
  // 9/1 保留；9/15 只剩第 2 節事假；9/30 在新範圍內且新檔沒有 → 移除
  assert.deepEqual(sent(d), ['s1|2026-09-01|1|absent', 's1|2026-09-15|2|personal', 's2|2026-09-16|4|absent', 's2|2026-10-05|1|absent']);
  assert.equal(d.attendance.imports.length, 2, '舊檔還有範圍外的紀錄，要留著');
});

test('端點：新檔最早日與最晚日當天算範圍內', () => {
  const d = demoData();
  load(d, OLD);
  load(d, [row('陳', '2026-09-15'), row('陳', '2026-09-30')]);   // 沒有任何假別的列也算範圍
  clean(d);
  assert.deepEqual(sent(d), ['s1|2026-09-01|1|absent']);
});

test('新檔完全在舊檔範圍內：前後兩段都保留', () => {
  const d = demoData();
  load(d, OLD);
  const { summary } = load(d, [row('林', '2026-09-15', { 6: '曠' }), row('陳', '2026-09-16', { 4: '曠' })]);
  assert.deepEqual([summary.plan[0].kept, summary.plan[0].replaced], [2, 3]);
  clean(d);
  assert.deepEqual(sent(d), ['s1|2026-09-01|1|absent', 's1|2026-09-15|6|absent', 's1|2026-09-30|5|absent', 's2|2026-09-16|4|absent']);
});

test('完全不重疊：舊紀錄全部保留', () => {
  const d = demoData();
  load(d, OLD);
  const { summary } = load(d, [row('林', '2026-10-05', { 1: '曠' })]);
  assert.deepEqual([summary.plan[0].kept, summary.plan[0].replaced, summary.plan[0].removed], [5, 0, 0]);
  assert.deepEqual(summary.replaces, []);
  clean(d);
  assert.equal(sent(d).length, 6);
  assert.equal(attendanceState(d, d.classes[0]).students.length, 2, '每位學生只列一次');
  assert.equal(attendanceState(d, d.classes[0]).students.find((r) => r.student.id === 's1').att.counted, 5);
});

test('同一檔重匯：結果不變、不重複計算，只留一份', () => {
  const d = demoData();
  load(d, OLD, '舊.xls');
  const before = sent(d);
  const { summary, out } = load(d, OLD, '舊again.xls');
  assert.deepEqual([summary.plan[0].replaced, summary.plan[0].removed, summary.plan[0].changed, summary.plan[0].added], [5, 0, 0, 0]);
  assert.equal(out.replaced, 1);
  assert.deepEqual(d.attendance.imports.map((x) => x.id), ['舊again.xls']);
  clean(d);
  assert.deepEqual(sent(d), before);
});

test('新檔只有部分學生：沒出現的學生範圍內舊紀錄也移除，預覽列出人數', () => {
  const d = demoData();
  load(d, OLD);
  const { summary } = load(d, [row('林', '2026-09-10', { 1: '曠' }), row('林', '2026-09-30', { 5: '曠' })]);
  assert.deepEqual(summary.plan[0].absent.map((x) => [x.student.name, x.count]), [['陳二立', 1]]);
  clean(d);
  assert.deepEqual(sent(d), ['s1|2026-09-01|1|absent', 's1|2026-09-10|1|absent', 's1|2026-09-30|5|absent']);
  const s2 = attendanceState(d, d.classes[0]).students.find((r) => r.student.id === 's2');
  assert.equal(s2.att.total, 0);
});

test('多班：只取代新檔裡有的班，各班用自己的日期範圍', () => {
  const d = demoData();
  load(d, [...OLD, row('何', '2026-09-02', { 1: '曠' }), row('何', '2026-09-29', { 2: '曠' })]);
  // 新檔：甲班只有 9/30、乙班 9/1～9/10
  const { summary } = load(d, [row('林', '2026-09-30', { 7: '曠' }), row('何', '2026-09-01'), row('何', '2026-09-10', { 3: '曠' })]);
  assert.deepEqual(summary.plan.map((p) => [p.name, p.from, p.to, p.kept, p.replaced]), [
    ['高一甲班', '2026-09-30', '2026-09-30', 4, 1],
    ['高一乙班', '2026-09-01', '2026-09-10', 1, 1],
  ]);
  clean(d); clean(d, 1);
  assert.deepEqual(sent(d, 1), ['b1|2026-09-10|3|absent', 'b1|2026-09-29|2|absent']);
  assert.ok(sent(d).includes('s1|2026-09-30|7|absent') && !sent(d).includes('s1|2026-09-30|5|absent'));
  // 只含乙班的檔：甲班完全不動
  const before = sent(d);
  load(d, [row('何', '2026-09-29')]);
  assert.deepEqual(sent(d), before);
});

test('三份並存：依匯入先後套用，較早的內容不會跑回來', () => {
  const d = demoData();
  load(d, [row('林', '2026-09-01', { 1: '曠' }), row('林', '2026-09-20', { 1: '曠' })], '一.xls');
  load(d, [row('林', '2026-09-15', { 2: '曠' }), row('林', '2026-09-25', { 2: '曠' })], '二.xls');
  load(d, [row('林', '2026-09-10', { 3: '曠' }), row('林', '2026-09-16', { 3: '曠' })], '三.xls');
  clean(d);
  assert.deepEqual(sent(d), ['s1|2026-09-01|1|absent', 's1|2026-09-10|3|absent', 's1|2026-09-16|3|absent', 's1|2026-09-25|2|absent']);
  assert.equal(attendanceState(d, d.classes[0]).imports.length, 3);
});

test('轉班生混在舊班檔案裡，不會蓋掉新班的紀錄', () => {
  const d = demoData();
  load(d, [row('何', '2026-09-07', { 1: '曠' })]);
  // 何小青在名單上是乙班，但這份檔案把他列在甲班
  load(d, [attendanceRow({ ...A, seat: 9, no: '915205', name: '何小青', date: '2026-09-01', cells: { 2: '曠' } }), row('林', '2026-09-30', { 1: '曠' })]);
  assert.ok(sent(d, 1).includes('b1|2026-09-07|1|absent'), sent(d, 1).join());
  assert.ok(sent(d, 1).includes('b1|2026-09-01|2|absent'));
  clean(d, 1);
});

test('舊存檔（只有原始格子、一班一份）照樣讀得到；存檔再開結果相同', () => {
  const d = demoData();
  load(d, OLD, '舊.xls');
  const old = JSON.parse(JSON.stringify(d));
  const again = normalizeData(old);
  clean(again);
  assert.deepEqual(sent(again), sent(d));
  load(again, [row('林', '2026-09-30', { 6: '事' })]);
  const reopened = normalizeData(JSON.parse(JSON.stringify(again)));
  assert.deepEqual(sent(reopened), sent(again));
  assert.ok(reopened.attendance.imports.every((x) => Object.keys(x).sort().join() === 'date1904,fileName,id,importedAt,rows,sheetName'), '存檔格式沒有新欄位');
});

test('合併後驗算：兩條路徑逐格比對，路徑 A 少一筆就抓得到', () => {
  const d = demoData();
  load(d, OLD);
  load(d, [row('林', '2026-09-15', { 2: '曠' }), row('陳', '2026-09-16', { 4: '事' })]);
  const { sources, merged, check } = mergedAttendance(d);
  assert.ok(check.ok);
  assert.equal(check.countedB.get('s1'), 3);
  const bad = new Map(merged.records);
  bad.delete('s1|2026-09-01|1');
  const r = verifyMerged(sources, { records: bad }, normalizeRules());
  assert.equal(r.ok, false);
  assert.equal(r.studentOk.get('s1'), false);
  assert.equal(r.studentOk.get('s2'), true);
});

test('新檔驗算沒過：被它蓋掉紀錄的學生待驗算，不交給計算', () => {
  const d = demoData();
  load(d, OLD);
  const { imp, analysis } = read([row('林', '2026-09-15', { 2: '曠' }), row('林', '2026-09-20')], '壞.xls');
  analysis.verification.ok = false;
  applyAttendanceImport(d, imp, analysis, { id: 'bad' });
  const att = attendanceState(d, d.classes[0]);
  assert.ok(att.pending.has('s1'));
  assert.ok(att.pending.has('s2'), '陳二立的紀錄只被沒過驗算的檔案移除');
  assert.deepEqual(att.absences, []);
  assert.equal(flowStatus(d).steps.find((s) => s.key === 'leave').state, 'attn');
  // 之後匯入正確的累計檔就恢復
  load(d, [...OLD]);
  clean(d);
});

test('範圍內移除後，同一節的手動登記恢復計算；每科計算核對通過', () => {
  const d = demoData();
  load(d, [row('林', '2026-08-31', { 3: '事' }), row('林', '2026-09-04', { 1: '曠' })]);
  assert.equal(attendanceState(d, d.classes[0]).skippedManual, 2);
  load(d, [row('林', '2026-08-31')]);
  assert.equal(attendanceState(d, d.classes[0]).skippedManual, 1);
  const r = compute(d, d.classes[0], 99);
  assert.ok(r.attendance.reconcile.ok, JSON.stringify(r.attendance.reconcile.issues));
});

test('日期欄是數字（#42）：民國／西元數字日期不會把取代範圍拉到幾千年後，合併驗算也讀得一樣', () => {
  const d = demoData();
  load(d, OLD, '舊.xls');
  const rocRow = row('林', '2026-09-15', { 2: '事' });
  rocRow[6] = 1150915;
  const adRow = row('陳', '2026-09-16', { 4: '曠' });
  adRow[6] = 20260916;
  const { summary } = load(d, [rocRow, adRow], '新.xls');
  assert.deepEqual(summary.plan.map((p) => [p.from, p.to]), [['2026-09-15', '2026-09-16']]);
  assert.ok(summary.mergedCheck.ok, JSON.stringify(summary.mergedCheck.mismatches));
  clean(d);
  // 9/1、9/30 在新範圍外，保留
  assert.deepEqual(sent(d), ['s1|2026-09-01|1|absent', 's1|2026-09-15|2|personal', 's1|2026-09-30|5|absent', 's2|2026-09-16|4|absent']);
});

test('轉班生（#43）：先匯入舊班檔、再匯入新班檔，舊班時期的紀錄保留；與匯入先後無關', () => {
  // 何小青 9/4 前在甲班、之後轉乙班（名單在乙班）。甲班檔列她 9/1；乙班檔 9/1～9/30（她自 9/7 才出現）
  const fileA = [attendanceRow({ ...A, seat: 9, no: '915205', name: '何小青', date: '2026-09-01', cells: { 2: '曠' } }), row('林', '2026-09-30')];
  const fileB = [attendanceRow({ ...B, seat: 18, no: '915218', name: '呂大同', date: '2026-09-01' }), row('何', '2026-09-07', { 1: '曠' }), attendanceRow({ ...B, seat: 18, no: '915218', name: '呂大同', date: '2026-09-30' })];
  const results = [];
  for (const order of [[fileA, fileB], [fileB, fileA]]) {
    const d = demoData();
    for (const f of order) load(d, f);
    clean(d, 1);
    results.push(sent(d, 1).filter((x) => x.startsWith('b1|')));
    // 合併驗算是獨立重放：路徑 A 若照名單班級把甲班時期那筆刪掉，驗算要抓得到
    const { sources, merged } = mergedAttendance(d);
    const bad = new Map(merged.records);
    bad.delete('b1|2026-09-01|2');
    assert.equal(verifyMerged(sources, { records: bad }, normalizeRules()).studentOk.get('b1'), false);
  }
  assert.deepEqual(results[0], ['b1|2026-09-01|2|absent', 'b1|2026-09-07|1|absent']);
  assert.deepEqual(results[1], results[0]);
  // 之後再匯入一份甲班檔（9/1～9/30，她 9/1 沒缺曠）：甲班時期的舊紀錄照常被取代
  const d = demoData();
  load(d, fileA); load(d, fileB);
  load(d, [attendanceRow({ ...A, seat: 9, no: '915205', name: '何小青', date: '2026-09-01' }), row('林', '2026-09-30')]);
  clean(d, 1);
  assert.deepEqual(sent(d, 1).filter((x) => x.startsWith('b1|')), ['b1|2026-09-07|1|absent']);
});

test('新檔驗算沒過（#46）：存入時不刪掉被它整份涵蓋、已驗算通過的舊匯入；刪掉新檔就復原', () => {
  const d = demoData();
  load(d, OLD, '舊.xls');
  const good = sent(d);
  // 新檔範圍 9/1～9/30 整份涵蓋舊檔，但驗算沒過
  const { imp, analysis } = read([...OLD], '壞.xls');
  analysis.verification.ok = false;
  const out = applyAttendanceImport(d, imp, analysis, { id: '壞.xls' });
  assert.equal(out.replaced, 0);
  assert.deepEqual(d.attendance.imports.map((x) => x.id), ['舊.xls', '壞.xls']);
  assert.ok(attendanceState(d, d.classes[0]).pending.size > 0);
  d.attendance.imports = d.attendance.imports.filter((x) => x.id !== '壞.xls');
  clean(d);
  assert.deepEqual(sent(d), good);
});

test('合併驗算路徑 B（#47）：標題列有「日期」時也找得到真正的表頭', () => {
  const d = demoData();
  const title = ['虛構學校 缺曠明細', null, null, null, null, null, '日期', '115/09/01~115/09/30'];
  const { imp, analysis } = readAttendanceFile(buildXls([{ name: '缺曠', rows: [title, ATTENDANCE_HEADER, ...OLD] }]), '標題.xls');
  assert.ok(analysis.verification.ok);
  const summary = importSummary(d, analysis, imp);
  assert.ok(summary.mergedCheck.ok, JSON.stringify(summary.mergedCheck.mismatches));
  applyAttendanceImport(d, imp, analysis, { id: '標題.xls' });
  clean(d);
});

test('合併結果快取（#62）：資料沒變就共用同一份結果；換匯入、陣列內增刪、改名單就重算', () => {
  const d = demoData();
  load(d, OLD, '舊.xls');
  const m1 = mergedAttendance(d);
  assert.equal(mergedAttendance(d), m1, '同一份資料第二次呼叫直接取用');
  attendanceState(d, d.classes[0]);
  assert.equal(mergedAttendance(d), m1);
  // 存入新的一份（匯入清單換成新陣列）
  load(d, [row('林', '2026-09-15', { 2: '事' })], '新.xls');
  const m2 = mergedAttendance(d);
  assert.notEqual(m2, m1);
  assert.equal(m2.sources.length, 2);
  // 同一個陣列內刪掉一份
  d.attendance.imports.splice(1, 1);
  const m3 = mergedAttendance(d);
  assert.notEqual(m3, m2);
  assert.equal(m3.sources.length, 1);
  // 改名單：學號、座號都對不到就不再歸給這位學生
  const s1 = d.classes[0].students.find((s) => s.id === 's1');
  Object.assign(s1, { studentNo: '999999', seat: 99 });
  const m4 = mergedAttendance(d);
  assert.notEqual(m4, m3);
  assert.equal(m4.sources[0].who.get('915001').sid, null);
  assert.deepEqual(sent(d).filter((x) => x.startsWith('s1|')), []);
  // 名單改回來：結果與原本相同
  Object.assign(s1, { studentNo: '915001', seat: 1 });
  assert.deepEqual([...mergedAttendance(d).merged.records.keys()], [...m1.merged.records.keys()]);
});
