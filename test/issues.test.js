// 待處理的唯一清單：依根因合併（通案規則 8、9）。全部用虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute, activityKey, legacyActivityImpact } from '../app/model.js';
import { issuesFor, issueState } from '../app/issues.js';
import { computeClass } from '../src/index.js';
import { crossCheck } from '../src/crosscheck.js';
import { flowStatus } from '../app/flow.js';

const appOf = (data) => ({ data, rev: 1, ui: { variant: 'noExclusion' }, pendingList: [] });
const stub = (over = {}) => ({ students: [], anomalies: [], moveLog: [], subjects: [], readiness: [], crosscheck: { mismatches: [] }, ...over });
const student = (id, name, over = {}) => ({ student: { id, seat: 1, name }, anomalies: [], subjects: [], ...over });

test('同一張調課單造成的幾個問題併成一項，標題寫根因', () => {
  const data = demoData();
  const cls = data.classes[0];
  const classKey = cls.classKey;
  const slot = (date, period) => ({ date, period });
  data.school.classes[classKey].moves = [1, 2].map((n) => ({
    id: `m${n}`, sheetId: 'S1', source: '虛構調課單.docx', from: slot('2026-11-02', n), to: slot('2026-11-03', n), pending: true, pendingReason: `整張待確認：第 ${n} 列`,
  }));
  const issues = issuesFor(appOf(data), cls, stub());
  const slips = issues.open.filter((x) => x.group === 'slip');
  assert.equal(slips.length, 1);
  assert.match(slips[0].title, /整張待確認（2 筆還沒套用）/);
  assert.equal(slips[0].lines.length, 2);
  assert.deepEqual(slips[0].actions.map((a) => a.label), ['整張照單調課（2 筆）', '整張不調課（2 筆維持目前課表）']);
  assert.equal(flowStatus(data, null, issues).steps.find((s) => s.key === 'moves').summary, '1 件待處理');
});

test('活動上的曠課設為不計：兩套算法的分子與曠課累計都不算', () => {
  const week = { startDate: '2026-09-07', endDate: '2026-09-18' };
  const input = (activitySkipped) => ({
    semester: week,
    timetableVersions: [{ id: 'v1', startDate: '2026-09-07', endDate: '2026-09-18', cells: { 1: { 1: { subject: '物理', teacher: '甲' } } } }],
    students: [{ id: 's1', seat: 1, name: '甲生' }],
    subjectSettings: { 物理: { credits: 1 } },
    absences: [{ id: 'a1', studentId: 's1', date: '2026-09-07', period: '1', type: 'absent', activitySkipped }],
  });
  for (const [skip, n] of [[false, 1], [true, 0]]) {
    const result = computeClass(input(skip));
    assert.equal(result.students[0].absentTotal, n);
    assert.equal(result.students[0].subjects[0].modes.broad.noExclusion.numerator, n);
    assert.equal(crossCheck(input(skip), result).ok, true);
  }
});

test('同一步、同一節的驗算不一致併成一列，寫出影響幾處', () => {
  const data = demoData();
  const cls = data.classes[0];
  const mm = (id) => ({ subject: '物理', studentId: id, step: '調課', where: [{ date: '2026-11-05', period: '3' }], message: `虛構不一致 ${id}` });
  const result = stub({ crosscheck: { mismatches: [mm('a'), mm('b')] } });
  const items = issuesFor(appOf(data), cls, result).open.filter((x) => x.group === 'crosscheck');
  assert.equal(items.length, 1);
  assert.equal(items[0].detail, '影響 2 處');
  assert.equal(items[0].links.length, 2);
});

test('範例資料：清單和待處理頁讀得出來', () => {
  const data = demoData();
  const cls = data.classes[1];
  const issues = issuesFor(appOf(data), cls, compute(data, cls, 7101));
  assert.ok(issues.groups.length >= 1);
  assert.ok(issues.open.every((x) => x.title && x.id));
});


test('第 5 項：活動上的曠課不再列「缺曠登記要核對」，照節次規則算', () => {
  const data = demoData();
  const cls = data.classes[0];
  data.school.calendar.periodMarks = [{ id: 'p1', date: '2026-11-04', periods: ['1', '2'], type: 'activity', label: '虛構講座' }];
  const id = cls.students[0].id;
  cls.absences = [{ id: 'z1', studentId: id, date: '2026-11-04', period: '1', type: 'absent' }];
  const result = compute(data, cls, 9200);
  assert.equal(issuesFor(appOf(data), cls, result).items.some((x) => /活動|虛構講座/.test(x.title)), false);
  const rec = result.students.find((s) => s.student.id === id).absences.find((a) => a.id === 'z1');
  assert.equal(rec.deductions[0].label, '虛構講座');
  assert.notEqual(rec.status, 'activity_skipped');
});

test('第 5 項：舊資料設過「全部改為不計」→ 升級列出改變的學生科目，按知道了收掉', () => {
  const data = demoData();
  const cls = data.classes[0];
  const date = '2026-11-04';
  data.school.calendar.periodMarks = [{ id: 'p1', date, periods: ['1', '2', '3', '4', '5', '6', '7'], type: 'activity', label: '虛構講座' }];
  const st = cls.students[0];
  cls.absences = ['1', '2'].map((p) => ({ id: `z${p}`, studentId: st.id, date, period: p, type: 'absent' }));
  cls.activityDecisions = { [activityKey(date, '虛構講座')]: 'skip' };
  const impact = legacyActivityImpact(data, cls);
  assert.ok(impact, '有舊決定就要比對');
  assert.ok(impact.rows.length >= 1, '活動在「到校都算」照計入應出席節數，那兩節曠課改成要算');
  for (const r of impact.rows) assert.ok(r.after.numerator > r.before.numerator, '舊規則不算的曠課，新規則照節次算');
  const item = issuesFor(appOf(data), cls, compute(data, cls, 9300)).open.find((x) => x.id.includes('activity-legacy'));
  assert.ok(item);
  assert.equal(item.students.size, 0, '不擋定案');
  assert.deepEqual(item.actions.map((a) => a.label), ['知道了']);
  cls.activityDecisionsReviewed = true;
  assert.equal(legacyActivityImpact(data, cls), null);
  assert.equal(issuesFor(appOf(data), cls, compute(data, cls, 9301)).items.some((x) => x.id.includes('activity-legacy')), false);
});
