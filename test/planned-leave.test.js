// 預排的未來請假（#312）：今天以後的不算缺課，也不延長缺曠涵蓋日期。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass } from '../src/index.js';
import { crossCheck } from '../src/crosscheck.js';
import { buildSubjectReport, buildWarningSlip, renderDocx, renderXlsx } from '../src/report/index.js';
import { openZip } from '../src/import/zip.js';
import { demoData } from './helpers/demo-fixture.js';
import { compute, engineInput, classView, attendanceState } from '../app/model.js';
import { readAttendanceFile, applyAttendanceImport } from '../app/attendance.js';
import { attendanceCoverage, dashboardData } from '../app/dashboard.js';
import { halfAbsences } from '../app/half.js';
import { dataAsOf } from '../app/views/movenote.js';
import { studentView } from '../app/views/student.js';
import { attendanceTab } from '../app/views/attendance.js';
import { freshUi } from '../app/ui.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

const RealDate = Date;
/** 把「現在」固定在某一天（台灣中午） */
function at(day, fn) {
  const fixed = RealDate.parse(`${day}T04:00:00Z`);
  globalThis.Date = class extends RealDate {
    constructor(...a) { super(...(a.length ? a : [fixed])); }
    static now() { return fixed; }
  };
  try { return fn(); } finally { globalThis.Date = RealDate; }
}

// ---------------------------------------------------------------- 引擎（Issue 的重現）
const T = (s) => ({ subject: s, teacher: '虛構師' });
const cells = {};
for (let d = 1; d <= 5; d++) cells[d] = { 1: T('數學'), 2: T('國文'), 3: T('英文') };
const input = (extra = {}) => ({
  semester: { startDate: '2026-08-31', endDate: '2027-01-22' }, ceremonies: { opening: false, closing: false },
  timetableVersions: [{ id: 'v', label: 'v', startDate: '2026-08-31', endDate: '2027-01-22', cells }],
  dayMarks: [{ date: '2026-10-06', type: 'holiday', label: '假' }],
  students: [{ id: 's', name: '虛構生' }],
  absences: [
    { id: 'a1', studentId: 's', date: '2026-12-10', period: 1, type: '缺' },
    { id: 'a2', studentId: 's', date: '2027-01-21', period: 1, type: '事假' },
  ],
  attendanceCoverage: { s: [{ from: '2026-08-31', to: '2027-01-21' }] },
  ...extra,
});
const run = (i) => {
  const r = computeClass(i);
  const check = crossCheck(i, r);
  assert.ok(check.ok, JSON.stringify(check.mismatches.slice(0, 3)));
  const st = r.students[0];
  const math = st.subjects.find((s) => s.subject === '數學');
  return { r, st, math: math.modes.broad.noExclusion, a1: st.absences.find((a) => a.id === 'a1'), a2: st.absences.find((a) => a.id === 'a2') };
};

test('引擎：今天以後的事假不算缺課、不進累計；涵蓋到 1/21 時 12/10 的「缺」仍是暫定', () => {
  const x = run(input({ asOf: '2026-12-29' }));
  assert.equal(x.a2.status, 'planned');
  assert.equal(x.a2.subject, '數學');   // 科目照標，畫面與報表看得到
  assert.equal(x.a2.planned, true);
  assert.equal(x.math.numerator, 1);
  assert.equal(x.st.leaveAbsentTotal, 1);
  assert.equal(x.a1.type, 'missing');
  assert.equal(x.a1.pendingLeave.deadline, '2027-01-11');
  assert.equal(x.r.meta.asOf, '2026-12-29');
});

test('引擎：當天的請假照算；日期到了之後預排的才計入', () => {
  assert.equal(run(input({ asOf: '2027-01-21' })).math.numerator, 2);
  assert.equal(run(input({ asOf: '2027-01-22' })).a2.status, 'counted');
  const none = run(input());   // 沒給今天：和以前一樣全部算
  assert.equal(none.math.numerator, 2);
  assert.ok(!('asOf' in none.r.meta));
});

test('引擎：預排的假不會讓達 1/3 的日期落在未來', () => {
  const absences = [];
  for (const d of ['2027-01-18', '2027-01-19', '2027-01-20', '2027-01-21']) for (let k = 0; k < 1; k++) absences.push({ id: d, studentId: 's', date: d, period: 1, type: '事假' });
  const x = run(input({ asOf: '2026-12-29', absences }));
  assert.equal(x.math.numerator, 0);
  assert.equal(x.math.crossing ?? null, null);
});

// ---------------------------------------------------------------- 匯入到畫面
const A = { cls: '101', clsName: '高一甲班', seat: 1, no: '915001', name: '林一帆' };
const TODAY = '2026-12-29';
// 範例課表：週一第 1 節國文。12/7、12/21 已發生；2027-01-04 是先請好的事假
const ROWS = [
  attendanceRow({ ...A, date: '2026-12-07', cells: { 1: '缺' } }),
  attendanceRow({ ...A, date: '2026-12-21', cells: { 1: '事' } }),
  attendanceRow({ ...A, date: '2027-01-04', cells: { 1: '事', 2: '病' }, registered: '2026-12-21' }),
];
function load(rows = ROWS, now = `${TODAY}T04:00:00Z`) {
  const d = demoData();
  d.classes[0].absences = [];
  const { imp, analysis } = readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...rows] }]), '缺曠.xls');
  applyAttendanceImport(d, imp, analysis, { id: 'att1', now });
  return d;
}
let rev = 0;
const resultOf = (d) => {
  const r = compute(d, d.classes[0], `p312-${++rev}`);
  assert.ok(!r.error, r.error?.message);
  assert.ok(r.crosscheck.ok, JSON.stringify(r.crosscheck.mismatches.slice(0, 3)));
  assert.ok(r.attendance.reconcile.ok, JSON.stringify(r.attendance.reconcile.issues));
  return r;
};
const s1Of = (r) => r.students.find((s) => s.student.id === 's1');
const chinese = (r) => s1Of(r).subjects.find((s) => s.subject === '國文').modes.broad.noExclusion;

