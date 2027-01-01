// 智慧提醒（只提醒、不改判定）。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { flipDistance, reviewRows, studentPatterns, peerOutliers, levelDiff, weekGaps, previewLevels, renderReviewXlsx } from '../app/reminders.js';
import { readAttendanceFile, applyAttendanceImport } from '../app/attendance.js';
import { prepareAttendance, levelSnapshot } from '../app/importbatch.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

const opt = { variant: 'noExclusion', mode: 'broad' };
const sr = (subject, numerator, total, extra = {}) => ({ subject, modes: { broad: { noExclusion: { numerator, total, level: 'near' } } }, ...extra });

test('翻盤距離：已達看少算幾節就未達，未達看再缺幾節就達', () => {
  assert.deepEqual(flipDistance(19, 55), { reached: true, periods: 1 });   // 19×3=57≥55，18×3=54<55
  assert.deepEqual(flipDistance(25, 72), { reached: true, periods: 2 });
  assert.deepEqual(flipDistance(18, 54), { reached: true, periods: 1 });
  assert.deepEqual(flipDistance(30, 93), { reached: false, periods: 1 });
  assert.deepEqual(flipDistance(12, 40), { reached: false, periods: 2 });
  assert.equal(flipDistance(0, 0), null);
});

test('複核清單：2 節以內兩邊都列；3 節以上、暫停判定、待驗算、沒缺課的不列', () => {
  const students = [
    { student: { id: 'a' }, subjects: [sr('數學', 30, 93), sr('化學', 19, 55), sr('英文', 28, 93), sr('歷史', 19, 55, { hold: [{}] }), sr('週會', 0, 3)] },
    { student: { id: 'b' }, pendingVerify: 'x', subjects: [sr('數學', 30, 93)] },
  ];
  assert.deepEqual(reviewRows(students, opt).map((r) => [r.subject, r.reached, r.periods]), [['數學', false, 1], ['化學', true, 1]]);
});

const absence = (date, period, counted = true) => ({ date, period, status: counted ? 'counted' : 'not_counted_type', counted: { broad: counted } });

test('缺曠型態：同一星期、同一節次、某科偏高；未達門檻與不計入的不算', () => {
  const fridays = ['2026-09-04', '2026-09-11', '2026-09-18', '2026-09-25', '2026-10-02'];
  const st = { student: { id: 'a' }, absences: [...fridays.map((d) => absence(d, '1')), absence('2026-09-07', '1'), absence('2026-09-08', '1'), absence('2026-09-09', '3'), absence('2026-09-07', '2', false)],
    subjects: [sr('數學', 8, 24), sr('英文', 1, 40), sr('化學', 2, 40)] };
  assert.deepEqual(studentPatterns(st, opt).map((p) => [p.kind, p.key, p.count]), [['weekday', 5, 5], ['period', '1', 7], ['subject', '數學', 8]]);
  assert.deepEqual(studentPatterns({ ...st, absences: st.absences.slice(0, 7), subjects: [sr('數學', 5, 24), sr('英文', 1, 40)] }, opt), []);
});

test('同年級互比：和中位數相距 4 節以上、至少 3 班才列', () => {
  const c = (classId, grade, total) => ({ classId, className: classId, grade, subjects: [{ subject: '數學', credits: 4, total }] });
  assert.deepEqual(peerOutliers([c('甲', 1, 93), c('乙', 1, 96), c('丙', 1, 78), c('丁', 2, 50), c('戊', 2, 93)]).map((x) => [x.className, x.diff]), [['丙', -15]]);
  assert.deepEqual(peerOutliers([c('甲', 1, 93), c('乙', 1, 96), c('丙', 1, 93)]), []);
});

test('判定升降：分出升、降與「本來已達」', () => {
  const m = (o) => new Map(Object.entries(o).map(([k, level]) => [k, { level, held: level === 'held' }]));
  const d = levelDiff(m({ 'c|1|a': 'near', 'c|2|a': 'all', 'c|3|a': 'safe' }), m({ 'c|1|a': 'all', 'c|2|a': 'near', 'c|3|a': 'safe', 'c|4|a': 'held' }));
  assert.deepEqual([d.up.length, d.down.length, d.lost, d.held], [1, 1, 1, 1]);
});

const WHO = { cls: '101', clsName: '高一甲班', seat: 1, no: '915001', name: '林一帆' };
const read = (dates) => readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...dates.map((date) => attendanceRow({ ...WHO, date, cells: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((p) => [p, '曠'])) }))] }]), '虛構.xls');

test('套用前的判定升降：不改原本的資料', () => {
  const d = demoData();
  const before = JSON.stringify(d.attendance ?? null);
  const items = prepareAttendance(d, [read(['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-07', '2026-09-08', '2026-09-09', '2026-09-10', '2026-09-11', '2026-09-14', '2026-09-15', '2026-09-16', '2026-09-17', '2026-09-18', '2026-09-21', '2026-09-22'])]);
  const diff = previewLevels(d, 1, 'noExclusion', (after) => { for (const it of items) applyAttendanceImport(after, it.imp, it.analysis); });
  assert.equal(JSON.stringify(d.attendance ?? null), before);
  assert.ok(diff.up.length > 0);
  assert.equal(diff.down.length, 0);
  assert.equal(levelSnapshot(d, 1, 'noExclusion').size > 0, true);
});

test('缺週：沒匯入到的週，和匯入範圍內整週空白的週', () => {
  const d = demoData();
  const items = prepareAttendance(d, [read(['2026-09-01', '2026-09-22'])]);
  for (const it of items) applyAttendanceImport(d, it.imp, it.analysis);
  const cls = d.classes[0];
  const part = (classId, dates) => ({ classId, students: [{ absences: dates.map((date) => ({ date })) }] });
  // 別班第 2、3 週有紀錄，本班整週空白
  const [row] = weekGaps(d, [part(cls.id, ['2026-09-01', '2026-09-22']), part('other', ['2026-09-08', '2026-09-15'])], { today: '2026-10-30' });
  assert.deepEqual(row.blank, [2, 3]);
  assert.ok(row.missing.includes(6), JSON.stringify(row));
});

test('複核清單可以產生 Excel', () => {
  const bytes = renderReviewXlsx({ title: '複核清單', sub: '虛構', rows: [{ className: '甲班', name: '1 號 林一帆', subject: '數學', reached: false, numerator: 30, total: 93, periods: 1 }] });
  assert.equal(String.fromCharCode(...bytes.slice(0, 2)), 'PK');
});
