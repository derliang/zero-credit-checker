// 缺曠超過約一週沒更新就提醒（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { applyAttendanceImport, readAttendanceFile } from '../app/attendance.js';
import { dashboardData, findGaps, staleDays, localDate } from '../app/dashboard.js';
import { coverageNote } from '../app/views/movenote.js';
import { flowStatus } from '../app/flow.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

test('最後紀錄之後不到 5 個上課日不提醒，滿 5 天才提醒（週末不算，今天不算）', () => {
  const d = demoData();
  const c = d.classes[0];
  assert.equal(staleDays(d, c, '2026-11-13', '2026-11-20'), 0);   // 11/16～11/19：4 天
  assert.equal(staleDays(d, c, '2026-11-13', '2026-11-23'), 5);
  assert.equal(staleDays(d, c, '', '2026-12-23'), 0);
});

const imported = () => {
  const d = demoData();
  const c = d.classes[0];
  const s = c.students[0];
  const rows = [attendanceRow({ cls: '101', clsName: c.name, seat: s.seat, no: s.studentNo, name: s.name, date: '2026-10-01', cells: { 1: '曠' } })];
  const { imp, analysis } = readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...rows] }]), 'fake.xls');
  applyAttendanceImport(d, imp, analysis, { id: 'fake', now: '2026-10-01T18:00:00Z' });
  return d;
};

test('匯入過缺曠但停在很久以前：缺口與缺曠統計提示都寫出來', () => {
  const d = imported();
  const c = d.classes[0];
  const { classes } = dashboardData(d, 101);
  assert.ok(findGaps(d, classes, '2026-11-02').some((g) => g.classId === c.id && /缺曠只到 10\/1，之後 \d+ 個上課日沒有匯入紀錄/.test(g.text)));
  assert.ok(!findGaps(d, classes, '2026-10-05').some((g) => /沒有匯入紀錄/.test(g.text) && g.classId === c.id && g.text.includes('只到')));
  assert.match(String(coverageNote({ data: d }, [c], '2026-11-02')), /note warn[\s\S]*超過一週沒有匯入/);
  assert.match(String(coverageNote({ data: d }, [c], '2026-10-05')), /note info/);
});

test('匯入日期用本地日期（#91 順手修：清晨匯入不再少一天）', () => {
  const d = imported();
  const at = d.attendance.imports[0].importedAt;
  const day = localDate(at);
  assert.equal(flowStatus(d).steps.find((x) => x.key === 'leave').summary, `缺曠匯入 ${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`);
});
