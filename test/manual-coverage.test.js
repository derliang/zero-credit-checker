// 手動登記與缺曠檔的取捨：以班級涵蓋範圍為準（使用者 2026-12-25 裁示，報告 B8；虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { compute } from '../app/model.js';
import { readAttendanceFile, applyAttendanceImport } from '../app/attendance.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

let rev = 0;
/** 高一甲班的檔涵蓋 9/7～9/11；第一位學生手動登記 dates 那幾天第 2 節曠課 */
function run({ inFile, dates, classIndex = 0, broken = false }) {
  const d = demoData();
  d.attendance = { imports: [] };
  const [me, other] = d.classes[0].students;
  const c = d.classes[classIndex];
  const who = classIndex ? c.students[0] : me;
  for (const x of d.classes) x.absences = [];
  c.absences = dates.map((date) => ({ id: `m${date}`, studentId: who.id, date, period: '2', type: 'absent' }));
  const row = (s, date, cells) => attendanceRow({ cls: '101', clsName: '高一甲班', seat: s.seat, no: s.studentNo, name: s.name, date, cells });
  const rows = [row(other, '2026-09-07', { 1: '曠' }), row(other, '2026-09-11', { 1: '曠' }), ...(inFile ? [row(me, '2026-09-09', { 1: '病' })] : [])];
  const f = readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...rows] }]), 'a.xls');
  if (broken) f.analysis.verification = { ...f.analysis.verification, ok: false };
  applyAttendanceImport(d, f.imp, f.analysis);
  const r = compute(d, c, `cover${++rev}`);
  assert.equal(r.crosscheck.ok, true);
  const st = r.students.find((x) => x.student.id === who.id);
  return { total: st.absentTotal, superseded: st.absences.filter((a) => a.status === 'superseded').length };
}

test('範圍內的手動登記：學生有沒有出現在缺曠檔裡，結果都一樣（以檔案為準、列出但不計入）', () => {
  const dates = ['2026-09-08'];
  assert.deepEqual(run({ inFile: true, dates }), { total: 0, superseded: 1 });
  assert.deepEqual(run({ inFile: false, dates }), { total: 0, superseded: 1 });
});

test('範圍外的手動登記照常計入', () => {
  assert.deepEqual(run({ inFile: false, dates: ['2026-09-15'] }), { total: 1, superseded: 0 });
});

test('別班的檔不影響本班的手動登記', { skip: demoData().classes.length < 2 && '範例只有一班' }, () => {
  assert.equal(run({ inFile: false, dates: ['2026-09-08'], classIndex: 1 }).superseded, 0);
});

test('驗算沒過的檔不拿來取代沒出現在檔案裡的學生的手動登記', () => {
  assert.deepEqual(run({ inFile: false, dates: ['2026-09-08'], broken: true }), { total: 1, superseded: 0 });
});
