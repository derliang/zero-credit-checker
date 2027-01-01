import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compute } from '../app/model.js';
import { overturnedSubjects } from '../app/decisionlist.js';
import { buildWarningSlip, buildSummary } from '../src/report/index.js';
import { demoData } from './helpers/demo-fixture.js';

const NOTE = '（改判：不以零分計）';

test('改判的科目照算，只在科目旁加註（預警單、班級總表）', () => {
  const data = demoData();
  const cls = data.classes[0];
  const result = compute(data, cls, 1);
  const st = result.students.find((s) => s.student.name === '林一帆');
  const opts = { studentId: st.student.id, className: cls.name, semester: data.semester, generatedAt: '2026-12-14' };
  const plain = buildSummary(result, { className: cls.name, input: {}, generatedAt: '2026-12-14T00:00:00Z' });

  const appeal = (date, res) => ({ classId: cls.id, studentId: st.student.id, subject: '數學', date, result: res, basis: '會議決議' });
  data.decisions = [];
  data.appeals = [appeal('2026-12-01', 'changed')];
  const overturned = overturnedSubjects(data, cls.id);
  assert.deepEqual(overturned, [`${st.student.id}|數學`]);

  const slip = buildWarningSlip(result, { ...opts, overturned });
  assert.equal(slip.subjects.find((s) => s.subject === '數學').appeal, NOTE);
  assert.ok(slip.headline.includes(`三分之一${NOTE}`));

  const marked = buildSummary(result, { className: cls.name, input: {}, generatedAt: '2026-12-14T00:00:00Z', overturned });
  assert.equal(marked.rows.length, plain.rows.length);
  assert.equal(marked.studentCount, plain.studentCount);
  assert.deepEqual(marked.rows.filter((r) => r.appeal).map((r) => r.subject), ['數學']);

  data.appeals.push(appeal('2026-12-05', 'upheld'));
  assert.deepEqual(overturnedSubjects(data, cls.id), []);
});