test('缺曠匯入：涵蓋日期只到已發生的紀錄，預排的不算缺課', () => at(TODAY, () => {
  const d = load();
  assert.deepEqual(attendanceCoverage(d).get(d.classes[0].id).ranges, [{ from: '2026-12-07', to: '2026-12-21' }]);
  assert.equal(dataAsOf(d, [d.classes[0]]).date, '2026-12-21');
  assert.equal(engineInput(d, d.classes[0]).asOf, TODAY);
  const r = resultOf(d);
  assert.equal(chinese(r).numerator, 2);
  const future = s1Of(r).absences.find((a) => a.date === '2027-01-04');
  assert.equal(future.status, 'planned');
  assert.equal(s1Of(r).otherRecords.find((a) => a.date === '2027-01-04').planned, true);   // 預排的病假也標出來
  assert.equal(s1Of(r).leaveAbsentTotal, 2);
  assert.equal(halfAbsences(d, d.classes[0], r).get('s1').missed, 2);
  const row = dashboardData(d, `p312-dash-${++rev}`).classes[0].students.find((s) => s.student.id === 's1');
  assert.equal(row.counted, 2);
  assert.equal(dashboardData(d, `p312-dash-${++rev}`).classes[0].through, '2026-12-21');
}));

test('缺曠匯入：畫面與報表寫「預排」', () => at(TODAY, () => {
  const d = load();
  const r = resultOf(d);
  const report = buildSubjectReport(r, { studentId: 's1', subject: '國文' });
  const a = report.absences.find((x) => x.date === '2027-01-04');
  assert.equal(a.statusLabel, '預排事假（日期未到，未計入）');
  assert.match(a.explainText, /預排事假/);
  const slip = buildWarningSlip(r, { studentId: 's1', skipHeld: true });
  assert.match(slip.other, /預排事假 1 節/);
  assert.match(slip.other, /預排病假 1 節/);
  assert.equal(slip.planned, true);
  const app = { data: d, ui: { ...freshUi(), stuTab: 'leave', absAll: true }, mode: 'demo', rev: 1 };
  const view = String(studentView(app, classView(d, d.classes[0]), r, 's1'));
  assert.match(view, /預排事假/);
  assert.match(view, /含日期未到的預排請假 1 節|預排事假（日期未到/);
  const tab = String(attendanceTab(app, classView(d, d.classes[0]), s1Of(r), attendanceState(d, d.classes[0])));
  assert.match(tab, /2 節是日期未到的預排請假/);
}));

const textOf = async (bytes, part) => (await (await openZip(bytes)).readText(part)).replace(/<[^>]+>/g, '');

test('預警單的資料日期不含預排；缺課明細表週次寫「預排」（#312）', async () => {
  const { model, slip } = at(TODAY, () => {
    const r = resultOf(load());
    return { model: buildSubjectReport(r, { studentId: 's1', subject: '國文' }), slip: buildWarningSlip(r, { studentId: 's1', skipHeld: true }) };
  });
  assert.equal(slip.through, '2026-12-21');
  assert.match(await textOf(renderDocx(model), 'word/document.xml'), /預排事假（不計入）/);
  const xlsx = await openZip(renderXlsx(model));
  const sheets = await Promise.all(xlsx.names.filter((n) => n.startsWith('xl/worksheets/sheet')).map((n) => xlsx.readText(n)));
  assert.match(sheets.join(''), /預排事假（不計）/);
});

test('日期到了：同一份資料、同一個版次，預排的自動計入', () => {
  const d = at(TODAY, () => load());
  const cls = d.classes[0];
  assert.equal(at(TODAY, () => chinese(compute(d, cls, 'same-rev'))).numerator, 2);
  assert.equal(at('2027-01-05', () => chinese(compute(d, cls, 'same-rev'))).numerator, 3);
  assert.ok(!('asOf' in at('2027-01-05', () => engineInput(d, cls))));   // 沒有未來的紀錄就不帶
});

test('較早匯出、較晚匯入的檔：涵蓋日期看登錄日期，不把已過去的預排假當成資料記到那天', () => at(TODAY, () => {
  const d = load([
    attendanceRow({ ...A, date: '2026-12-07', cells: { 1: '缺' } }),
    attendanceRow({ ...A, date: '2026-12-21', cells: { 1: '事' }, registered: '2026-12-07' }),
  ]);
  assert.deepEqual(attendanceCoverage(d).get(d.classes[0].id).ranges, [{ from: '2026-12-07', to: '2026-12-07' }]);
  assert.equal(chinese(resultOf(d)).numerator, 2);   // 日期已過，照算
}));

test('手動登記落在預排假之前、涵蓋日期之後：缺曠檔還不知道那幾天，照常計入', () => at(TODAY, () => {
  const d = load();
  d.classes[0].absences = [{ id: 'm1', studentId: 's1', date: '2026-12-28', period: 1, type: '曠課' }];
  assert.equal(s1Of(resultOf(d)).absences.find((a) => a.id === 'm1').status, 'counted');
}));
