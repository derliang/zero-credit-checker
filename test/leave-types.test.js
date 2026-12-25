// 身心調適假、各類產假：認得、記錄、不計入 1/3；沒確認過的單字代碼不猜（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeLeaveType, LEAVE_TYPES } from '../src/index.js';
import { classifyCode } from '../src/attendance/index.js';
import { demoData } from '../app/demo.js';
import { compute } from '../app/model.js';
import { readAttendanceFile, applyAttendanceImport } from '../app/attendance.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

test('假別名稱認得；單字代碼不猜', () => {
  assert.equal(normalizeLeaveType('身心調適假'), 'wellbeing');
  for (const t of ['產假', '產前假', '娩假', '流產假', '陪產假', '育嬰假']) assert.equal(normalizeLeaveType(t), 'maternity', t);
  for (const t of ['身', '心', '調', '產', '娩']) assert.equal(classifyCode(t).type, null, t);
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
