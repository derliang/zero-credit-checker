// 第 15 項（2026-12-28）：計入節次範圍、缺曠代碼對照。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeClass } from '../src/index.js';
import { crossCheck } from '../src/crosscheck.js';
import { classifyCode, configureAttendance, normalizeRules } from '../src/attendance/index.js';
import { customCountedPeriods, countedPeriodsOf, engineInput } from '../app/model.js';
import { applyAttendanceConfig } from '../app/attendance.js';
import { demoData } from './helpers/demo-fixture.js';

const week = { startDate: '2026-09-07', endDate: '2026-09-11' };
// 週一第 1、8 節都是物理（第 8 節原本不計入）
const input = (extra = {}) => ({
  semester: week,
  timetableVersions: [{ id: 'v1', startDate: week.startDate, endDate: week.endDate, cells: { 1: { 1: { subject: '物理' }, 8: { subject: '物理' } } } }],
  students: [{ id: 's1', seat: 1, name: '虛構生' }],
  subjectSettings: { 物理: { credits: 2 } },
  absences: [{ id: 'a1', studentId: 's1', date: '2026-09-07', period: '1', type: 'absent' }, { id: 'a8', studentId: 's1', date: '2026-09-07', period: '8', type: 'absent' }],
  ...extra,
});

test('計入節次範圍：預設第 1～7 節；改成含第 8 節時應出席節數、分子、曠課累計一起變，兩套算法一致', () => {
  const base = computeClass(input());
  const st = base.students[0];
  assert.equal(st.subjects[0].modes.broad.noExclusion.numerator, 1);
  assert.equal(st.absentTotal, 1);
  const wide = input({ countedPeriods: [1, 2, 3, 4, 5, 6, 7, 8] });
  const r = computeClass(wide);
  assert.equal(r.students[0].subjects[0].totals.broad, 2);
  assert.equal(r.students[0].subjects[0].modes.broad.noExclusion.numerator, 2);
  assert.equal(r.students[0].absentTotal, 2);
  assert.equal(crossCheck(wide, r).ok, true);
});

test('設定值：和預設相同、空的、不合法的都不帶進計算（報告指紋不變）', () => {
  assert.equal(customCountedPeriods({}), null);
  assert.equal(customCountedPeriods({ countedPeriods: [7, 6, 5, 4, 3, 2, 1] }), null);
  assert.equal(customCountedPeriods({ countedPeriods: [] }), null);
  assert.deepEqual(customCountedPeriods({ countedPeriods: [8, 1, 1, 12, 'x', 2] }), [1, 2, 8]);
  assert.deepEqual(countedPeriodsOf({}), [1, 2, 3, 4, 5, 6, 7]);
  const d = demoData();
  assert.equal('countedPeriods' in engineInput(d, d.classes[0]), false);
  d.settings.countedPeriods = [1, 2, 3, 4, 5, 6];
  assert.deepEqual(engineInput(d, d.classes[0]).countedPeriods, [1, 2, 3, 4, 5, 6]);
});

test('缺曠代碼對照：自訂代碼對到既有假別，認不得的假別不收；計入節次跟著設定', () => {
  try {
    assert.equal(classifyCode('Ｘ').type, null);
    configureAttendance({ codes: { Ｘ: 'absent', 'Ｙ': '亂寫' }, countedPeriods: [1, 2, 3, 4, 5, 6, 7, 8] });
    assert.equal(classifyCode('Ｘ').type, 'absent');
    assert.equal(classifyCode('Ｙ').type, null);
    assert.equal(classifyCode('曠').type, 'absent', '內建代碼照舊');
    assert.deepEqual(normalizeRules().countedPeriods, [1, 2, 3, 4, 5, 6, 7, 8]);
  } finally { configureAttendance({}); }
  assert.deepEqual(normalizeRules().countedPeriods, [1, 2, 3, 4, 5, 6, 7]);
});

test('畫面設定改了才重新設定缺曠解析；同樣的設定不重算', () => {
  try {
    const a = applyAttendanceConfig({ attendanceCodes: { Ｚ: 'personal' } });
    assert.equal(classifyCode('Ｚ').type, 'personal');
    assert.equal(applyAttendanceConfig({ attendanceCodes: { Ｚ: 'personal' } }), a);
  } finally { applyAttendanceConfig({}); }
  assert.equal(classifyCode('Ｚ').type, null);
});

test('第 15 項補齊：外觀在提醒與顯示、報告預設內容在學校與報表、自動編座號在匯入與對應、整批刪除在資料與備份', async () => {
  const { settingsView } = await import('../app/views/settings.js');
  const { demoData } = await import('../app/demo.js');
  const d = demoData();
  const view = (tab) => String(settingsView({ data: d, rev: 1, mode: 'demo', theme: 'system', ui: { setTab: tab } }, d.classes[0], null, {}));
  assert.match(view('remind'), /<h2>外觀<\/h2>[\s\S]*data-action="theme"/);
  assert.match(view('school'), /<h2>缺課明細表預設內容<\/h2>[\s\S]*data-action="pick-sec"/);
  assert.match(view('import'), /data-key="autoSeat"/);
  assert.match(view('data'), /<h2>整批刪除與重新匯入<\/h2>/);
});
