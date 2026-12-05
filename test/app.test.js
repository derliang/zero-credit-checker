// 網頁介面的純函式測試（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoster, fillSeats } from '../app/views/classes.js';
import { demoData } from '../app/demo.js';
import { compute, engineInput, normalizeData, emptyData } from '../app/model.js';

test('貼上名單：欄位順序不拘、缺欄位留空、略過標題列', () => {
  const rows = parseRoster('學號\t座號\t姓名\n9150201\t1\t測試甲\n9150202\t\t測試乙\n測試丙\n3 9150204 測試丁');
  assert.deepEqual(rows, [
    { studentNo: '9150201', seat: 1, name: '測試甲' },
    { studentNo: '9150202', seat: null, name: '測試乙' },
    { studentNo: '', seat: null, name: '測試丙' },
    { studentNo: '9150204', seat: 3, name: '測試丁' },
  ]);
});

test('座號自動編號：接在現有最大座號之後', () => {
  const rows = fillSeats([{ seat: 5 }], [{ name: '甲', seat: null }, { name: '乙', seat: 7 }, { name: '丙', seat: null }]);
  assert.deepEqual(rows.map((r) => r.seat), [8, 7, 9]);
});

test('範例資料可計算，且有三種綜合判定', () => {
  const d = demoData();
  const r = compute(d, d.classes[0], 1);
  assert.ok(!r.error);
  const statuses = new Set(r.students.flatMap((s) => s.subjects.map((x) => x.verdict.noExclusion.status)));
  assert.ok(statuses.has('all') && statuses.has('partial') && statuses.has('none'));
});

test('組成引擎輸入：設定的扣除規則與週數規則會帶入', () => {
  const d = normalizeData({ ...emptyData(), semester: { startDate: '2026-08-31', endDate: '2027-01-20' } });
  d.settings.weekRule = 'count'; d.settings.weekCount = 20;
  d.settings.modeRules.broad = [];
  const input = engineInput(d, { timetableVersions: [], moves: [], dayMarks: [], periodMarks: [], subjectSettings: {}, students: [], absences: [] });
  assert.equal(input.semester.weekCount, 20);
  assert.deepEqual(input.modeRules.broad, []);
});
