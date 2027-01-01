// 第 9 節勾成計入時，「符合缺課條件」和「假別統計」兩邊都算（使用者 2027-01-01）；第 8 節固定不計。資料全部虛構。
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { configureAttendance, isStatPeriod, statRecords, statTotal, analyzeAttendance } from '../src/attendance/index.js';
import { leaveCounts, noStatPeriodsText } from '../app/leavecounts.js';
import { demoData } from './helpers/demo-fixture.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';
import { compute, attendanceState } from '../app/model.js';
import { readAttendanceFile, applyAttendanceImport } from '../app/attendance.js';
import { attendanceTab } from '../app/views/attendance.js';
import { freshUi } from '../app/ui.js';

const att = { records: [0, 1, 7, 8, 9].map((period) => ({ period, type: 'absent' })) };
after(() => configureAttendance({}));

test('沒勾第 9 節：假別統計不含第 8、9 節（預設照舊）', () => {
  configureAttendance({});
  assert.equal(isStatPeriod(9), false);
  assert.deepEqual(statRecords(att).map((r) => r.period), [0, 1, 7]);
  assert.equal(noStatPeriodsText(), '第 8、9 節（輔導課、課後營隊）');
});

test('勾了第 9 節：假別統計含第 9 節；第 8 節勾了也不算', () => {
  configureAttendance({ countedPeriods: [1, 2, 3, 4, 5, 6, 7, 8, 9] });
  assert.equal(isStatPeriod('9'), true);
  assert.equal(isStatPeriod(8), false);
  assert.equal(statTotal(att), 4);
  assert.equal(noStatPeriodsText(), '第 8 節（輔導課）');
  const counts = leaveCounts({ row: { att }, student: { id: 'p1' }, cls: null, manual: [{ period: 9, type: 'sick' }, { period: 8, type: 'sick' }] });
  assert.equal(counts.get('absent'), 4);
  assert.equal(counts.get('sick'), 1);
});

test('匯入缺曠檔後，缺曠檢核頁：勾第 9 節才有第 9 節欄，合計和「符合缺課條件」同一把尺', () => {
  const run = (countedPeriods) => {
    const d = demoData();
    d.settings.countedPeriods = countedPeriods;
    const cls = d.classes[0];
    cls.absences = [];
    const row = attendanceRow({ cls: '101', clsName: '高一甲班', seat: 1, no: '915001', name: '林一帆', date: '2026-09-07', cells: { 1: '曠', 8: '曠', 9: '曠' } });
    const { imp, analysis } = readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, row] }]), '缺曠.xls');
    applyAttendanceImport(d, imp, analysis, { id: 'att9' });
    const st = compute(d, cls, Symbol('rev')).students.find((s) => s.student.id === 's1');
    const tab = String(attendanceTab({ data: d, ui: freshUi() }, cls, st, attendanceState(d, cls)));
    return { tab, total: Number(tab.match(/data-label="假別統計合計">(\d+)<\/td><td class="num cnt td-end"/)[1]) };
  };
  const off = run(null);
  assert.equal(off.total, 1);
  assert.doesNotMatch(off.tab, /第 9 節<\/th>|data-label="第 9 節"/);
  assert.match(off.tab, /第 8、9 節（輔導課、課後營隊）不列入假別統計/);
  const on = run([1, 2, 3, 4, 5, 6, 7, 9]);
  assert.equal(on.total, 2);
  assert.match(on.tab, /data-label="第 9 節"/);
  assert.match(on.tab, /第 8 節（輔導課）不列入假別統計/);
});
