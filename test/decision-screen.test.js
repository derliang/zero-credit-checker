// #330 畫面與報表：審議資料、事實與學校決定、人工決定清單
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyData, newClass, compute, formalResult } from '../app/model.js';
import { setMajorReview, trackDecisions } from '../app/decisions.js';
import { decisionRows, decisionCsv, schoolDecision, decisionText } from '../app/decisionlist.js';
import { subjectReport, summaryReport, decisionExtra } from '../app/report.js';
import { demoData } from '../app/demo.js';

/** 範例資料裡有事假的第一位學生、他那幾節事假標為重大變故（尚未審議） */
function marked() {
  const data = demoData();
  const cls = data.classes.find((c) => (c.absences ?? []).some((a) => a.majorEvent));
  for (const a of cls.absences) delete a.review;
  const slots = cls.absences.filter((a) => a.majorEvent);
  return { data, cls, slots, id: slots[0].studentId };
}
const counts = (result, id, subject) => result.students.find((s) => s.student.id === id).subjects.find((s) => s.subject === subject).modes;
const subjectOf = (result, id) => result.students.find((s) => s.student.id === id).absences.find((a) => a.majorEvent).subject;

test('沒有審議資料的重大變故：畫面可預覽，正式結果照常計入', () => {
  const { data, cls, id } = marked();
  const shown = compute(data, cls, 1);
  const subject = subjectOf(shown, id);
  assert.ok(counts(shown, id, subject).broad.majorExcluded.excludedMajor > 0);
  const formal = formalResult(data, cls, shown);
  assert.equal(counts(formal, id, subject).broad.majorExcluded.excludedMajor, 0);
  assert.equal(schoolDecision(data, cls, formal, id, subject, 'broad'), null);
});

test('填了審議資料後進學校決定，並帶依據；同一份畫面結果不會用到舊快取', () => {
  const { data, cls, slots, id } = marked();
  const shown = compute(data, cls, 2);
  const subject = subjectOf(shown, id);
  formalResult(data, cls, shown);
  const done = trackDecisions(data);
  data.operator = '承辦人';
  for (const a of slots.filter((x) => x.studentId === id)) setMajorReview(cls, id, a.date, a.period, { meeting: '學生事務會議', date: '2026-11-09', resolution: '通過' });
  done(data);
  const after = compute(data, cls, 3);
  const formal = formalResult(data, cls, after);
  const d = schoolDecision(data, cls, formal, id, subject, 'broad');
  assert.ok(d.excluded > 0);
  assert.match(decisionText(d), /不計 \d+ 節（重大變故）/);
  assert.match(d.basis.join(), /學生事務會議/);
  const rows = decisionRows(data, { classId: cls.id, studentIds: [id] });
  assert.ok(rows.length && rows.every((r) => r.by === '承辦人'));
  assert.match(rows[0].what, /重大變故/);
  assert.match(decisionCsv(rows), /^\ufeff時間,操作者,決定,依據/);
  const extra = decisionExtra(data, cls, formal, [id], 'broad');
  assert.ok(extra.schoolDecisions.length && extra.decisionList.length);
  const report = subjectReport(data, cls, after, id, subject);
  assert.ok(report.model.schoolDecision && report.model.decisionList.length);
  assert.ok(report.docx.bytes.length && report.xlsx.bytes.length);
  const summary = summaryReport(data, cls, after, id);
  assert.equal(summary.model.decisionList, undefined);   // 總表不列人工決定清單（#521、#530）
});

test('別的學生的決定不列在這位學生的報表清單', () => {
  const { data, cls, id } = marked();
  const other = cls.students.find((s) => s.id !== id);
  const done = trackDecisions(data);
  cls.majorEventMarks = [...(cls.majorEventMarks ?? []), { studentId: other.id, date: '2026-10-01', period: '1' }];
  done(data);
  assert.equal(decisionRows(data, { classId: cls.id, studentIds: [id] }).length, 0);
  assert.equal(decisionRows(data).length, 1);
});
