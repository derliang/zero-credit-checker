// 網頁介面的純函式測試（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoster, fillSeats } from '../app/views/classes.js';
import { demoData } from '../app/demo.js';
import { compute, engineInput, normalizeData, emptyData, DATA_VERSION } from '../app/model.js';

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

test('範例資料可計算，且有已達與未達兩種正式判定', () => {
  const d = demoData();
  const r = compute(d, d.classes[0], 1);
  assert.ok(!r.error);
  const statuses = new Set(r.students.flatMap((s) => s.subjects.map((x) => x.verdict.noExclusion.status)));
  assert.ok(statuses.has('reached') && statuses.has('none'));
  assert.ok(!statuses.has('all') && !statuses.has('partial'));
});

test('組成引擎輸入：設定的扣除規則與週數規則會帶入', () => {
  const d = normalizeData({ ...emptyData(), semester: { startDate: '2026-08-31', endDate: '2027-01-20' } });
  d.settings.weekRule = 'count'; d.settings.weekCount = 20;
  d.settings.modeRules.broad = [];
  const input = engineInput(d, { timetableVersions: [], moves: [], dayMarks: [], periodMarks: [], subjectSettings: {}, students: [], absences: [] });
  assert.equal(input.semester.weekCount, 20);
  assert.deepEqual(input.modeRules.broad, []);
});

test('舊存檔（第 1 版）遷移：保留使用者勾選、補上始業式與休業式；零星週改整週；指定週數保留', () => {
  // 模擬 2026-12-11 以前的存檔：無 dataVersion 2、使用者改過勾選（應上也扣考試）、零星週只算實際節數
  const old = {
    dataVersion: 1,
    semester: { startDate: '2026-09-07', endDate: '2026-10-30', label: '測試學期' },
    settings: {
      modeRules: { narrow: ['holiday', 'typhoon', 'exam', 'mock', 'activity', 'fieldtrip'], broad: ['holiday', 'typhoon', 'exam'], loose: [] },
      markTypes: { fieldtrip: '校外教學' },
      weekRule: 'partialActual', weekCount: null,
    },
    classes: [{ id: 'c1', name: '測試班', timetableVersions: [], moves: [], dayMarks: [], periodMarks: [], subjectSettings: {}, students: [], absences: [] }],
  };
  const d = normalizeData(old);
  assert.equal(d.dataVersion, DATA_VERSION);
  assert.deepEqual(d.settings.modeRules.narrow, ['holiday', 'typhoon', 'exam', 'activity', 'fieldtrip', 'opening', 'closing']);   // 第 5 版：模擬考改列為上課
  assert.equal(d.settings.mockNotice, true);
  assert.deepEqual(d.settings.modeRules.broad, ['holiday', 'typhoon', 'exam']);   // 第 6 版：到校都算換成新預設
  assert.equal(d.settings.officialMode, 'broad');
  assert.equal(d.settings.denomNotice, true);
  assert.deepEqual(d.settings.modeRules.loose, []);
  assert.equal(d.settings.weekRule, 'whole');
  assert.equal(d.settings.markTypes.fieldtrip, '校外教學');
  assert.equal(d.classes[0].name, '測試班');
  // 已是第 2 版的存檔不再動：使用者刻意取消的始業式不會被補回
  const again = normalizeData({ ...d, settings: { ...d.settings, modeRules: { ...d.settings.modeRules, broad: ['holiday'] } } });
  assert.deepEqual(again.settings.modeRules.broad, ['holiday']);
  // 指定週數保留
  const cnt = normalizeData({ ...old, settings: { ...old.settings, weekRule: 'count', weekCount: 20 } });
  assert.equal(cnt.settings.weekRule, 'count');
  assert.equal(cnt.settings.weekCount, 20);
  // 沒有 dataVersion、也沒有 settings 的最舊存檔 → 全部預設
  const bare = normalizeData({ classes: [] });
  assert.deepEqual(bare.settings.modeRules.broad, ['holiday', 'typhoon', 'exam']);
  assert.equal(bare.settings.weekRule, 'whole');
});

test('新資料預設：零星週算整週、只算授課扣始業式與休業式、到校都算留在分母', () => {
  const d = emptyData();
  assert.equal(d.dataVersion, DATA_VERSION);
  assert.equal(d.settings.weekRule, 'whole');
  const input = engineInput({ ...d, semester: { startDate: '2026-09-07', endDate: '2026-10-30' } }, { timetableVersions: [], moves: [], dayMarks: [], periodMarks: [], subjectSettings: {}, students: [], absences: [] });
  assert.equal(input.weekRule, 'whole');
  assert.ok(input.modeRules.narrow.includes('opening') && input.modeRules.narrow.includes('closing'));
  assert.deepEqual(input.modeRules.broad, ['holiday', 'typhoon', 'exam']);
});
