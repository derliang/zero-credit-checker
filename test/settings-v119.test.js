// 第 15 項（2026-12-28）：計入節次範圍、缺曠代碼對照。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeClass } from '../src/index.js';
import { crossCheck } from '../src/crosscheck.js';
import { classifyCode, configureAttendance, normalizeRules } from '../src/attendance/index.js';
import { customCountedPeriods, countedPeriodsOf, engineInput, normalizeData, compute } from '../app/model.js';
import { isChanged } from '../app/settings-reset.js';
import { applyAttendanceConfig } from '../app/attendance.js';
import { demoData } from './helpers/demo-fixture.js';

const week = { startDate: '2026-09-07', endDate: '2026-09-11' };
// 週一第 1、8、9 節都是物理（第 8、9 節原本不計入）
const input = (extra = {}) => ({
  semester: week,
  timetableVersions: [{ id: 'v1', startDate: week.startDate, endDate: week.endDate, cells: { 1: { 1: { subject: '物理' }, 8: { subject: '物理' }, 9: { subject: '物理' } } } }],
  students: [{ id: 's1', seat: 1, name: '虛構生' }],
  subjectSettings: { 物理: { credits: 2 } },
  absences: [{ id: 'a1', studentId: 's1', date: '2026-09-07', period: '1', type: 'absent' }, { id: 'a8', studentId: 's1', date: '2026-09-07', period: '8', type: 'absent' }, { id: 'a9', studentId: 's1', date: '2026-09-07', period: '9', type: 'absent' }],
  ...extra,
});

test('計入節次範圍：預設第 1～7 節；改成含第 9 節時應出席節數、分子、曠課累計一起變，兩套算法一致', () => {
  const base = computeClass(input());
  const st = base.students[0];
  assert.equal(st.subjects[0].modes.broad.noExclusion.numerator, 1);
  assert.equal(st.absentTotal, 1);
  const wide = input({ countedPeriods: [1, 2, 3, 4, 5, 6, 7, 9] });
  const r = computeClass(wide);
  assert.equal(r.students[0].subjects[0].totals.broad, 2);
  assert.equal(r.students[0].subjects[0].modes.broad.noExclusion.numerator, 2);
  assert.equal(r.students[0].absentTotal, 2);
  assert.equal(crossCheck(wide, r).ok, true);
});

test('第 8 節固定不計（使用者 2026-12-30）：舊存檔或外部設定勾了也照不計入，兩套算法、缺曠解析、設定頁一致', async () => {
  const base = computeClass(input());
  const locked = input({ countedPeriods: [1, 2, 3, 4, 5, 6, 7, 8] });
  const r = computeClass(locked);
  for (const k of ['absentTotal', 'leaveAbsentTotal']) assert.equal(r.students[0][k], base.students[0][k], k);
  assert.deepEqual(r.students[0].subjects[0].totals, base.students[0].subjects[0].totals);
  assert.deepEqual(r.students[0].subjects[0].modes, base.students[0].subjects[0].modes);
  assert.equal(r.meta.countedPeriods.includes('8'), false);
  assert.equal(crossCheck(locked, r).ok, true);
  // 只勾第 8 節（手改的存檔）：沒有其他節次可算，也不把第 8 節算進去
  const only = computeClass(input({ countedPeriods: [8] }));
  assert.equal(only.students[0].absentTotal, 0);
  assert.equal(crossCheck(input({ countedPeriods: [8] }), only).ok, true);
  assert.equal(normalizeRules({ countedPeriods: [7, 8, 9] }).countedPeriods.includes(8), false);
  // 舊存檔照常開啟：不帶進計算、不算「改過」、還能算
  const d = demoData();
  d.settings.countedPeriods = [1, 2, 3, 4, 5, 6, 7, 8];
  const opened = normalizeData(JSON.parse(JSON.stringify(d)));
  assert.deepEqual(countedPeriodsOf(opened.settings), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal('countedPeriods' in engineInput(opened, opened.classes[0]), false);
  assert.equal(isChanged(opened.settings, 'countedPeriods'), false);
  assert.ok(compute(opened, opened.classes[0]).students.length);
  // 設定頁：第 8 節的方塊停用、不勾，全選也碰不到；第 9 節照常可勾
  const { settingsView } = await import('../app/views/settings.js');
  const page = String(settingsView({ data: opened, ui: { setTab: 'rules' } }));
  assert.match(page, /<input type="checkbox" data-pick-skip disabled> 第 8 節（固定不計）/);
  assert.doesNotMatch(page, /data-action="counted-period" data-p="8"/);
  assert.match(page, /data-action="counted-period" data-p="9"/);
});

test('設定值：和預設相同、空的、不合法的都不帶進計算（報告指紋不變）', () => {
  assert.equal(customCountedPeriods({}), null);
  assert.equal(customCountedPeriods({ countedPeriods: [7, 6, 5, 4, 3, 2, 1] }), null);
  assert.equal(customCountedPeriods({ countedPeriods: [] }), null);
  assert.deepEqual(customCountedPeriods({ countedPeriods: [8, 1, 1, 12, 'x', 2, 9] }), [1, 2, 9]);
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
    assert.deepEqual(normalizeRules().countedPeriods, [1, 2, 3, 4, 5, 6, 7], '第 8 節固定不計');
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
