// #331：多元選修、分組課程達 1/3 的標示與人工填的實際課名。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { electiveMark, electiveTag } from '../src/constants.js';
import { emptyData, newClass, normalizeData, setActualCourse, compute } from '../app/model.js';
import { subjectReport, summaryReport } from '../app/report.js';
import { buildSchoolSummary } from '../src/report/index.js';
import { studentView } from '../app/views/student.js';
import { overviewView } from '../app/views/overview.js';
import { freshUi } from '../app/ui.js';
import { demoData } from './helpers/demo-fixture.js';

test('標示文字：達 1/3 加「1/3」，沒填課名印「待填」', () => {
  assert.equal(electiveTag('cross', true), '多元選修 1/3');
  assert.equal(electiveTag('group', false), '分組課程');
  assert.equal(electiveMark('group', true, ''), '分組課程 1/3・實際課名：待填');
  assert.equal(electiveMark('cross', true, '虛構手作'), '多元選修 1/3・實際課名：虛構手作');
});

test('實際課名：存、清掉，存檔讀回還在；舊資料沒有這欄照常讀', () => {
  const cls = newClass('虛構班');
  setActualCourse(cls, 's1', '多元選修', '  虛構手作  ');
  assert.deepEqual(cls.actualCourses, { s1: { 多元選修: '虛構手作' } });
  const d = emptyData();
  d.classes = [cls];
  assert.deepEqual(normalizeData(JSON.parse(JSON.stringify(d))).classes[0].actualCourses, cls.actualCourses);
  setActualCourse(cls, 's1', '多元選修', '');
  assert.deepEqual(cls.actualCourses, {});
  delete cls.actualCourses;
  assert.equal(normalizeData(JSON.parse(JSON.stringify(d))).classes[0].actualCourses, undefined);
});

/** 範例資料裡挑一個已達 1/3 的學生與科目，把它當成多元選修 */
function reachedElective() {
  for (const d = demoData(); ;) {
    for (const cls of d.classes) {
      const result = compute(d, cls, 'e331');
      const mode = result.meta.officialMode;
      for (const st of result.students ?? []) {
        const sr = st.subjects.find((x) => !x.hold?.length && x.modes[mode].noExclusion.reached);
        if (!sr || st.pendingVerify) continue;
        result.subjects.find((x) => x.subject === sr.subject).elective = 'cross';
        return { d, cls, result, mode, studentId: st.student.id, subject: sr.subject };
      }
    }
    assert.fail('範例資料沒有已達 1/3 的學生');
  }
}

test('畫面與報表：達 1/3 標「多元選修 1/3」，沒填印待填、填了印課名', () => {
  const x = reachedElective();
  const { d, cls, result, studentId, subject } = x;
  const app = { data: d, rev: 1, ui: freshUi() };
  d.currentClassId = cls.id;
  const page = () => String(studentView(app, cls, result, studentId));
  assert.ok(page().includes('多元選修 1/3'));
  assert.ok(page().includes('data-action="actual-course"'));
  assert.ok(String(overviewView(app, cls, result)).includes('多元選修 1/3'));
  for (const [actual, shown] of [['', '待填'], ['虛構手作', '虛構手作']]) {
    setActualCourse(cls, studentId, subject, actual);
    const want = `多元選修 1/3・實際課名：${shown}`;
    assert.ok(subjectReport(d, cls, result, studentId, subject).model.header.note.includes(want));
    const sum = summaryReport(d, cls, result, studentId).model;
    assert.ok(sum.rows.some((r) => r.mark === want));
    assert.ok(sum.details.some((r) => r.marks.includes(want)));
  }
  // 全校總表：直接餵產生器（手動改的 elective 旗標在重算後會不見）
  const school = buildSchoolSummary([{ name: cls.name, grade: '虛構年級', tracked: 1, result, actualCourses: cls.actualCourses, hasAbsence: true }], { officialMode: x.mode });
  assert.ok(JSON.stringify(school).includes(`${subject}（多元選修 1/3・實際課名：虛構手作）`));
});
