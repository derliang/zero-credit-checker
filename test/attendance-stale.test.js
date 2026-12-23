// 更正後的缺曠檔重匯，最早或最晚那天已銷掉：問要不要清掉範圍外舊紀錄（預設保留）。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { attendanceState, normalizeData } from '../app/model.js';
import { readAttendanceFile, mergedAttendance } from '../app/attendance.js';
import { prepareAttendance, applyAttendanceBatch } from '../app/importbatch.js';
import { attendanceCoverage } from '../app/dashboard.js';
import { attPreview } from '../app/views/attendance.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

const WHO = {
  林: { cls: '101', clsName: '高一甲班', seat: 1, no: '915001', name: '林一帆' },
  陳: { cls: '101', clsName: '高一甲班', seat: 2, no: '915002', name: '陳二立' },
};
const row = (who, date, cells = {}) => attendanceRow({ ...WHO[who], date, cells });
const read = (rows, name) => readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...rows] }]), name);
const load = (d, files, opts) => { const items = prepareAttendance(d, files.map(([name, rows]) => read(rows, name)), opts); applyAttendanceBatch(d, items); return items; };
const sent = (d) => attendanceState(d, d.classes[0]).absences.map((a) => `${a.studentId}|${a.date.slice(5)}|${a.period}`).sort();
const ok = (d) => { assert.equal(attendanceState(d, d.classes[0]).pending.size, 0); assert.ok(mergedAttendance(d).check.ok, JSON.stringify(mergedAttendance(d).check.mismatches)); };

const OLD = ['舊.xls', [row('林', '2026-09-01', { 1: '曠' }), row('林', '2026-09-15', { 2: '曠' }), row('陳', '2026-09-30', { 5: '曠' })]];
const FIXED = ['更正.xls', [row('林', '2026-09-15', { 2: '曠' })]];   // 9/1、9/30 的紀錄已銷掉

test('預設保留範圍外舊紀錄，並列出可能要清的日期與筆數', () => {
  const d = demoData();
  load(d, [OLD]);
  const [it] = load(d, [FIXED]);
  assert.deepEqual(it.stale.map((s) => [s.name, s.from, s.to, s.records, s.recordDates, s.files]),
    [['高一甲班', '2026-09-15', '2026-09-15', 2, ['2026-09-01', '2026-09-30'], ['舊.xls']]]);
  assert.equal(it.summary.plan[0].kept, 2);
  assert.equal(it.summary.plan[0].cleared, 0);
  ok(d);
  assert.deepEqual(sent(d), ['s1|09-01|1', 's1|09-15|2', 's2|09-30|5']);
});

test('勾了一併清掉：範圍外舊紀錄不再計入，兩條路徑驗算一致，重新開檔也一樣', () => {
  const d = demoData();
  load(d, [OLD]);
  const [it] = load(d, [FIXED], { clearStale: true });
  assert.equal(it.summary.plan[0].cleared, 2);
  assert.equal(it.summary.plan[0].kept, 0);
  assert.equal(it.summary.mergedCheck.ok, true);
  ok(d);
  assert.deepEqual(sent(d), ['s1|09-15|2']);
  assert.equal(d.attendance.imports.length, 1, '舊檔整份被蓋掉就移除');
  assert.deepEqual(attendanceCoverage(d).get(d.classes[0].id).ranges, [{ from: '2026-09-01', to: '2026-09-30' }]);
  const again = normalizeData(JSON.parse(JSON.stringify(d)));
  ok(again);
  assert.deepEqual(sent(again), ['s1|09-15|2']);
});

test('勾了清除後，預覽的範圍內筆數不把範圍外那幾筆算進去', () => {
  const d = demoData();
  load(d, [OLD]);
  const items = prepareAttendance(d, [read(FIXED[1], FIXED[0])], { clearStale: true });
  const text = String(attPreview({ data: d, ui: { impAttClear: true } }, { items, failed: [] }).body);
  assert.ok(text.includes('範圍內舊紀錄 1 筆改用新檔（其中 0 筆'), '範圍內只有 9/15 那一筆');
  assert.ok(text.includes('另有範圍外 2 筆'));
});

test('預覽項目可以反覆勾選、取消（不會殘留上一次的清除）', () => {
  const d = demoData();
  load(d, [OLD]);
  const first = prepareAttendance(d, [read(FIXED[1], FIXED[0])]);
  const on = prepareAttendance(d, first, { clearStale: true });
  assert.ok(on[0].imp.clears);
  const off = prepareAttendance(d, on, { clearStale: false });
  assert.equal(off[0].imp.clears, undefined);
  assert.equal(off[0].summary.plan[0].kept, 2);
  assert.deepEqual(sent(d), ['s1|09-01|1', 's1|09-15|2', 's2|09-30|5'], '預覽不改資料');
});

test('每週分批匯入、累計檔、重匯同一檔：不問', () => {
  const d = demoData();
  load(d, [['w1.xls', [row('林', '2026-09-01', { 1: '曠' })]]]);
  const [w2] = load(d, [['w2.xls', [row('林', '2026-09-08', { 1: '曠' })]]]);
  assert.deepEqual(w2.stale, []);
  const [all] = load(d, [['累計.xls', [row('林', '2026-09-01', { 1: '曠' }), row('林', '2026-09-08', { 1: '曠' }), row('林', '2026-09-15', { 1: '曠' })]]]);
  assert.deepEqual(all.stale, []);
  assert.deepEqual(sent(d), ['s1|09-01|1', 's1|09-08|1', 's1|09-15|1']);
});

test('不重疊的其他匯入不在清除範圍', () => {
  const d = demoData();
  load(d, [OLD]);
  load(d, [['十月.xls', [row('林', '2026-10-05', { 3: '曠' })]]]);
  load(d, [FIXED], { clearStale: true });
  ok(d);
  assert.deepEqual(sent(d), ['s1|09-15|2', 's1|10-05|3']);
});

test('同一批兩個更正檔：彼此的日期不會被清掉，重疊的舊紀錄只列一次', () => {
  const d = demoData();
  load(d, [['舊.xls', [row('林', '2026-09-01', { 1: '曠' }), row('林', '2026-09-10', { 1: '曠' }), row('林', '2026-09-20', { 1: '曠' }), row('林', '2026-09-30', { 1: '曠' })]]]);
  const files = [['前.xls', [row('林', '2026-09-10', { 2: '曠' })]], ['後.xls', [row('林', '2026-09-20', { 2: '曠' })]]];
  const items = load(d, files, { clearStale: true });
  assert.equal(items.flatMap((x) => x.stale).reduce((n, s) => n + s.records, 0), 2);
  ok(d);
  assert.deepEqual(sent(d), ['s1|09-10|2', 's1|09-20|2']);
});

test('預覽畫面：明確問、預設不勾；沒有範圍外紀錄就不出現', () => {
  const d = demoData();
  const first = prepareAttendance(d, [read(OLD[1], OLD[0])]);
  assert.doesNotMatch(String(attPreview({ data: d, ui: {} }, { items: first, failed: [] }).body), /att-clear/);
  applyAttendanceBatch(d, first);
  const items = prepareAttendance(d, [read(FIXED[1], FIXED[0])]);
  const html = String(attPreview({ data: d, ui: {} }, { items, failed: [] }).body);
  assert.match(html, /要一併清掉嗎/);
  assert.match(html, /data-action="att-clear" +>/);
});
