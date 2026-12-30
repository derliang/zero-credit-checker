// 身心調適假、各類產假：認得、記錄、不計入 1/3；沒確認過的單字代碼不猜（虛構資料）
// 缺曠檔的「身」＝身心調適假（使用者 2026-12-29，第五批回饋第 6 項）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeLeaveType, LEAVE_TYPES } from '../src/index.js';
import { classifyCode } from '../src/attendance/index.js';
import { demoData } from './helpers/demo-fixture.js';
import { compute, attendanceState } from '../app/model.js';
import { readAttendanceFile, applyAttendanceImport } from '../app/attendance.js';
import { prepareAttendance } from '../app/importbatch.js';
import { importDialog } from '../app/views/importview.js';
import { attendanceTab } from '../app/views/attendance.js';
import { baseCodes, cellKey, codeType, codeLabel, sameCode } from '../app/roll.js';
import { freshUi } from '../app/ui.js';
import { subjectReport } from '../app/report.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

test('假別名稱認得；沒確認過的單字代碼不猜', () => {
  assert.equal(normalizeLeaveType('身心調適假'), 'wellbeing');
  for (const t of ['產假', '產前假', '娩假', '流產假', '陪產假', '育嬰假']) assert.equal(normalizeLeaveType(t), 'maternity', t);
  assert.equal(classifyCode('身').type, 'wellbeing');
  assert.equal(normalizeLeaveType('身'), 'wellbeing');
  for (const t of ['心', '調', '產', '娩']) assert.equal(classifyCode(t).type, null, t);
  assert.equal(classifyCode('身心調適假').label, LEAVE_TYPES.wellbeing);
});

test('缺曠檔與手動登記都不計入，計入節數與原本相同，兩套算法一致、沒有「無法辨識」', () => {
  const run = (cells, manual) => {
    const d = demoData();
    const c = d.classes[0];
    const s = c.students[0];
    d.attendance = { imports: [] };
    c.absences = manual ? [{ id: 'm', studentId: s.id, date: '2026-09-15', period: '2', type: manual }] : [];
    const f = readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, attendanceRow({ cls: '101', clsName: '高一甲班', seat: s.seat, no: s.studentNo, name: s.name, date: '2026-09-07', cells })] }]), 'a.xls');
    assert.equal(f.analysis.verification.ok, true);
    assert.ok(!f.analysis.preview.anomalies.some((a) => a.code === 'unknown_code'));
    applyAttendanceImport(d, f.imp, f.analysis);
    const r = compute(d, c, `${JSON.stringify(cells)}${manual}`);
    assert.equal(r.crosscheck.ok, true);
    const st = r.students.find((x) => x.student.id === s.id);
    assert.ok(!st.anomalies.some((a) => a.code === 'absence_unknown_type'));
    return st.absentTotal;
  };
  assert.equal(run({ 1: '曠' }), 1);
  assert.equal(run({ 1: '曠', 2: '身心調適假', 3: '娩假' }, 'wellbeing'), 1);
  assert.equal(run({ 1: '曠' }, 'maternity'), 1);
});

test('缺曠檔寫「身」：統計列出身心調適假、不計入 1/3；已匯入的檔不必重新匯入就認得', () => {
  const d = demoData();
  const c = d.classes[0];
  const s = c.students[0];
  c.absences = [];
  const row = attendanceRow({ cls: '101', clsName: '高一甲班', seat: s.seat, no: s.studentNo, name: s.name, date: '2026-09-07', cells: { 1: '曠', 2: '身', 3: '身', 8: '身' } });
  const f = readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, row] }]), 'a.xls');
  assert.equal(f.analysis.verification.ok, true);
  assert.ok(!f.analysis.preview.anomalies.some((a) => a.code === 'unknown_code'));
  const t = f.analysis.attendance.totals.byType.find((x) => x.key === 'wellbeing');
  assert.deepEqual([t.label, t.total, t.countedTotal], ['身心調適假', 3, 0]);
  assert.match(String(importDialog({ data: d, ui: { imp: { att: { items: prepareAttendance(d, [f]), failed: [], roster: null } } } })), /身心調適假 2/);   // 第 8 節不列入缺曠統計

  // 存檔只有原始格子（舊版匯入當時認不得「身」）：讀回來重新解析就認得
  d.attendance = { imports: [JSON.parse(JSON.stringify({ ...f.imp, id: 'old', importedAt: '2026-09-10T00:00:00.000Z' }))] };
  const state = attendanceState(d, c);
  const mine = state.students.find((x) => x.student.id === s.id);
  assert.equal(mine.att.types.find((x) => x.key === 'wellbeing').total, 3);
  assert.equal(mine.att.counted, 1);
  const r = compute(d, c, 'wellbeing-code');
  assert.equal(r.crosscheck.ok, true);
  assert.equal(r.students.find((x) => x.student.id === s.id).absentTotal, 1);
  // 缺課明細表逐節列出原假別名稱（不計入）
  const other = r.students.find((x) => x.student.id === s.id).otherRecords.filter((x) => x.type === 'wellbeing' && x.status === 'not_counted_type');
  assert.ok(other.length && other.every((x) => x.typeLabel === '身心調適假'));
  const report = subjectReport(d, c, r, s.id, other[0].subject);
  assert.ok(report.model.absences.some((a) => a.typeLabel === '身心調適假'));
  assert.match(String(attendanceTab({ data: d, ui: freshUi() }, c, r.students.find((x) => x.student.id === s.id), state)), /身心調適假/);

  // 週課表補登：底稿顯示原字「身」，筆刷「調」視為同一種
  const base = baseCodes(state, c);
  const cell = base.get(cellKey(s.id, '2026-09-07', 2));
  assert.equal(cell.code, '身');
  assert.equal(codeType('身'), 'wellbeing');
  assert.equal(codeLabel('身'), '身心調適假');
  assert.ok(sameCode('身', '調'));
});
